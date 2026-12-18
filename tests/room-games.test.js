import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSpyGame,
  createGuessGame,
  getRoomGameView,
  applySpyAction,
  applyGuessAction
} from '../games-app/room-games.js';

const spyPlayers = [
  { peerId: 'p1', name: 'ليلى' },
  { peerId: 'p2', name: 'عمر' },
  { peerId: 'p3', name: 'سارة' },
  { peerId: 'spy', name: 'نديم' }
];
const secretWord = 'مكتبة';

function startVote(state = createSpyGame(spyPlayers, { spyPeerId: 'spy', word: secretWord })) {
  for (const player of spyPlayers) {
    state = applySpyAction(state, player.peerId, { type: 'hint', text: `تلميح ${player.name}` });
  }
  assert.equal(state.phase, 'vote');
  return state;
}

function voteAll(state, targets) {
  for (const player of spyPlayers) {
    state = applySpyAction(state, player.peerId, { type: 'vote', targetPeerId: targets[player.peerId] });
  }
  return state;
}

test('Spy creation rejects fewer than four players and invalid selected secrets', () => {
  assert.throws(() => createSpyGame(spyPlayers.slice(0, 3), { spyPeerId: 'p1', word: secretWord }), /players/);
  assert.throws(() => createSpyGame(spyPlayers, { spyPeerId: 'missing', word: secretWord }), /spyPeerId/);
  assert.throws(() => createSpyGame(spyPlayers, { spyPeerId: 'p1', word: '   ' }), /word/);
});

test('Spy private cards disclose only the requesting member card and never leak secret fields publicly', () => {
  const state = createSpyGame(spyPlayers, { spyPeerId: 'spy', word: secretWord });
  const spyView = getRoomGameView(state, 'spy');
  const regularView = getRoomGameView(state, 'p1');
  const spectatorView = getRoomGameView(state, 'watcher');

  assert.deepEqual(spyView.privateCard, { role: 'spy' });
  assert.deepEqual(regularView.privateCard, { role: 'player', word: secretWord });
  assert.equal('privateCard' in spectatorView, false);
  assert.equal('secret' in spyView, false);
  assert.equal('secret' in regularView, false);
  assert.equal(JSON.stringify(spyView).includes('spyPeerId'), false);
  assert.equal(Object.hasOwn(regularView, 'spyPeerId'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(regularView)), regularView);
});

test('Spy accepts hints only in turn order and automatically starts voting after the last hint', () => {
  const initial = createSpyGame(spyPlayers, { spyPeerId: 'spy', word: secretWord });
  assert.throws(() => applySpyAction(initial, 'p2', { type: 'hint', text: 'كلمة' }), /turn/);
  const afterFirst = applySpyAction(initial, 'p1', { type: 'hint', text: '  أمام   الباب  ' });
  assert.equal(afterFirst.hints[0].text, 'أمام الباب');
  assert.equal(initial.hints.length, 0, 'the input state is not mutated');
  let state = afterFirst;
  for (const player of spyPlayers.slice(1)) {
    state = applySpyAction(state, player.peerId, { type: 'hint', text: 'تلميح' });
  }
  assert.equal(state.phase, 'vote');
  assert.equal(state.currentPlayerIndex, 0);
  assert.throws(() => applySpyAction(state, 'p1', { type: 'hint', text: 'late hint' }), /hints/);
});

test('Spy vote targets stay hidden until all votes arrive and each member, including the spy, votes once', () => {
  let state = startVote();
  state = applySpyAction(state, 'spy', { type: 'vote', targetPeerId: 'p1' });
  const view = getRoomGameView(state, 'p2');
  assert.deepEqual(view.votes, [{ voterPeerId: 'spy', submitted: true }]);
  assert.equal(JSON.stringify(view).includes('targetPeerId'), false);
  assert.throws(() => applySpyAction(state, 'spy', { type: 'vote', targetPeerId: 'p2' }), /already voted/);

  state = applySpyAction(state, 'p1', { type: 'vote', targetPeerId: 'p2' });
  state = applySpyAction(state, 'p2', { type: 'vote', targetPeerId: 'p3' });
  state = applySpyAction(state, 'p3', { type: 'vote', targetPeerId: 'spy' });
  assert.equal(state.phase, 'finished');
  assert.deepEqual(getRoomGameView(state, 'p1').votes.map(vote => vote.targetPeerId), ['p1', 'p2', 'p3', 'spy']);
  assert.throws(() => applySpyAction(state, 'p1', { type: 'vote', targetPeerId: 'spy' }), /over/);
});

