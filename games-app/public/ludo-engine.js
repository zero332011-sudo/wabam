/**
 * Pure, deterministic rules engine for classic Ludo.
 * Token progress is -1 in base, 0–51 on the shared loop, 52–57 in the
 * player's private home lane, and 57 means finished. A six to leave base
 * places a token at progress 0; the exact finish target is progress 57.
 * No-blockade rules are applied: friendly tokens may share a square.
 */

export const LUDO_TOKENS_PER_PLAYER = 4;
export const LUDO_SHARED_TRACK_LENGTH = 52;
export const LUDO_HOME_LANE_LENGTH = 6;
export const LUDO_FINISH_PROGRESS = 57;
export const LUDO_COLORS = Object.freeze(['red', 'blue', 'yellow', 'green']);
export const LUDO_START_SQUARES = Object.freeze([0, 13, 26, 39]);

/**
 * Board-safe global shared-track squares, numbered clockwise from red's
 * start at 0. These are the four color starts plus the four conventional
 * star/safe squares (8, 21, 34, 47) on a 52-square classic Ludo loop.
 * A token in its private home lane is never capturable.
 */
export const LUDO_SAFE_SQUARES = Object.freeze([0, 8, 13, 21, 26, 34, 39, 47]);

function normalizePlayers(players) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 4) {
    throw new RangeError('Ludo requires between 2 and 4 players.');
  }
  const peerIds = players.map(player => typeof player === 'string' ? player : player?.peerId);
  if (peerIds.some(peerId => typeof peerId !== 'string' || peerId.length === 0)) {
    throw new TypeError('Each player must have a non-empty peerId string.');
  }
  if (new Set(peerIds).size !== peerIds.length) {
    throw new TypeError('Player peerIds must be unique.');
  }
  return peerIds.map((peerId, index) => ({
    peerId,
    color: LUDO_COLORS[index],
    startSquare: LUDO_START_SQUARES[index],
    tokens: Array(LUDO_TOKENS_PER_PLAYER).fill(-1)
  }));
}

/** Create a new JSON-serializable game state. Players may be peerId strings or {peerId} objects. */
export function createLudoState(players) {
  return {
    players: normalizePlayers(players),
    currentPlayerIndex: 0,
    pendingRoll: null,
    consecutiveSixes: 0,
    gameOver: false,
    winnerPeerId: null
  };
}

function playerIndex(state, peerId) {
  return state.players.findIndex(player => player.peerId === peerId);
}

function requireCurrentPlayer(state, peerId) {
  if (!state || !Array.isArray(state.players)) throw new TypeError('Invalid Ludo state.');
  if (state.gameOver) throw new Error('The Ludo game is over.');
  if (state.players[state.currentPlayerIndex]?.peerId !== peerId) {
    throw new Error('It is not this player\'s turn.');
  }
}

function sharedSquare(player, progress) {
  return (player.startSquare + progress) % LUDO_SHARED_TRACK_LENGTH;
}

function legalMovesForCurrentRoll(state, currentIndex, dice) {
  const player = state.players[currentIndex];
  const moves = [];
  for (let tokenIndex = 0; tokenIndex < player.tokens.length; tokenIndex++) {
    const progress = player.tokens[tokenIndex];
    if (progress === -1) {
      if (dice === 6) moves.push(tokenIndex);
      continue;
    }
    if (progress + dice <= LUDO_FINISH_PROGRESS) moves.push(tokenIndex);
  }
  return moves;
}

/**
 * Return legal token indices for the current player's pending roll, or []
 * for every other peer / when no roll is awaiting a move.
 */
export function getLegalLudoMoves(state, peerId) {
  if (!state || !Array.isArray(state.players) || state.gameOver) return [];
  const index = playerIndex(state, peerId);
  if (index < 0 || index !== state.currentPlayerIndex || !Number.isInteger(state.pendingRoll)) return [];
  return legalMovesForCurrentRoll(state, index, state.pendingRoll);
}

/**
 * Apply an explicitly supplied die value. If no move is possible, pass the
 * turn immediately (even after a six); this is the engine's no-move policy.
 */
export function rollLudo(state, peerId, dice) {
  requireCurrentPlayer(state, peerId);
  if (state.pendingRoll !== null) throw new Error('A roll is already awaiting a move.');
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) {
    throw new RangeError('The die value must be an integer from 1 to 6.');
  }

  const consecutiveSixes = Number.isInteger(state.consecutiveSixes) ? state.consecutiveSixes : 0;
  if (dice === 6 && consecutiveSixes >= 2) {
    return {
      ...state,
      currentPlayerIndex: (state.currentPlayerIndex + 1) % state.players.length,
      pendingRoll: null,
      consecutiveSixes: 0
    };
  }

  const legalTokenIndices = legalMovesForCurrentRoll(state, state.currentPlayerIndex, dice);
  if (legalTokenIndices.length === 0) {
    return {
      ...state,
      currentPlayerIndex: (state.currentPlayerIndex + 1) % state.players.length,
      pendingRoll: null,
      consecutiveSixes: 0
    };
  }
  return { ...state, pendingRoll: dice, consecutiveSixes: dice === 6 ? consecutiveSixes + 1 : 0 };
}

/** Move one legal token after a pending roll and return a fresh state. */
export function moveLudoToken(state, peerId, tokenIndex) {
  requireCurrentPlayer(state, peerId);
  if (!Number.isInteger(state.pendingRoll)) throw new Error('Roll the die before moving a token.');
  const legalTokenIndices = getLegalLudoMoves(state, peerId);
  if (!Number.isInteger(tokenIndex) || !legalTokenIndices.includes(tokenIndex)) {
    throw new Error('That token cannot make a legal move for the pending roll.');
  }

  const currentIndex = state.currentPlayerIndex;
  const mover = state.players[currentIndex];
  const dice = state.pendingRoll;
  const fromProgress = mover.tokens[tokenIndex];
  const toProgress = fromProgress === -1 ? 0 : fromProgress + dice;
  const players = state.players.map(player => ({ ...player, tokens: [...player.tokens] }));
  players[currentIndex].tokens[tokenIndex] = toProgress;

  let capturedCount = 0;
  if (toProgress < LUDO_SHARED_TRACK_LENGTH) {
    const landedSquare = sharedSquare(mover, toProgress);
    if (!LUDO_SAFE_SQUARES.includes(landedSquare)) {
      for (let otherIndex = 0; otherIndex < players.length; otherIndex++) {
        if (otherIndex === currentIndex) continue;
        for (let otherToken = 0; otherToken < players[otherIndex].tokens.length; otherToken++) {
          const progress = players[otherIndex].tokens[otherToken];
          if (progress >= 0 && progress < LUDO_SHARED_TRACK_LENGTH &&
              sharedSquare(players[otherIndex], progress) === landedSquare) {
            players[otherIndex].tokens[otherToken] = -1;
            capturedCount++;
          }
        }
      }
    }
  }

  const hasWon = players[currentIndex].tokens.every(progress => progress === LUDO_FINISH_PROGRESS);
  const nextState = {
    ...state,
    players,
    pendingRoll: null,
    consecutiveSixes: dice === 6 ? state.consecutiveSixes : 0,
    gameOver: hasWon,
    winnerPeerId: hasWon ? peerId : null,
    currentPlayerIndex: hasWon || dice === 6 || capturedCount > 0 || toProgress === LUDO_FINISH_PROGRESS
      ? currentIndex
      : (currentIndex + 1) % players.length
  };
  return nextState;
}
