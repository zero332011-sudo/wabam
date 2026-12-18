import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLudoState,
  getLegalLudoMoves,
  rollLudo,
  moveLudoToken,
  LUDO_SAFE_SQUARES,
  LUDO_FINISH_PROGRESS
} from '../games-app/public/ludo-engine.js';

function withTokens(state, tokenPositions) {
  const next = structuredClone(state);
  for (const [peerId, positions] of Object.entries(tokenPositions)) {
    const player = next.players.find(candidate => candidate.peerId === peerId);
    assert.ok(player, `unknown player ${peerId}`);
    player.tokens = [...positions];
  }
  return next;
}

function squareProgress(startSquare, square) {
  return (square - startSquare + 52) % 52;
}

test('creates 2–4 player serializable states with four tokens each', () => {
  const state = createLudoState(['p1', 'p2']);
  assert.deepEqual(state.players.map(player => player.tokens), [
    [-1, -1, -1, -1], [-1, -1, -1, -1]
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
  assert.throws(() => createLudoState(['only-one']), /2 and 4/);
  assert.throws(() => createLudoState(['same', 'same']), /unique/);
});

test('a six is required to leave base, starts at square zero, and grants another turn', () => {
  const initial = createLudoState(['red-player', 'green-player']);
  const unchanged = rollLudo(initial, 'red-player', 6);
  assert.equal(initial.pendingRoll, null, 'input state is not mutated');
  assert.deepEqual(getLegalLudoMoves(unchanged, 'red-player'), [0, 1, 2, 3]);
  const moved = moveLudoToken(unchanged, 'red-player', 0);
  assert.equal(moved.players[0].tokens[0], 0);
  assert.equal(moved.currentPlayerIndex, 0);
  assert.equal(moved.pendingRoll, null);

  assert.throws(() => moveLudoToken(rollLudo(initial, 'red-player', 6), 'red-player', 4), /cannot make a legal move/);
  const noMove = rollLudo(initial, 'red-player', 5);
  assert.equal(noMove.currentPlayerIndex, 1);
  assert.equal(noMove.pendingRoll, null);
});

test('three consecutive sixes forfeit the turn and ordinary rolls reset the counter', () => {
  let state = withTokens(createLudoState(['p1', 'p2']), { p1: [0, -1, -1, -1] });
  for (let count = 1; count <= 2; count++) {
    state = moveLudoToken(rollLudo(state, 'p1', 6), 'p1', 0);
    assert.equal(state.consecutiveSixes, count);
    assert.equal(state.currentPlayerIndex, 0);
  }
  const thirdSix = rollLudo(state, 'p1', 6);
  assert.equal(thirdSix.currentPlayerIndex, 1);
  assert.equal(thirdSix.pendingRoll, null);
  assert.equal(thirdSix.consecutiveSixes, 0);

  const oneSix = moveLudoToken(rollLudo(withTokens(createLudoState(['p1', 'p2']), { p1: [0, -1, -1, -1] }), 'p1', 6), 'p1', 0);
  const regularRoll = rollLudo(oneSix, 'p1', 2);
  const regularMove = moveLudoToken(regularRoll, 'p1', 0);
  assert.equal(regularMove.currentPlayerIndex, 1);
  assert.equal(regularMove.consecutiveSixes, 0);
});

test('a regular move advances progress and passes the turn; illegal rolls, moves and turns are rejected', () => {
  const state = withTokens(createLudoState(['p1', 'p2']), { p1: [3, -1, -1, -1] });
  assert.throws(() => rollLudo(state, 'p2', 2), /not this player's turn/);
  assert.throws(() => rollLudo(state, 'p1', 0), /integer from 1 to 6/);
  const rolled = rollLudo(state, 'p1', 2);
  assert.deepEqual(getLegalLudoMoves(rolled, 'p2'), []);
  assert.throws(() => moveLudoToken(rolled, 'p1', 1), /cannot make a legal move/);
  assert.throws(() => rollLudo(rolled, 'p1', 1), /already awaiting/);
  const moved = moveLudoToken(rolled, 'p1', 0);
  assert.equal(moved.players[0].tokens[0], 5);
  assert.equal(moved.currentPlayerIndex, 1);
  assert.equal(moved.players[0].tokens[1], -1);
});

test('captures an opponent on an ordinary shared square, but never captures its own token', () => {
  const state = withTokens(createLudoState(['p1', 'p2']), {
    p1: [4, 5, -1, -1],
    p2: [squareProgress(13, 5), -1, -1, -1]
  });
  const moved = moveLudoToken(rollLudo(state, 'p1', 1), 'p1', 0);
  assert.equal(moved.players[0].tokens[0], 5);
  assert.equal(moved.players[0].tokens[1], 5, 'same-color token remains in place');
  assert.equal(moved.players[1].tokens[0], -1, 'captured enemy returns to base');
  assert.equal(moved.currentPlayerIndex, 0, 'capture grants an extra roll');
});

test('the conventional star squares are safe from capture', () => {
  assert.deepEqual(LUDO_SAFE_SQUARES, [0, 8, 13, 21, 26, 34, 39, 47]);
  const target = 8;
  const state = withTokens(createLudoState(['p1', 'p2']), {
    p1: [6, -1, -1, -1],
    p2: [squareProgress(13, target), -1, -1, -1]
  });
  const moved = moveLudoToken(rollLudo(state, 'p1', 1), 'p1', 0);
  assert.equal(moved.players[0].tokens[0], 7);
  assert.equal(moved.players[1].tokens[0], squareProgress(13, target));
  assert.equal(moved.currentPlayerIndex, 1, 'landing safely does not grant a capture turn');
});

test('home lane is usable and reaching finish requires an exact roll', () => {
  const state = withTokens(createLudoState(['p1', 'p2']), { p1: [51, -1, -1, -1] });
  const entersHome = moveLudoToken(rollLudo(state, 'p1', 5), 'p1', 0);
  assert.equal(entersHome.players[0].tokens[0], 56);
  assert.equal(entersHome.currentPlayerIndex, 1);

  const overshootState = withTokens(createLudoState(['p1', 'p2']), { p1: [56, -1, -1, -1] });
  const overshoot = rollLudo(overshootState, 'p1', 2);
  assert.equal(overshoot.currentPlayerIndex, 1, 'an overshooting roll has no legal move and passes');
  assert.equal(overshoot.pendingRoll, null);

  const exactState = withTokens(createLudoState(['p1', 'p2']), { p1: [55, -1, -1, -1] });
  const exactFinish = moveLudoToken(rollLudo(exactState, 'p1', 2), 'p1', 0);
  assert.equal(exactFinish.players[0].tokens[0], LUDO_FINISH_PROGRESS);
  assert.equal(exactFinish.currentPlayerIndex, 0, 'finishing a token grants an extra roll');
});

test('finishing all four tokens ends the game and identifies its winner', () => {
  const state = withTokens(createLudoState(['p1', 'p2']), {
    p1: [LUDO_FINISH_PROGRESS, LUDO_FINISH_PROGRESS, LUDO_FINISH_PROGRESS, 56]
  });
  const finished = moveLudoToken(rollLudo(state, 'p1', 1), 'p1', 3);
  assert.equal(finished.gameOver, true);
  assert.equal(finished.winnerPeerId, 'p1');
  assert.equal(finished.players[0].tokens.every(position => position === LUDO_FINISH_PROGRESS), true);
  assert.throws(() => rollLudo(finished, 'p1', 6), /game is over/);
});

test('when no token can move, the roll passes immediately, including a six', () => {
  // Policy choice: a roll with no legal token advances the turn without a bonus roll.
  const state = withTokens(createLudoState(['p1', 'p2']), {
    p1: [LUDO_FINISH_PROGRESS, LUDO_FINISH_PROGRESS, LUDO_FINISH_PROGRESS, LUDO_FINISH_PROGRESS]
  });
  const passed = rollLudo(state, 'p1', 6);
  assert.equal(passed.currentPlayerIndex, 1);
  assert.equal(passed.pendingRoll, null);
});
