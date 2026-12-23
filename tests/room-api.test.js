import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { formatTelegramMessage, formatWhatsAppCommandContent, readBotMessageTheme, runWithCommandReplyFormatting } from '../src/bot-message-theme.js';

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
  fs.mkdirSync(path.join(dataDir, 'shared'), { recursive: true });
  const legacyTheme = { botName: 'اسم قديم', messageHeader: 'ترويسة قديمة', messageFooter: 'تذييل قديم', responses: { '.test': 'رد معاينة' } };
  const legacyThemeText = JSON.stringify(legacyTheme, null, 2);
  fs.writeFileSync(path.join(dataDir, 'games', 'bot-theme.json'), legacyThemeText);
  fs.writeFileSync(path.join(dataDir, 'shared', 'developer-contact.json'), JSON.stringify({ number: '01055512345', message: 'اتصل لربط بوت' }));
  fs.writeFileSync(path.join(dataDir, 'shared', 'anime-library.json'), JSON.stringify({ sections: [{ name: 'المكتبة القديمة', animes: [{ name: 'أنمي محفوظ', episodes: [{ number: '1', url: 'https://media.example/old.mp4' }], sections: { 'موسم قديم': [{ number: '2', url: 'https://media.example/season.mp4' }] } }] }] }));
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
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', WABAM_DATA_DIR: dataDir, CONTACT_NUMBER: '', DEVELOPER_NUMBER: '', DEV_LOGIN_PASSWORD: 'room-api-test-developer-password' },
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
    const simulatorPage = await fetch(baseUrl + '/bot.html');
    assert.equal(simulatorPage.status, 200);
    const simulatorHtml = await simulatorPage.text();
    assert.match(simulatorHtml, /id="botAdmin"/);
    assert.match(simulatorHtml, /id="senderRole"/);
    assert.match(simulatorHtml, /api\/bot\/simulator/);
    assert.match(simulatorHtml, /id="messageHeader"/);
    assert.match(simulatorHtml, /api\/bot\/contact/);
    const animePage = await fetch(baseUrl + '/anime.html');
    assert.equal(animePage.status, 200);
    const animeHtml = await animePage.text();
    assert.match(animeHtml, /إضافة أنمي إلى قسم رئيسي/);
    assert.match(animeHtml, /إضافة قسم داخل أنمي/);
    assert.match(animeHtml, /إضافة قسم داخل قسم داخل أنمي/);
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
    const simulatorCatalogResponse = await fetch(baseUrl + '/api/bot/simulator');
    assert.equal(simulatorCatalogResponse.status, 200, 'the public simulator can read its safe preview catalog');
    const simulatorCatalog = await simulatorCatalogResponse.json();
    assert.equal(simulatorCatalog.groups.reduce((count, group) => count + group.commands.length, 0), 97);
    assert.equal([...simulatorCatalog.hiddenOtherPreview.label].length, 1);
    const publicContactResponse = await fetch(baseUrl + '/api/bot/contact');
    assert.equal(publicContactResponse.status, 200);
    assert.deepEqual(await publicContactResponse.json(), { ok: true, number: '201055512345', available: true, displayNumber: '+201055512345', telegramUrl: '' });
    fs.writeFileSync(path.join(dataDir, 'shared', 'developer-contact.json'), JSON.stringify({ number: 'not-a-real-number' }));
    const absentContactResponse = await fetch(baseUrl + '/api/bot/contact');
    assert.equal(absentContactResponse.status, 200);
    assert.deepEqual(await absentContactResponse.json(), { ok: true, number: '', available: false, displayNumber: '', telegramUrl: '' }, 'the API never invents a contact when none is configured');
    const migratedThemeResponse = await fetch(baseUrl + '/api/bot/theme');
    assert.equal(migratedThemeResponse.status, 200);
    assert.deepEqual((await migratedThemeResponse.json()).theme, legacyTheme, 'legacy theme remains loadable after moving theme storage to shared data');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'shared', 'bot-theme.json'), 'utf8')), legacyTheme, 'legacy settings are copied into shared data');
    assert.equal(fs.readFileSync(path.join(dataDir, 'games', 'bot-theme.json'), 'utf8'), legacyThemeText, 'legacy theme file is preserved during migration');
    const workerTheme = readBotMessageTheme(path.join(dataDir, 'shared'));
    assert.equal(workerTheme.botName, legacyTheme.botName, 'bot workers keep the migrated bot name');
    assert.equal(workerTheme.messageHeader, legacyTheme.messageHeader, 'bot workers keep the migrated header');
    assert.equal(workerTheme.messageFooter, legacyTheme.messageFooter, 'bot workers keep the migrated footer');
    assert.deepEqual(workerTheme.responses, legacyTheme.responses, 'bot workers keep the migrated command responses');
    assert.equal(workerTheme.appearanceName, 'DRAGON BALL', 'the configured default appearance is merged with legacy formatting');
    const unauthorizedThemeWrite = await jsonRequest('/api/bot/theme', { botName: 'غير مصرح' });
    assert.equal(unauthorizedThemeWrite.status, 403, 'anonymous users cannot save live bot formatting');
    const oldLibraryResponse = await fetch(baseUrl + '/api/anime/library');
    const oldLibrary = (await oldLibraryResponse.json()).library;
    assert.equal(oldLibrary.sections[0].animes[0].name, 'أنمي محفوظ', 'legacy anime remains visible after normalization');
    assert.equal(oldLibrary.sections[0].animes[0].sections[0].name, 'موسم قديم', 'legacy anime section maps remain visible');
    const anonymousAnimeWrite = await jsonRequest('/api/anime/library', { action: 'add-section', section: { name: 'غير مصرح' } });
    assert.equal(anonymousAnimeWrite.status, 403, 'anime library writes remain developer-only');
    const developerLogin = await jsonRequest('/api/auth/developer', { password: 'room-api-test-developer-password' });
    assert.equal(developerLogin.status, 200);
    const cookie = (developerLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie, 'developer authentication issues a session cookie');
    const savedTheme = { botName: 'SON Live', messageHeader: 'أهلًا بكم', messageFooter: '— SON Live —', applyLiveFormatting: true, commandLabels: { '.test': 'تجربة' }, responses: { '.test': 'معاينة فقط' }, commandOrder: {} };
    const themeSaveResponse = await fetch(baseUrl + '/api/bot/theme', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(savedTheme) });
    assert.equal(themeSaveResponse.status, 200);
    const savedThemeResult = (await themeSaveResponse.json()).theme;
    assert.equal(savedThemeResult.messageHeader, 'أهلًا بكم');
    assert.equal(savedThemeResult.messageFooter, '— SON Live —');
    assert.equal(savedThemeResult.applyLiveFormatting, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dataDir, 'shared', 'bot-theme.json'), 'utf8')), savedThemeResult, 'developer settings are saved into the shared file read by both bots');
    const rawWhatsAppMessage = { text: 'نتيجة الأمر' };
    const unrelatedWhatsAppMessage = formatWhatsAppCommandContent(rawWhatsAppMessage, savedThemeResult);
    assert.deepEqual(unrelatedWhatsAppMessage, rawWhatsAppMessage, 'non-command WhatsApp messages are not reformatted');
    const commandWhatsAppMessage = await runWithCommandReplyFormatting(async () => {
      await Promise.resolve();
      return formatWhatsAppCommandContent(rawWhatsAppMessage, readBotMessageTheme(path.join(dataDir, 'shared')));
    });
    assert.equal(commandWhatsAppMessage.text, 'أهلًا بكم\n\nنتيجة الأمر\n\n— SON Live —', 'WhatsApp command replies use the saved formatting');
    assert.equal(rawWhatsAppMessage.text, 'نتيجة الأمر', 'formatting does not mutate the source response');
    const telegramMessage = formatTelegramMessage('نتيجة أمر تليجرام', savedThemeResult);
    assert.match(telegramMessage, /أهلًا بكم/);
    assert.match(telegramMessage, /نتيجة أمر تليجرام/);
    assert.match(telegramMessage, /— SON Live —/);
    assert.match(formatTelegramMessage('نص', {}), /🐉 DRAGON BALL/, 'Telegram keeps its original default framing');
    const disabledTheme = { ...savedThemeResult, applyLiveFormatting: false };
    const unformattedWhatsApp = await runWithCommandReplyFormatting(() => formatWhatsAppCommandContent(rawWhatsAppMessage, disabledTheme));
    assert.deepEqual(unformattedWhatsApp, rawWhatsAppMessage, 'the developer can disable custom live formatting');
    const defaultTelegram = formatTelegramMessage('نص', disabledTheme);
    assert.match(defaultTelegram, /🐉 DRAGON BALL/);
    assert.doesNotMatch(defaultTelegram, /أهلًا بكم|SON Live/);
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

    const animeWrite = async body => {
      const response = await fetch(baseUrl + '/api/anime/library', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    };
    let animeMutation = await animeWrite({ action: 'add-section', section: { name: 'قسم رئيسي جديد', description: 'قسم للاختبار' } });
    assert.equal(animeMutation.status, 200, JSON.stringify(animeMutation.data));
    animeMutation = await animeWrite({ action: 'add-anime', categoryPath: '1', anime: { name: 'أنمي جديد', description: 'وصف', imageUrl: '' } });
    assert.equal(animeMutation.status, 200, JSON.stringify(animeMutation.data));
    animeMutation = await animeWrite({ action: 'add-anime-section', categoryPath: '1', animeIndex: 0, section: { name: 'موسم جديد' } });
    assert.equal(animeMutation.status, 200, JSON.stringify(animeMutation.data));
    animeMutation = await animeWrite({ action: 'add-anime-subsection', categoryPath: '1', animeIndex: 0, animeSectionPath: '0', section: { name: 'جزء فرعي' } });
    assert.equal(animeMutation.status, 200, JSON.stringify(animeMutation.data));
    animeMutation = await animeWrite({ action: 'add-episode', categoryPath: '1', animeIndex: 0, animeSectionPath: '0/0', episode: { number: '3', thumbnailUrl: 'https://media.example/thumb.jpg', languages: { arabic: { url: 'https://media.example/new.mp4', qualities: {} } } } });
    assert.equal(animeMutation.status, 200, JSON.stringify(animeMutation.data));
    assert.deepEqual(animeMutation.data.library.sections[1].animes[0].sections[0].children[0].episodes.map(item => item.number), ['3']);
    assert.equal(animeMutation.data.library.sections[1].animes[0].sections[0].children[0].episodes[0].thumbnailUrl, 'https://media.example/thumb.jpg');
    const badEpisodeThumbnail = await animeWrite({ action: 'add-episode', categoryPath: '1', animeIndex: 0, animeSectionPath: '0/0', episode: { number: '4', thumbnailUrl: 'javascript:alert(1)', languages: { original: { url: 'https://media.example/4.mp4', qualities: {} } } } });
    assert.equal(badEpisodeThumbnail.status, 400, 'episode thumbnail URL must use HTTP or HTTPS');
    const duplicateAnimeSection = await animeWrite({ action: 'add-anime-section', categoryPath: '1', animeIndex: 0, section: { name: 'موسم جديد' } });
    assert.equal(duplicateAnimeSection.status, 409, 'duplicate nested section names are rejected');
    const badAnimePath = await animeWrite({ action: 'add-anime-subsection', categoryPath: '1', animeIndex: 0, animeSectionPath: '7', section: { name: 'قسم خطأ' } });
    assert.equal(badAnimePath.status, 400, 'nested section path must resolve within the selected anime');
    const savedAnimeLibrary = (await (await fetch(baseUrl + '/api/anime/library')).json()).library;
    assert.equal(savedAnimeLibrary.sections[0].animes[0].episodes[0].number, '1', 'pre-existing root episode was not lost');
    assert.equal(savedAnimeLibrary.sections[0].animes[0].sections[0].episodes[0].number, '2', 'pre-existing nested episode was not lost');

    const unsupportedGame = await create('unsupported-game-owner', 'لاعب محلي', 'not-a-game');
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

    const yugioh = await create('yugioh-owner-0001', 'مالك يوغي', 'yugioh');
    await join(yugioh, 'yugioh-player-0002', 'لاعب يوغي');
    const deckFor = base => Array.from({ length: 10 }, (_, index) => ({
      id: base + index, name: 'بطاقة اختبار ' + (base + index), type: 'Effect Monster',
      atk: 1000 + index, def: 900 + index
    }));
    const firstDeck = deckFor(7000), secondDeck = deckFor(8000);
    const firstDeckSubmit = await game(yugioh, yugioh.members[0], 'yugioh-deck', { deck: firstDeck });
    assert.equal(firstDeckSubmit.status, 200, JSON.stringify(firstDeckSubmit.data));
    assert.deepEqual(firstDeckSubmit.data.gameState.submittedPeerIds, [yugioh.members[0]]);
    assert.equal(Object.hasOwn(firstDeckSubmit.data.gameState, 'submittedDecks'), false, 'submitted deck contents stay private');
    assert.equal((await game(yugioh, yugioh.members[0], 'start')).status, 409, 'Yu-Gi-Oh cannot start before both decks are submitted');
    const secondDeckSubmit = await game(yugioh, yugioh.members[1], 'yugioh-deck', { deck: secondDeck });
    assert.equal(secondDeckSubmit.status, 200, JSON.stringify(secondDeckSubmit.data));
    const startedYugioh = await game(yugioh, yugioh.members[0], 'start');
    assert.equal(startedYugioh.status, 200, JSON.stringify(startedYugioh.data));
    assert.equal(startedYugioh.data.gameState.status, 'playing');
    const firstYugiohView = await snapshot(yugioh, yugioh.members[0]);
    const secondYugiohView = await snapshot(yugioh, yugioh.members[1]);
    for (const view of [firstYugiohView.data.room.gameState, secondYugiohView.data.room.gameState]) {
      assert.equal(Object.hasOwn(view, 'hands'), false, 'raw hands are never sent to clients');
      assert.equal(Object.hasOwn(view, 'decks'), false, 'raw decks are never sent to clients');
      assert.equal(view.myHand.length, 5, 'each player receives only their own starting hand');
    }
    assert.ok(firstYugiohView.data.room.gameState.myHand.every(card => firstDeck.some(own => own.id === card.id)));
    assert.ok(secondYugiohView.data.room.gameState.myHand.every(card => secondDeck.some(own => own.id === card.id)));
    const viewerJoin = await jsonRequest(`/api/rooms/${yugioh.code}/join`, {
      peerId: 'yugioh-viewer-0003', name: 'مشاهد يوغي', role: 'viewer'
    });
    assert.equal(viewerJoin.status, 200);
    const viewerToken = (await viewerJoin.json()).memberToken;
    const viewerSnapshot = await fetch(`${baseUrl}/api/rooms/${yugioh.code}?peerId=yugioh-viewer-0003&token=${viewerToken}`);
    assert.equal(viewerSnapshot.status, 200);
    const viewerState = (await viewerSnapshot.json()).room.gameState;
    assert.deepEqual(viewerState.myHand, [], 'spectators never receive a player hand');
    assert.equal((await game(yugioh, yugioh.members[1], 'yugioh-end-turn')).status, 403, 'Yu-Gi-Oh enforces turn order');
    const summon = await game(yugioh, yugioh.members[0], 'yugioh-summon', { handIndex: 0, slot: 0 });
    assert.equal(summon.status, 200, JSON.stringify(summon.data));
    assert.equal((await game(yugioh, yugioh.members[0], 'yugioh-summon', { handIndex: 0, slot: 1 })).status, 400, 'a player cannot summon twice in one turn');
    const updatedOpponentView = await snapshot(yugioh, yugioh.members[1]);
    assert.equal(updatedOpponentView.data.room.gameState.myHand.length, 5);
    assert.ok(updatedOpponentView.data.room.gameState.monsters.some(row => row.some(Boolean)), 'the opponent sees the public monster field');
    assert.equal((await game(yugioh, yugioh.members[0], 'yugioh-end-turn')).status, 200);
    const nextTurn = await snapshot(yugioh, yugioh.members[1]);
    assert.equal(nextTurn.data.room.gameState.myHand.length, 6, 'the next player draws one card at the start of their turn');
    const sseYugiohView = await readSseSnapshot(baseUrl, yugioh.code, yugioh.members[1], yugioh.tokens[yugioh.members[1]]);
    assert.equal(Object.hasOwn(sseYugiohView.gameState, 'hands'), false, 'Yu-Gi-Oh SSE snapshots never expose raw hands');
    assert.equal(Object.hasOwn(sseYugiohView.gameState, 'decks'), false, 'Yu-Gi-Oh SSE snapshots never expose raw decks');
    assert.ok(sseYugiohView.gameState.myHand.every(card => secondDeck.some(own => own.id === card.id)), 'SSE sends only the connected player’s hand');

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
