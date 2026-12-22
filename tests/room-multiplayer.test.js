import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createXOGame, applyXOAction,
  createDuelGame, applyDuelAction,
  createYugiohGame, applyYugiohAction,
  getMultiplayerRoomGameView
} from '../games-app/room-multiplayer.js';

const players = [
  { peerId: 'player-one', name: 'الأول' },
  { peerId: 'player-two', name: 'الثاني' }
];

test('XO room state is immutable, turn-locked and detects a winner', () => {
  const initial = createXOGame(players);
  assert.throws(() => applyXOAction(initial, 'player-two', { type: 'move', cell: 0 }), /turn/);
  let state = initial;
  for (const [peerId, cell] of [
    ['player-one',0],['player-two',3],['player-one',1],['player-two',4],['player-one',2]
  ]) state = applyXOAction(state, peerId, { type: 'move', cell });
  assert.equal(state.status, 'finished');
  assert.equal(state.winnerPeerId, 'player-one');
  assert.equal(initial.board.every(cell => cell === ''), true);
  assert.throws(() => applyXOAction(state, 'player-two', { type: 'move', cell: 8 }), /active/);
});

test('Duel actions alternate turns and apply attack, shield, energy and healing rules', () => {
  let state = createDuelGame(players);
  assert.throws(() => applyDuelAction(state, 'player-two', { type: 'attack' }), /turn/);
  state = applyDuelAction(state, 'player-one', { type: 'defend' });
  assert.equal(state.players[0].shield, 15);
  state = applyDuelAction(state, 'player-two', { type: 'attack' });
  assert.equal(state.players[0].hp, 95, 'shield reduces the next attack to five damage');
  assert.equal(state.players[0].shield, 0);
  state = applyDuelAction(state, 'player-one', { type: 'heal' });
  assert.equal(state.players[0].hp, 100);
  assert.equal(state.players[0].energy, 1);
});

test('card duel hides private hands and decks, validates turns, summons, attacks and draws', () => {
  let state = createYugiohGame(players);
  const ownView = getMultiplayerRoomGameView(state, 'player-one');
  const opponentView = getMultiplayerRoomGameView(state, 'player-two');
  assert.equal(ownView.players[0].hand.length, 5);
  assert.equal(opponentView.players[0].hand.length, 0);
  assert.equal(opponentView.players[0].handCount, 5);
  assert.equal(Object.hasOwn(opponentView.players[0], 'deck'), false);
  assert.throws(() => applyYugiohAction(state, 'spectator', { type: 'summon', cardIndex: 0 }), /not a player/);
  assert.throws(() => applyYugiohAction(state, 'player-two', { type: 'summon', cardIndex: 0 }), /turn/);

  state = applyYugiohAction(state, 'player-one', { type: 'summon', cardIndex: 0 });
  assert.equal(state.players[0].field.length, 1);
  state = applyYugiohAction(state, 'player-one', { type: 'attack', attackerIndex: 0 });
  assert.equal(state.players[1].lifePoints, 5600);
  state = applyYugiohAction(state, 'player-one', { type: 'end-turn' });
  const beforeDraw = state.players[1].hand.length;
  state = applyYugiohAction(state, 'player-two', { type: 'end-turn' });
  assert.equal(state.players[0].hand.length, 5);
  assert.equal(state.players[1].hand.length, beforeDraw);
});

test('card duel set traps stay hidden and activate against the next attacker', () => {
  let state = createYugiohGame(players);
  state = applyYugiohAction(state, 'player-one', { type: 'summon', cardIndex: 0 });
  state = applyYugiohAction(state, 'player-one', { type: 'attack', attackerIndex: 0 });
  state = applyYugiohAction(state, 'player-one', { type: 'end-turn' });
  state = applyYugiohAction(state, 'player-two', { type: 'set', cardIndex: 4 });
  const publicView = getMultiplayerRoomGameView(state, 'player-one');
  assert.equal(publicView.players[1].field[0].faceDown, true);
  assert.equal(Object.hasOwn(publicView.players[1].field[0], 'name'), false);
  state = applyYugiohAction(state, 'player-two', { type: 'end-turn' });
  state = applyYugiohAction(state, 'player-one', { type: 'attack', attackerIndex: 0 });
  assert.equal(state.players[0].field.length, 0, 'the face-down trap destroys the attacking monster');
  assert.equal(state.players[1].field.length, 0, 'the trap is consumed when activated');
});