test('Spy wins for players only when the spy is the unique highest-voted target', () => {
  const playerWin = voteAll(startVote(), { p1: 'spy', p2: 'spy', p3: 'spy', spy: 'p1' });
  assert.equal(playerWin.result.winner, 'players');
  assert.deepEqual(getRoomGameView(playerWin, 'p2').reveal, {
    spyPeerId: 'spy', spyName: 'نديم', word: secretWord
  });

  const spyWin = voteAll(startVote(), { p1: 'p2', p2: 'p3', p3: 'p2', spy: 'p2' });
  assert.equal(spyWin.result.winner, 'spy');

  const tie = voteAll(startVote(), { p1: 'spy', p2: 'p3', p3: 'p2', spy: 'p1' });
  assert.equal(tie.result.winner, 'spy', 'a tie does not uniquely identify the spy');
});

test('Guess keeps the answer private, rejects spectators and wrong turns, then reveals only after a normalized correct guess', () => {
  const players = [
    { peerId: 'g1', name: 'مها' },
    { peerId: 'g2', name: 'كريم' }
  ];
  const initial = createGuessGame(players, { answer: 'مَكْتَبَة', imageUrl: 'https://images.example.test/hidden-object.jpg' });
  const initialView = getRoomGameView(initial, 'g1');
  assert.equal('answer' in initialView, false);
  assert.equal(JSON.stringify(initialView).includes('مَكْتَبَة'), false);
  assert.equal('privateCard' in getRoomGameView(initial, 'spectator'), false);
  assert.throws(() => applyGuessAction(initial, 'spectator', { type: 'guess', text: 'مكتبة' }), /not a player/);
  assert.throws(() => applyGuessAction(initial, 'g2', { type: 'guess', text: 'مكتبة' }), /turn/);
  assert.throws(() => applyGuessAction(initial, 'g1', { type: 'guess', text: '   ' }), /characters/);
  assert.throws(() => applyGuessAction(initial, 'g1', { type: 'guess', text: 'x'.repeat(121) }), /characters/);

  const wrong = applyGuessAction(initial, 'g1', { type: 'guess', text: 'إجابة بعيدة' });
  assert.equal(wrong.currentPlayerIndex, 1);
  assert.equal(wrong.history[0].outcome, 'incorrect');
  assert.equal(JSON.stringify(wrong.history).includes('مَكْتَبَة'), false);
  assert.equal(JSON.stringify(getRoomGameView(wrong, 'g2')).includes('answer'), false);

  const solved = applyGuessAction(wrong, 'g2', { type: 'guess', text: '  مكتبة  ' });
  assert.equal(solved.phase, 'finished');
  assert.equal(getRoomGameView(solved, 'g1').answer, 'مَكْتَبَة');
  assert.equal(getRoomGameView(solved, 'g2').winnerPeerId, 'g2');
  assert.throws(() => applyGuessAction(solved, 'g1', { type: 'guess', text: 'مكتبة' }), /over/);
});

test('Guess normalization ignores Arabic diacritics, tatweel and spacing plus English letter case', () => {
  const arabic = createGuessGame([
    { peerId: 'a', name: 'أ' }, { peerId: 'b', name: 'ب' }
  ], { answer: 'مَكْتَبَة', imageUrl: 'https://example.test/image.jpg' });
  const arabicWin = applyGuessAction(arabic, 'a', { type: 'guess', text: '  مـكْتَـبَة  ' });
  assert.equal(arabicWin.phase, 'finished');

  const english = createGuessGame([
    { peerId: 'a', name: 'أ' }, { peerId: 'b', name: 'ب' }
  ], { answer: 'Blue   Whale', imageUrl: 'https://example.test/whale.jpg' });
  assert.equal(applyGuessAction(english, 'a', { type: 'guess', text: ' blue whale ' }).phase, 'finished');
});
