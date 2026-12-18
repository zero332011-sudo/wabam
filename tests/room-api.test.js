import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return port;
}

async function readSseSnapshot(baseUrl, code, peerId, token) {
  const controller = new AbortController();
  try {
    const response = await fetch(`${baseUrl}/api/rooms/${code}/events?peerId=${encodeURIComponent(peerId)}&token=${encodeURIComponent(token)}`, { signal: controller.signal });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    let text = '';
    for (let i = 0; i < 8; i++) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
      const match = text.match(/data: (\{[^\n]+\})\n\n/);
      if (match) {
        const event = JSON.parse(match[1]);
        if (event.type === 'snapshot') return event.room;
      }
    }
    assert.fail('SSE snapshot event was not received');
  } finally {
    controller.abort();
  }
}

test('HTTP room APIs enforce roles and keep private game state out of other players’ views', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-room-api-'));
  const dataDir = path.join(root, 'data');
  const legacyToken = 'a'.repeat(64);
  const legacyOwner = 'legacy-owner-0001';
  const legacyPlayer = 'legacy-player-0002';
  fs.mkdirSync(path.join(dataDir, 'games'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'games', 'rooms.json'), JSON.stringify([{
    code: 'AB234C', ownerId: legacyOwner, createdAt: new Date().toISOString(), updatedAt: Date.now(), game: 'ludo',
    members: [
      { peerId: legacyOwner, name: 'لاعب قديم ١', role: 'player', tokenHash: createHash('sha256').update(legacyToken).digest('hex') },
      { peerId: legacyPlayer, name: 'لاعب قديم ٢', role: 'player', tokenHash: createHash('sha256').update('b'.repeat(64)).digest('hex') }
    ],
    gameState: { status: 'playing', players: [
      { peerId: legacyOwner, name: 'لاعب قديم ١', position: 5, color: 'أحمر' },
      { peerId: legacyPlayer, name: 'لاعب قديم ٢', position: 11, color: 'أزرق' }
    ], turnIndex: 1, dice: null, winnerId: null, revision: 7 }
  }]));
  const port = await unusedPort();
  const child = spawn(process.execPath, [path.resolve('games-app/server.js')], {
    cwd: path.resolve('.'),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', WABAM_DATA_DIR: dataDir, DEV_LOGIN_PASSWORD: 'room-api-test-developer-password' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    let ready = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      if (child.exitCode !== null) throw new Error('Game server exited early: ' + output);
      try {
        if ((await fetch(baseUrl + '/health')).ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, 'game server should become healthy');
    const migratedResponse = await fetch(`${baseUrl}/api/rooms/AB234C?peerId=${legacyOwner}&token=${legacyToken}`);
    assert.equal(migratedResponse.status, 200);
    const migratedState = (await migratedResponse.json()).room.gameState;
    assert.equal(migratedState.gameType, 'ludo');
    assert.equal(migratedState.currentPlayerIndex, 1);
    assert.equal(migratedState.players[0].tokens.length, 4);
    assert.deepEqual(migratedState.players.map(player => player.tokens[0]), [5, 11]);
    assert.equal(migratedState.revision, 7);
    const sitemap = await fetch(baseUrl + '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.headers.get('content-type') || '', /application\/xml/);

    const jsonRequest = async (url, body) => fetch(baseUrl + url, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    const create = async (peerId, name, game) => {
      const response = await jsonRequest('/api/rooms/create', { peerId, name, game });
      const data = await response.json();
      assert.equal(response.status, 201, JSON.stringify(data));
      return { code: data.room.code, game: data.room.game, tokens: { [peerId]: data.memberToken }, members: [peerId] };
    };
    const join = async (room, peerId, name) => {
      const response = await jsonRequest(`/api/rooms/${room.code}/join`, { peerId, name });
      const data = await response.json();
      assert.equal(response.status, 200, JSON.stringify(data));
      room.tokens[peerId] = data.memberToken;
      room.members.push(peerId);
      return data;
    };
    const game = async (room, peerId, action, fields = {}) => {
      const response = await jsonRequest(`/api/rooms/${room.code}/game`, {
        peerId, token: room.tokens[peerId], action, ...fields
      });
      return { status: response.status, data: await response.json() };
    };
    const snapshot = async (room, peerId) => {
      const query = new URLSearchParams({ peerId, token: room.tokens[peerId] });
      const response = await fetch(`${baseUrl}/api/rooms/${room.code}?${query}`);
      return { status: response.status, data: await response.json() };
    };

    const anonymousPreview = await fetch(baseUrl + '/api/developer/command-previews');
    assert.equal(anonymousPreview.status, 403, 'command previews require a server-authenticated developer session');
    const developerLogin = await jsonRequest('/api/auth/developer', { password: 'room-api-test-developer-password' });
    assert.equal(developerLogin.status, 200);
    const cookie = (developerLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie, 'developer authentication issues a session cookie');
    for (let i = 0; i < 9; i++) {
      const failed = await fetch(baseUrl + '/api/auth/developer', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.' + (i + 1) },
        body: JSON.stringify({ password: 'wrong-password-' + i })
      });
      assert.equal(failed.status, 401, 'client-supplied forwarding headers cannot change the limiter identity');
    }
    const blocked = await fetch(baseUrl + '/api/auth/developer', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.77' },
      body: JSON.stringify({ password: 'another-wrong-password' })
    });
    assert.equal(blocked.status, 429, 'the request address is used instead of spoofable X-Forwarded-For');
    const developerPreview = await fetch(baseUrl + '/api/developer/command-previews', { headers: { cookie } });
    assert.equal(developerPreview.status, 200);
    const previewCatalog = await developerPreview.json();
    assert.equal(previewCatalog.groups.reduce((count, group) => count + group.commands.length, 0), 97);
    assert.equal([...previewCatalog.hiddenOtherPreview.label].length, 1, 'the final preview button has a single zero-width label');
    const allPreviews = previewCatalog.groups.flatMap(group => group.commands);
    const stickerPreview = allPreviews.find(item => item.id === 'general-sticker');
    assert.match(stickerPreview.description, /صورة أو فيديو أو وسيط مدعوم/);
    const promotionPreview = allPreviews.find(item => item.id === 'promote-rank');
    assert.match(promotionPreview.access, /2–42/);
    assert.match(promotionPreview.access, /45–49 للمطورين فقط/);
    assert.match(promotionPreview.description, /2 إلى 42 للمشرف/);
    assert.match(promotionPreview.description, /2 إلى 49 للمطور/);

    const unsupportedGame = await create('unsupported-xo-owner', 'لاعب محلي', 'xo');
    assert.equal(unsupportedGame.game, 'ludo', 'unsupported room games fall back to a supported game');

    const spy = await create('spy-owner-0001', 'صاحب الغرفة', 'spy');
    await join(spy, 'spy-player-0002', 'لاعب ٢');
    await join(spy, 'spy-player-0003', 'لاعب ٣');
    assert.equal((await game(spy, spy.members[0], 'start')).status, 400, 'Spy cannot start with fewer than four players');
    await join(spy, 'spy-player-0004', 'لاعب ٤');
    assert.equal((await game(spy, spy.members[1], 'start')).status, 403, 'only the room owner starts a game');
    const startedSpy = await game(spy, spy.members[0], 'start');
    assert.equal(startedSpy.status, 200);
    assert.equal(startedSpy.data.gameState.phase, 'hint');

    const personalized = new Map();
    for (const peerId of spy.members) {
      const result = await snapshot(spy, peerId);
      assert.equal(result.status, 200);
      const state = result.data.room.gameState;
      assert.equal(Object.hasOwn(state, 'secret'), false);
      assert.equal(JSON.stringify(state).includes('spyPeerId'), false);
      assert.ok(state.privateCard, 'each member receives only their personal card');
      personalized.set(peerId, state);
    }
    assert.equal([...personalized.values()].filter(state => state.privateCard.role === 'spy').length, 1);
    assert.equal([...personalized.values()].filter(state => state.privateCard.role === 'player' && state.privateCard.word).length, 3);
    const sseRoom = await readSseSnapshot(baseUrl, spy.code, spy.members[3], spy.tokens[spy.members[3]]);
    assert.equal(Object.hasOwn(sseRoom.gameState, 'secret'), false);
    assert.equal(JSON.stringify(sseRoom.gameState).includes('spyPeerId'), false);
    assert.ok(sseRoom.gameState.privateCard, 'SSE snapshot is personalized to the connected player');
    const ssePeerId = spy.members[3];
    const reconnect = await jsonRequest(`/api/rooms/${spy.code}/join`, {
      peerId: ssePeerId, name: 'لاعب ٤', token: spy.tokens[ssePeerId]
    });
    assert.equal(reconnect.status, 200, 'the member reconnects with the same session token after SSE closes');

    assert.equal((await game(spy, spy.members[1], 'spy', { spyAction: { type: 'hint', text: 'تلميح خارج الدور' } })).status, 400);
    for (const peerId of spy.members) {
      assert.equal((await game(spy, peerId, 'spy', { spyAction: { type: 'hint', text: 'تلميح ' + peerId } })).status, 200);
    }
    const voting = await snapshot(spy, spy.members[0]);
    assert.equal(voting.data.room.gameState.phase, 'vote');
    const spyId = [...personalized].find(([, state]) => state.privateCard.role === 'spy')[0];
    const target = peerId => peerId === spy.members[0] ? spy.members[1] : spy.members[0];
    assert.equal((await game(spy, spyId, 'spy', { spyAction: { type: 'vote', targetPeerId: target(spyId) } })).status, 200);
    const midVote = await snapshot(spy, spy.members[2]);
    assert.equal(midVote.data.room.gameState.votes[0].submitted, true);
    assert.equal(Object.hasOwn(midVote.data.room.gameState.votes[0], 'targetPeerId'), false);
    assert.equal(JSON.stringify(midVote.data.room.gameState).includes('targetPeerId'), false);

    const viewerOwner = await create('viewer-owner-0001', 'مالك مشاهد', 'ludo');
    await join(viewerOwner, 'viewer-player-0002', 'لاعب');
    const ownerRole = await jsonRequest(`/api/rooms/${viewerOwner.code}/join`, {
      peerId: viewerOwner.members[0], token: viewerOwner.tokens[viewerOwner.members[0]], name: 'مالك مشاهد', role: 'viewer'
    });
    assert.equal(ownerRole.status, 200);
    assert.equal((await game(viewerOwner, viewerOwner.members[0], 'select', { game: 'chess' })).status, 403);
    assert.equal((await game(viewerOwner, viewerOwner.members[0], 'start')).status, 403);

    const chessFull = await create('chess-full-owner-01', 'أبيض', 'chess');
    await join(chessFull, 'chess-full-player-02', 'أسود');
    const viewerId = 'chess-full-viewer-03';
    const viewerJoinResponse = await jsonRequest(`/api/rooms/${chessFull.code}/join`, { peerId: viewerId, name: 'مشاهد', role: 'viewer' });
    assert.equal(viewerJoinResponse.status, 200);
    const viewerJoinData = await viewerJoinResponse.json();
    const seatEscalationResponse = await jsonRequest(`/api/rooms/${chessFull.code}/join`, {
      peerId: viewerId, token: viewerJoinData.memberToken, name: 'مشاهد', role: 'player'
    });
    assert.equal(seatEscalationResponse.status, 409, 'an existing viewer cannot bypass a full game seat limit');

    const guess = await create('guess-owner-0001', 'لاعب خمن ١', 'guess');
    await join(guess, 'guess-player-0002', 'لاعب خمن ٢');
    assert.equal((await fetch(baseUrl + '/api/guess-images')).status, 404, 'there is no public answer-list endpoint');
    assert.equal((await fetch(baseUrl + '/api/guess-images/known-answer.jpg')).status, 404, 'there is no public filename/image endpoint');
    const startedGuess = await game(guess, guess.members[0], 'start');
    assert.equal(startedGuess.status, 200, JSON.stringify(startedGuess.data));
    const guessView = startedGuess.data.gameState;
    assert.match(guessView.imageUrl, /^\/api\/guess-round-image\/[a-f0-9]{32}$/);
    assert.equal(Object.hasOwn(guessView, 'secret'), false);
    assert.equal(Object.hasOwn(guessView, 'answer'), false);
    assert.equal(JSON.stringify(guessView).includes('imageFile'), false);
    const picture = await fetch(baseUrl + guessView.imageUrl);
    assert.equal(picture.status, 200, 'guess round image should be served through its opaque key');
    assert.match(picture.headers.get('content-type') || '', /^image\//);
    assert.equal((await game(guess, guess.members[1], 'guess', { text: 'إجابة ليست هي 998877' })).status, 400, 'Guess enforces turn order');
    const incorrect = await game(guess, guess.members[0], 'guess', { text: 'تخمين غير صحيح 998877' });
    assert.equal(incorrect.status, 200);
    assert.equal(incorrect.data.gameState.history[0].outcome, 'incorrect');
    assert.equal(JSON.stringify(incorrect.data.gameState).includes('تخمين غير صحيح'), false, 'wrong guesses are not echoed into public history');
    assert.equal(Object.hasOwn(incorrect.data.gameState, 'answer'), false);

    const overflow = await create('overflow-owner-01', 'مالك', 'guess');
    for (let i = 2; i <= 5; i++) await join(overflow, 'overflow-player-' + String(i).padStart(2, '0'), 'لاعب ' + i);
    assert.equal((await game(overflow, overflow.members[0], 'select', { game: 'ludo' })).status, 409, 'changing to a smaller game cannot silently drop seated players');
    const demoted = overflow.members[4];
    const viewerResponse = await jsonRequest(`/api/rooms/${overflow.code}/join`, {
      peerId: demoted, token: overflow.tokens[demoted], name: 'مشاهد', role: 'viewer'
    });
    assert.equal(viewerResponse.status, 200);
    assert.equal((await game(overflow, overflow.members[0], 'select', { game: 'ludo' })).status, 200);
    const ludoAfterDemotion = await game(overflow, overflow.members[0], 'start');
    assert.equal(ludoAfterDemotion.status, 200);
    assert.equal(ludoAfterDemotion.data.gameState.players.length, 4);
    assert.equal((await game(overflow, overflow.members[0], 'start')).status, 409, 'the owner cannot reset a live match by starting again');

    const ludo = await create('ludo-owner-0001', 'لاعب لودو ١', 'ludo');
    await join(ludo, 'ludo-player-0002', 'لاعب لودو ٢');
    const startedLudo = await game(ludo, ludo.members[0], 'start');
    assert.equal(startedLudo.status, 200);
    assert.equal((await game(ludo, ludo.members[0], 'start')).status, 409, 'a live Ludo match cannot be reset through the API');
    assert.equal(startedLudo.data.gameState.players.length, 2);
    assert.ok(startedLudo.data.gameState.players.every(player => Array.isArray(player.tokens) && player.tokens.length === 4), 'every Ludo player starts with four tokens');
    assert.equal((await game(ludo, ludo.members[1], 'roll')).status, 400, 'Ludo rejects a dice roll outside the active turn');
    assert.equal((await game(ludo, ludo.members[0], 'move-token', { tokenIndex: 0 })).status, 400, 'Ludo rejects token movement before a legal roll');
    const roll = await game(ludo, ludo.members[0], 'roll');
    assert.equal(roll.status, 200);
    assert.ok(roll.data.gameState.pendingRoll === null || (roll.data.gameState.pendingRoll >= 1 && roll.data.gameState.pendingRoll <= 6));

    const gameStateWithoutToken = await fetch(`${baseUrl}/api/rooms/${ludo.code}?peerId=${encodeURIComponent(ludo.members[0])}`);
    assert.equal(gameStateWithoutToken.status, 403, 'private room snapshots require the member token');
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2_000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
