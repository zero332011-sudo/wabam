const SPY_MIN_PLAYERS = 4;
const SPY_MAX_PLAYERS = 8;
const TEXT_MAX_LENGTH = 120;

function jsonCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

function requirePlayers(players, minimum, maximum = Infinity) {
  if (!Array.isArray(players) || players.length < minimum || players.length > maximum) {
    throw new Error(`players must contain ${minimum}${Number.isFinite(maximum) ? ` to ${maximum}` : ' or more'} players`);
  }

  const seen = new Set();
  return players.map(player => {
    if (!player || typeof player.peerId !== 'string' || !player.peerId.trim() ||
        typeof player.name !== 'string' || !player.name.trim()) {
      throw new Error('each player must have a non-empty peerId and name');
    }
    if (seen.has(player.peerId)) throw new Error('player peerIds must be unique');
    seen.add(player.peerId);
    return { peerId: player.peerId, name: player.name.trim() };
  });
}

function cleanText(value, label = 'text') {
  if (typeof value !== 'string') throw new Error(`${label} must be text`);
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  const length = Array.from(cleaned).length;
  if (length < 1 || length > TEXT_MAX_LENGTH) {
    throw new Error(`${label} must contain 1 to ${TEXT_MAX_LENGTH} characters`);
  }
  return cleaned;
}

function requirePlayer(players, peerId) {
  if (typeof peerId !== 'string' || !players.some(player => player.peerId === peerId)) {
    throw new Error('peer is not a player in this game');
  }
}

function requireState(state, gameType) {
  if (!state || typeof state !== 'object' || state.gameType !== gameType ||
      !Array.isArray(state.players) || !state.secret || typeof state.secret !== 'object') {
    throw new Error('invalid game state');
  }
  return jsonCopy(state);
}

function normalizeAnswer(text) {
  return text
    .normalize('NFKC')
    .replace(/ـ/gu, '')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLocaleLowerCase('und');
}

/**
 * Create an immutable-by-convention Spy game state. The caller (typically the
 * server) selects the spy and word; both are kept only in the fixed `secret`
 * field and are excluded from every public room view until the game ends.
 */
export function createSpyGame(players, { spyPeerId, word } = {}) {
  const cleanPlayers = requirePlayers(players, SPY_MIN_PLAYERS, SPY_MAX_PLAYERS);
  if (typeof spyPeerId !== 'string' || !cleanPlayers.some(player => player.peerId === spyPeerId)) {
    throw new Error('spyPeerId must identify a game player');
  }
  const cleanWord = typeof word === 'string' ? word.trim() : '';
  if (!cleanWord) throw new Error('word must be non-empty');

  return jsonCopy({
    gameType: 'spy',
    phase: 'hint',
    players: cleanPlayers,
    currentPlayerIndex: 0,
    hints: [],
    votes: [],
    result: null,
    secret: { spyPeerId, word: cleanWord }
  });
}

/**
 * Create an immutable-by-convention Guess game state. Only an absolute HTTP(S)
 * image URL is accepted; the answer remains private until a correct guess.
 */
export function createGuessGame(players, { answer, imageUrl } = {}) {
  const cleanPlayers = requirePlayers(players, 2);
  const cleanAnswer = typeof answer === 'string' ? answer.trim() : '';
  if (!cleanAnswer) throw new Error('answer must be non-empty');
  if (typeof imageUrl !== 'string' || !imageUrl.trim()) throw new Error('imageUrl must be a valid HTTP(S) URL');
  const cleanImageUrl = imageUrl.trim();
  const isPrivateSiteImage = /^\/api\/guess-round-image\/[a-f0-9]{32}$/.test(cleanImageUrl);
  let parsedUrl = null;
  if (!isPrivateSiteImage) {
    try {
      parsedUrl = new URL(cleanImageUrl);
    } catch {
      throw new Error('imageUrl must be a valid HTTP(S) URL or a private site image path');
    }
  }
  if (!isPrivateSiteImage && (!['http:', 'https:'].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password)) {
    throw new Error('imageUrl must be a valid HTTP(S) URL');
  }

  return jsonCopy({
    gameType: 'guess',
    phase: 'guess',
    players: cleanPlayers,
    currentPlayerIndex: 0,
    imageUrl: isPrivateSiteImage ? cleanImageUrl : parsedUrl.href,
    history: [],
    result: null,
    secret: { answer: cleanAnswer }
  });
}

/**
 * Return a fresh, JSON-safe personalized room view. Spy cards are delivered
 * only to players themselves; Guess reveals its answer only after a win.
 */
