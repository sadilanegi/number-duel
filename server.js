const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve index.html with og:url filled in from the request host
const fs = require('fs');
const indexPath = path.join(__dirname, 'public', 'index.html');

app.get('/', (req, res) => {
  const proto = req.headers['x-forwarded-proto'] || req.protocol;
  const host  = req.headers['x-forwarded-host']  || req.headers.host;
  const url   = `${proto}://${host}`;
  const html  = fs.readFileSync(indexPath, 'utf8')
    .replace('<meta property="og:url"         content="" />', `<meta property="og:url" content="${url}" />`);
  res.type('html').send(html);
});

app.use(express.static(path.join(__dirname, 'public')));

// rooms: { roomCode -> { players, names, secretNumbers, winner, roundGuesses: Set } }
const rooms = new Map();

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function getOpponent(room, socketId) {
  return room.players.find(id => id !== socketId);
}

io.on('connection', (socket) => {
  console.log(`Connected: ${socket.id}`);

  socket.on('create-room', ({ name }) => {
    let code;
    do {
      code = generateRoomCode();
    } while (rooms.has(code));

    const room = {
      players: [socket.id],
      names: { [socket.id]: name },
      secretNumbers: {},
      winner: null,
      roundGuesses: new Set(),
    };
    rooms.set(code, room);
    socket.join(code);
    socket.roomCode = code;

    socket.emit('room-created', { roomCode: code, playerNum: 1 });
    console.log(`Room ${code} created by ${name}`);
  });

  socket.on('join-room', ({ name, roomCode }) => {
    const code = roomCode.toUpperCase().trim();
    const room = rooms.get(code);

    if (!room) {
      socket.emit('join-error', { message: 'Room not found. Check the code and try again.' });
      return;
    }
    if (room.players.length >= 2) {
      socket.emit('join-error', { message: 'Room is full. The game has already started.' });
      return;
    }

    room.players.push(socket.id);
    room.names[socket.id] = name;
    socket.join(code);
    socket.roomCode = code;

    const p1Id = room.players[0];
    const p2Id = room.players[1];

    io.to(p1Id).emit('room-ready', {
      playerNum: 1,
      opponentName: room.names[p2Id],
    });
    io.to(p2Id).emit('room-ready', {
      playerNum: 2,
      opponentName: room.names[p1Id],
    });

    console.log(`Room ${code}: ${room.names[p1Id]} vs ${room.names[p2Id]}`);
  });

  socket.on('set-number', ({ number }) => {
    const code = socket.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    const num = parseInt(number, 10);
    if (isNaN(num) || num < 1 || num > 100) {
      socket.emit('set-number-error', { message: 'Number must be between 1 and 100.' });
      return;
    }

    room.secretNumbers[socket.id] = num;

    const opponentId = getOpponent(room, socket.id);
    if (opponentId) {
      io.to(opponentId).emit('opponent-ready');
    }

    if (room.players.every(id => room.secretNumbers[id] !== undefined)) {
      io.to(code).emit('game-start');
      console.log(`Room ${code}: game started`);
    }
  });

  socket.on('make-guess', ({ guess }) => {
    const code = socket.roomCode;
    const room = rooms.get(code);
    if (!room || room.winner) return;

    // Block if this player has already guessed this round
    if (room.roundGuesses.has(socket.id)) {
      socket.emit('already-guessed');
      return;
    }

    const num = parseInt(guess, 10);
    if (isNaN(num) || num < 1 || num > 100) {
      socket.emit('guess-result', { hint: 'invalid', guess: num });
      return;
    }

    const opponentId = getOpponent(room, socket.id);
    if (!opponentId || room.secretNumbers[opponentId] === undefined) return;

    const target = room.secretNumbers[opponentId];
    let hint;

    if (num === target) {
      hint = 'correct';
      room.winner = socket.id;
    } else if (num > target) {
      hint = 'too-high';
    } else {
      hint = 'too-low';
    }

    room.roundGuesses.add(socket.id);

    socket.emit('guess-result', { hint, guess: num });

    io.to(opponentId).emit('opponent-guessed', {
      guess: num,
      hint,
      guesserName: room.names[socket.id],
    });

    if (hint === 'correct') {
      io.to(code).emit('game-over', {
        winnerId: socket.id,
        winnerName: room.names[socket.id],
        loserName: room.names[opponentId],
        answer: target,
      });
      console.log(`Room ${code}: ${room.names[socket.id]} wins!`);
      return;
    }

    // Both players have guessed this round — unlock the next round
    if (room.players.every(id => room.roundGuesses.has(id))) {
      room.roundGuesses.clear();
      io.to(code).emit('round-complete');
    }
  });

  socket.on('play-again', () => {
    const code = socket.roomCode;
    const room = rooms.get(code);
    if (!room) return;

    if (!room.playAgainVotes) room.playAgainVotes = new Set();
    room.playAgainVotes.add(socket.id);

    const opponentId = getOpponent(room, socket.id);
    if (opponentId) {
      io.to(opponentId).emit('opponent-wants-rematch');
    }

    if (room.players.every(id => room.playAgainVotes.has(id))) {
      room.secretNumbers = {};
      room.winner = null;
      room.roundGuesses = new Set();
      room.playAgainVotes = new Set();
      io.to(code).emit('rematch-start');
      console.log(`Room ${code}: rematch started`);
    }
  });

  socket.on('disconnect', () => {
    const code = socket.roomCode;
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const opponentId = getOpponent(room, socket.id);
    if (opponentId) {
      io.to(opponentId).emit('opponent-disconnected', {
        name: room.names[socket.id],
      });
    }

    rooms.delete(code);
    console.log(`Room ${code} closed: ${room.names[socket.id]} disconnected`);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
