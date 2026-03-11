(() => {
  const socket = io();

  // ── State ──────────────────────────────────────────────────────────────────
  const state = {
    playerNum: null,
    myName: '',
    opponentName: '',
    roomCode: '',
    secretNumber: null,
    phase: 'lobby', // lobby | waiting | set-number | playing | gameover
  };

  // ── Round tracking (client-side) ───────────────────────────────────────────
  const round = { myGuessed: false, opponentGuessed: false };
  const myRange = { min: 1, max: 100 };

  function resetRound() {
    round.myGuessed = false;
    round.opponentGuessed = false;
  }

  function updateRangeDisplay() {
    const minEl = document.getElementById('range-min');
    const maxEl = document.getElementById('range-max');
    const activeEl = document.getElementById('range-active');
    if (minEl) minEl.textContent = myRange.min;
    if (maxEl) maxEl.textContent = myRange.max;
    if (activeEl) {
      const left  = ((myRange.min - 1) / 99) * 100;
      const width = ((myRange.max - myRange.min + 1) / 100) * 100;
      activeEl.style.left  = left + '%';
      activeEl.style.width = width + '%';
    }
  }

  // ── Screen helpers ─────────────────────────────────────────────────────────
  const screens = {
    lobby:      document.getElementById('screen-lobby'),
    waiting:    document.getElementById('screen-waiting'),
    setNumber:  document.getElementById('screen-set-number'),
    game:       document.getElementById('screen-game'),
    gameover:   document.getElementById('screen-gameover'),
  };

  function showScreen(name) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    screens[name].classList.add('active');
    state.phase = name;
  }

  function showError(el, msg) {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
  function clearError(el) { el.classList.add('hidden'); }

  // ── DOM refs ───────────────────────────────────────────────────────────────
  const inputName       = document.getElementById('input-name');
  const inputRoomCode   = document.getElementById('input-room-code');
  const btnCreate       = document.getElementById('btn-create');
  const btnJoin         = document.getElementById('btn-join');
  const lobbyError      = document.getElementById('lobby-error');

  const displayRoomCode = document.getElementById('display-room-code');
  const btnCopy         = document.getElementById('btn-copy');

  const vsBadge         = document.getElementById('vs-badge');
  const inputSecret     = document.getElementById('input-secret');
  const btnSetNumber    = document.getElementById('btn-set-number');
  const setNumberError  = document.getElementById('set-number-error');
  const opponentReadyMsg= document.getElementById('opponent-ready-msg');

  const gameYourName    = document.getElementById('game-your-name');
  const gameOpponentName= document.getElementById('game-opponent-name');
  const inputGuess      = document.getElementById('input-guess');
  const btnGuess        = document.getElementById('btn-guess');
  const guessError      = document.getElementById('guess-error');
  const roundStatus     = document.getElementById('round-status');
  const yourHistory     = document.getElementById('your-history');
  const opponentHistory = document.getElementById('opponent-history');

  const resultIcon      = document.getElementById('result-icon');
  const resultTitle     = document.getElementById('result-title');
  const resultSubtitle  = document.getElementById('result-subtitle');
  const resultAnswer    = document.getElementById('result-answer');
  const btnPlayAgain    = document.getElementById('btn-play-again');
  const btnNewGame      = document.getElementById('btn-new-game');
  const rematchStatus   = document.getElementById('rematch-status');

  // ── Utility ────────────────────────────────────────────────────────────────
  function validateName() {
    const name = inputName.value.trim();
    if (!name) { showError(lobbyError, 'Please enter your name.'); return null; }
    clearError(lobbyError);
    return name;
  }

  function addHistoryItem(listEl, guess, hint) {
    const li = document.createElement('li');
    li.className = `history-item ${hint}`;

    const icons  = { 'too-high': '▲', 'too-low': '▼', 'correct': '★', 'unknown': '—' };
    const labels = { 'too-high': 'HIGH', 'too-low': 'LOW', 'correct': 'HIT!', 'unknown': '?' };

    li.innerHTML = `
      <span class="hint-icon">${icons[hint] || '?'}</span>
      <strong class="hint-num">${guess}</strong>
      <span class="hint-label">${labels[hint] || hint}</span>
    `;
    listEl.prepend(li);
  }

  function lockGuessInput(msg) {
    btnGuess.disabled = true;
    inputGuess.disabled = true;
    roundStatus.textContent = msg;
    roundStatus.classList.remove('hidden');
  }

  function unlockGuessInput() {
    btnGuess.disabled = false;
    inputGuess.disabled = false;
    roundStatus.classList.add('hidden');
    inputGuess.focus();
  }

  function resetGame() {
    yourHistory.innerHTML = '';
    opponentHistory.innerHTML = '';
    inputGuess.value = '';
    clearError(guessError);
    roundStatus.classList.add('hidden');
    inputSecret.value = '';
    clearError(setNumberError);
    opponentReadyMsg.classList.add('hidden');
    rematchStatus.classList.add('hidden');
    myRange.min = 1;
    myRange.max = 100;
    updateRangeDisplay();
    resetRound();
    unlockGuessInput();
  }

  // ── Lobby ──────────────────────────────────────────────────────────────────
  btnCreate.addEventListener('click', () => {
    const name = validateName();
    if (!name) return;
    state.myName = name;
    socket.emit('create-room', { name });
  });

  btnJoin.addEventListener('click', () => {
    const name = validateName();
    if (!name) return;
    const code = inputRoomCode.value.trim().toUpperCase();
    if (!code) { showError(lobbyError, 'Please enter a room code.'); return; }
    state.myName = name;
    socket.emit('join-room', { name, roomCode: code });
  });

  inputRoomCode.addEventListener('keydown', e => { if (e.key === 'Enter') btnJoin.click(); });
  inputName.addEventListener('keydown', e => { if (e.key === 'Enter') btnCreate.click(); });

  // ── Copy room code ─────────────────────────────────────────────────────────
  btnCopy.addEventListener('click', () => {
    navigator.clipboard.writeText(state.roomCode).then(() => {
      btnCopy.title = 'Copied!';
      setTimeout(() => { btnCopy.title = 'Copy code'; }, 2000);
    });
  });

  // ── Set number ─────────────────────────────────────────────────────────────
  btnSetNumber.addEventListener('click', () => {
    const val = parseInt(inputSecret.value, 10);
    if (isNaN(val) || val < 1 || val > 100) {
      showError(setNumberError, 'Please pick a number between 1 and 100.');
      return;
    }
    clearError(setNumberError);
    state.secretNumber = val;
    btnSetNumber.disabled = true;
    btnSetNumber.textContent = 'Locked In ✓';
    socket.emit('set-number', { number: val });
  });

  inputSecret.addEventListener('keydown', e => { if (e.key === 'Enter') btnSetNumber.click(); });

  // ── Make guess ─────────────────────────────────────────────────────────────
  btnGuess.addEventListener('click', submitGuess);
  inputGuess.addEventListener('keydown', e => { if (e.key === 'Enter') submitGuess(); });

  function submitGuess() {
    const val = parseInt(inputGuess.value, 10);
    if (isNaN(val) || val < 1 || val > 100) {
      showError(guessError, 'Enter a number between 1 and 100.');
      return;
    }
    clearError(guessError);
    socket.emit('make-guess', { guess: val });
    inputGuess.value = '';
    round.myGuessed = true;

    if (round.opponentGuessed) {
      // Opponent already guessed this round — both done, open next round
      resetRound();
    } else {
      // Still waiting for opponent
      lockGuessInput('Waiting for opponent to guess…');
    }
  }

  // ── Play again ─────────────────────────────────────────────────────────────
  btnPlayAgain.addEventListener('click', () => {
    socket.emit('play-again');
    rematchStatus.textContent = 'Waiting for opponent to accept rematch…';
    rematchStatus.classList.remove('hidden');
    btnPlayAgain.disabled = true;
  });

  btnNewGame.addEventListener('click', () => {
    location.reload();
  });

  // ── Socket events ──────────────────────────────────────────────────────────
  socket.on('room-created', ({ roomCode, playerNum }) => {
    state.roomCode = roomCode;
    state.playerNum = playerNum;
    displayRoomCode.textContent = roomCode;
    showScreen('waiting');
  });

  socket.on('join-error', ({ message }) => {
    showError(lobbyError, message);
  });

  socket.on('room-ready', ({ playerNum, opponentName }) => {
    state.playerNum = playerNum;
    state.opponentName = opponentName;
    vsBadge.textContent = `${state.myName}  ⚔️  ${opponentName}`;
    btnSetNumber.disabled = false;
    btnSetNumber.textContent = 'Lock It In';
    showScreen('setNumber');
  });

  socket.on('set-number-error', ({ message }) => {
    showError(setNumberError, message);
    btnSetNumber.disabled = false;
    btnSetNumber.textContent = 'Lock It In';
  });

  socket.on('opponent-ready', () => {
    opponentReadyMsg.classList.remove('hidden');
  });

  socket.on('game-start', () => {
    gameYourName.textContent = state.myName;
    gameOpponentName.textContent = state.opponentName;
    resetGame();
    showScreen('game');
    inputGuess.focus();
  });

  socket.on('guess-result', ({ hint, guess }) => {
    if (hint === 'invalid') {
      showError(guessError, 'Enter a number between 1 and 100.');
      unlockGuessInput();
      return;
    }
    addHistoryItem(yourHistory, guess, hint);
    if (hint === 'too-high') myRange.max = Math.min(myRange.max, guess - 1);
    else if (hint === 'too-low') myRange.min = Math.max(myRange.min, guess + 1);
    updateRangeDisplay();
  });

  socket.on('opponent-guessed', ({ guess, hint }) => {
    addHistoryItem(opponentHistory, guess, hint);
    round.opponentGuessed = true;

    if (round.myGuessed) {
      // I already guessed — both done, open next round
      resetRound();
      unlockGuessInput();
    }
    // If I haven't guessed yet, input stays unlocked so I can still submit
  });

  // Server-side confirmation both have guessed — acts as a safety net
  socket.on('round-complete', () => {
    resetRound();
    unlockGuessInput();
  });

  socket.on('already-guessed', () => {
    lockGuessInput('Waiting for opponent to guess…');
  });

  socket.on('game-over', ({ winnerId, winnerName, loserName, answer }) => {
    const iWon = (winnerId === socket.id);
    resultIcon.textContent = iWon ? '🏆' : '💀';
    resultTitle.textContent = iWon ? 'VICTORY' : 'DEFEATED';
    resultTitle.className = iWon ? 'result-title win' : 'result-title lose';
    resultSubtitle.textContent = iWon
      ? `You cracked ${loserName}'s number first!`
      : `${winnerName} cracked your number first.`;
    resultAnswer.textContent = iWon
      ? `Your secret number was ${state.secretNumber} — they never cracked it.`
      : `Their secret number was ${answer}.`;
    rematchStatus.classList.add('hidden');
    btnPlayAgain.disabled = false;
    showScreen('gameover');
  });

  socket.on('opponent-wants-rematch', () => {
    rematchStatus.textContent = `${state.opponentName} wants a rematch!`;
    rematchStatus.classList.remove('hidden');
  });

  socket.on('rematch-start', () => {
    vsBadge.textContent = `${state.myName}  ⚔️  ${state.opponentName}`;
    btnSetNumber.disabled = false;
    btnSetNumber.textContent = 'Lock It In';
    inputSecret.value = '';
    clearError(setNumberError);
    opponentReadyMsg.classList.add('hidden');
    state.secretNumber = null;
    showScreen('setNumber');
  });

  socket.on('opponent-disconnected', ({ name }) => {
    const msg = `${name} has disconnected. The game has ended.`;
    if (state.phase === 'game') {
      resultIcon.textContent = '🏳️';
      resultTitle.textContent = 'ABANDONED';
      resultTitle.className = 'result-title draw';
      resultSubtitle.textContent = msg;
      resultAnswer.textContent = '';
      btnPlayAgain.classList.add('hidden');
      showScreen('gameover');
    } else {
      alert(msg);
      location.reload();
    }
  });

  socket.on('disconnect', () => {
    if (state.phase !== 'lobby') {
      alert('You were disconnected from the server. Please refresh.');
    }
  });
})();