export function getRoomGameView(state, peerId) {
  if (!state || typeof state !== 'object' || !['spy', 'guess'].includes(state.gameType) ||
      !Array.isArray(state.players) || !state.secret || typeof state.secret !== 'object') {
    throw new Error('invalid game state');
  }

  const view = jsonCopy(state);
  delete view.secret;

  if (view.gameType === 'spy') {
    const voteComplete = view.phase === 'finished' || view.votes.length === view.players.length;
    if (!voteComplete) {
      // Keep evidence that a vote was submitted, but not whom it targeted.
      view.votes = view.votes.map(vote => ({ voterPeerId: vote.voterPeerId, submitted: true }));
    }
    if (view.phase === 'finished' && state.result) {
      view.reveal = {
        spyPeerId: state.result.spyPeerId,
        spyName: state.result.spyName,
        word: state.result.word
      };
    }

    if (typeof peerId === 'string' && view.players.some(player => player.peerId === peerId)) {
      view.privateCard = peerId === state.secret.spyPeerId
        ? { role: 'spy' }
        : { role: 'player', word: state.secret.word };
    }
  } else if (view.phase === 'finished' && state.result) {
    view.answer = state.result.answer;
    view.winnerPeerId = state.result.winnerPeerId;
  }

  return jsonCopy(view);
}

/** Apply a turn-based hint or vote and return a fresh state. */
export function applySpyAction(state, peerId, action) {
  const next = requireState(state, 'spy');
  if (next.phase === 'finished') throw new Error('game is over');
  requirePlayer(next.players, peerId);
  if (!action || typeof action !== 'object') throw new Error('invalid action');

  const playerIndex = next.players.findIndex(player => player.peerId === peerId);
  if (action.type === 'hint') {
    if (next.phase !== 'hint') throw new Error('hints are not being accepted');
    if (playerIndex !== next.currentPlayerIndex) throw new Error('not this player\'s turn');
    const text = cleanText(action.text, 'hint');
    next.hints.push({ peerId, text });
    next.currentPlayerIndex += 1;
    if (next.currentPlayerIndex >= next.players.length) {
      next.phase = 'vote';
      next.currentPlayerIndex = 0;
    }
    return jsonCopy(next);
  }

  if (action.type === 'vote') {
    if (next.phase !== 'vote') throw new Error('voting is not being accepted');
    if (next.votes.some(vote => vote.voterPeerId === peerId)) throw new Error('player has already voted');
    if (typeof action.targetPeerId !== 'string' ||
        !next.players.some(player => player.peerId === action.targetPeerId)) {
      throw new Error('vote target must be a game player');
    }
    if (action.targetPeerId === peerId) throw new Error('players cannot vote for themselves');
    next.votes.push({ voterPeerId: peerId, targetPeerId: action.targetPeerId });

    if (next.votes.length === next.players.length) {
      const counts = new Map(next.players.map(player => [player.peerId, 0]));
      for (const vote of next.votes) counts.set(vote.targetPeerId, counts.get(vote.targetPeerId) + 1);
      const highest = Math.max(...counts.values());
      const leaders = [...counts].filter(([, count]) => count === highest).map(([id]) => id);
      const spyWins = leaders.length !== 1 || leaders[0] !== next.secret.spyPeerId;
      const spy = next.players.find(player => player.peerId === next.secret.spyPeerId);
      next.phase = 'finished';
      next.result = {
        winner: spyWins ? 'spy' : 'players',
        spyPeerId: spy.peerId,
        spyName: spy.name,
        word: next.secret.word
      };
    }
    return jsonCopy(next);
  }

  throw new Error('unknown Spy action type');
}

/** Apply the active player's single Guess attempt and return a fresh state. */
export function applyGuessAction(state, peerId, action) {
  const next = requireState(state, 'guess');
  if (next.phase === 'finished') throw new Error('game is over');
  requirePlayer(next.players, peerId);
  if (!action || typeof action !== 'object' || action.type !== 'guess') throw new Error('invalid Guess action');
  if (next.phase !== 'guess') throw new Error('guesses are not being accepted');
  if (next.players[next.currentPlayerIndex]?.peerId !== peerId) throw new Error('not this player\'s turn');

  const text = cleanText(action.text, 'guess');
  if (normalizeAnswer(text) === normalizeAnswer(next.secret.answer)) {
    next.phase = 'finished';
    next.result = { winnerPeerId: peerId, answer: next.secret.answer };
    next.history.push({ peerId, outcome: 'correct' });
    return jsonCopy(next);
  }

  // Never retain or echo the submitted text: it could expose answer material.
  next.history.push({ peerId, outcome: 'incorrect', message: 'إجابة غير صحيحة' });
  next.currentPlayerIndex = (next.currentPlayerIndex + 1) % next.players.length;
  return jsonCopy(next);
}
