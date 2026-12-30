import test from 'node:test';
import { gamesCommand, getGameMenuButtons } from '../whatsapp-bot/commands/games/games.js';
import { generalCommand } from '../whatsapp-bot/commands/main/general.js';
import assert from 'node:assert/strict';
import {
  buildChessInlinePayload,
  buildGamesInlineHtml,
  sendGamesHtmlApp,
  sendChessHtmlApp
} from '../whatsapp-bot/games/chess.js';

test('inline chess payload uses the supported single HTML section shape', () => {
  const html = '<!doctype html><html><body>chess</body></html>';
  const payload = buildChessInlinePayload(html);
  assert.equal(payload.sections.length, 1);
  assert.equal(
    payload.sections[0].view_model.primitive.__typename,
    'GenAIaeacdsnwHtmlPrimitive'
  );
  assert.equal(payload.sections[0].view_model.primitive.payload, html);
  assert.equal(payload.sections[0].view_model.primitive.url, '');
  assert.deepEqual(payload.sections[0].view_model.primitive.trusted_sources, []);
  assert.deepEqual(payload.embedded_screens, []);
});

test('WhatsApp chess command relays the inline payload before any fallback', async () => {
  const sent = [];
  const sock = {
    generateMessageTag: () => 'test-message-id',
    relayMessage: async (jid, payload, options) => {
      sent.push({ jid, payload, options });
    },
    sendMessage: async () => {
      throw new Error('document fallback should not run');
    }
  };

  const result = await sendChessHtmlApp(sock, '12345@s.whatsapp.net');
  assert.equal(result.mode, 'inline');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, '12345@s.whatsapp.net');
  assert.equal(sent[0].options.messageId, 'test-message-id');

  const encoded = sent[0].payload.botForwardedMessage.message.richResponseMessage.unifiedResponse.data;
  const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  assert.equal(decoded.sections[0].view_model.primitive.__typename, 'GenAIaeacdsnwHtmlPrimitive');
  assert.ok(decoded.sections[0].view_model.primitive.payload.includes('<html'));
});

test('WhatsApp game command never sends a website or HTML document if inline relay fails', async () => {
  const sent = [];
  const sock = {
    generateMessageTag: () => 'test-message-id',
    relayMessage: async () => {
      throw new Error('unsupported rich message');
    },
    sendMessage: async (jid, content, options) => {
      sent.push({ jid, content, options });
    }
  };

  const result = await sendChessHtmlApp(sock, '12345@s.whatsapp.net');
  assert.equal(result.mode, 'inline-unavailable');
  assert.equal(sent.length, 1);
  assert.match(sent[0].content.text, /لم أرسل ملفًا أو رابطًا للموقع أو المتصفح/);
  assert.equal('document' in sent[0].content, false);
});


test('site command embeds the complete original site page without redirecting out of the WhatsApp view', () => {
  const html = buildGamesInlineHtml('<!doctype html><html><head></head><body><main id="siteContent">original site</main></body></html>', 'site');
  assert.match(html, /SON_INLINE_SITE=true/);
  assert.match(html, /<base href="https:\/\/wabam\.go\.altare\.global\/">/);
  assert.match(html, /id="siteContent"/);
  assert.ok(!html.includes('location.replace'));
});

test('site command is relayed as the inline HTML primitive with the original site URL', async () => {
  const sent = [];
  const sock = {
    generateMessageTag: () => 'site-message-id',
    relayMessage: async (jid, payload, options) => sent.push({ jid, payload, options }),
    sendMessage: async () => { throw new Error('site document fallback should not run'); }
  };
  const result = await sendGamesHtmlApp(sock, '12345@s.whatsapp.net', null, 'site');
  assert.equal(result.mode, 'inline');
  assert.equal(sent.length, 1);
  const encoded = sent[0].payload.botForwardedMessage.message.richResponseMessage.unifiedResponse.data;
  const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  const primitive = decoded.sections[0].view_model.primitive;
  assert.equal(primitive.url, 'https://wabam.go.altare.global/?auth=1');
  assert.match(primitive.payload, /SON_INLINE_SITE=true/);
  assert.match(primitive.payload, /<title>/);
  assert.ok(!primitive.payload.includes('location.replace'));
});

test('inline site payload includes the original site URL for the WhatsApp HTML renderer', () => {
  const payload = buildChessInlinePayload('<html>site</html>', 'https://wabam.go.altare.global/?auth=1');
  assert.equal(payload.sections[0].view_model.primitive.url, 'https://wabam.go.altare.global/?auth=1');
});


test('site command does not fall back to an external HTML document when inline relay fails', async () => {
  const sent = [];
  const sock = {
    generateMessageTag: () => 'site-failed-message-id',
    relayMessage: async () => { throw new Error('unsupported rich message'); },
    sendMessage: async (jid, content, options) => sent.push({ jid, content, options })
  };
  const result = await sendGamesHtmlApp(sock, '12345@s.whatsapp.net', null, 'site');
  assert.equal(result.mode, 'inline-unavailable');
  assert.equal(sent.length, 1);
  assert.match(sent[0].content.text, /لم أرسل ملفًا أو رابطًا يفتح المتصفح/);
  assert.equal('document' in sent[0].content, false);
});


test('the .الموقع command replies with the configured SON website link', async () => {
  const { catalogCommand } = await import('../whatsapp-bot/commands/main/catalogCommands.js');
  const sent = [];
  const sock = {
    relayMessage: async () => { throw new Error('site command sends a plain link'); },
    sendMessage: async (jid, content, options) => sent.push({ jid, content, options })
  };
  const message = { key: { remoteJid: '12345@s.whatsapp.net' }, message: {} };
  const previous = process.env.SON_WEBSITE_URL;
  process.env.SON_WEBSITE_URL = 'https://son.example/';
  try {
    assert.equal(await catalogCommand(sock, message, '.الموقع'), true);
  } finally {
    if (previous === undefined) delete process.env.SON_WEBSITE_URL; else process.env.SON_WEBSITE_URL = previous;
  }
  assert.equal(sent.length, 1);
  assert.match(sent[0].content.text, /https:\/\/son\.example\//);
});

test('each WhatsApp game command opens its solo board with a challenge button', async () => {
  const cases = [
    ['.شطرنج', 'chess'],
    ['.لودو', 'ludo'],
    ['.اكس اوه', 'xo'],
    ['.احزر شخصية', 'guess'],
    ['.الجاسوس', 'spy'],
    ['.يوغي', 'yugioh']
  ];
  const sent = [];
  const sock = {
    generateMessageTag: () => 'game-command-' + sent.length,
    relayMessage: async (jid, payload, options) => sent.push({ jid, payload, options }),
    sendMessage: async () => { throw new Error('unexpected fallback while testing inline game command'); }
  };
  for (const [command, game] of cases) {
    const message = { key: { remoteJid: '12345@s.whatsapp.net' }, message: {} };
    assert.equal(await gamesCommand(sock, message, command), true, command + ' should be handled');
    const encoded = sent.at(-1).payload.botForwardedMessage.message.richResponseMessage.unifiedResponse.data;
    const payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    const html = payload.sections[0].view_model.primitive.payload;
    assert.match(html, new RegExp('window\\.SON_INLINE_GAME="' + game + '"'));
    assert.match(html, /window\.SON_INLINE_MODE=true/);
    assert.match(html, /SON_INLINE_MULTIPLAYER=false/);
    assert.match(html, /son-challenge/);
    assert.match(html, /@ تحدي لاعب/);
    assert.doesNotMatch(html, /id="roomPanel"/);
    assert.doesNotMatch(html, /<base href=/);
  }
  assert.equal(sent.length, cases.length);
});

test('a mentioned opponent switches every supported game to the live room board', async () => {
  const cases = [
    ['.شطرنج @لاعب', 'chess'], ['.لودو @لاعب', 'ludo'], ['.اكس اوه @لاعب', 'xo'],
    ['.احزر شخصية @لاعب', 'guess'], ['.الجاسوس @لاعب', 'spy'], ['.يوغي @لاعب', 'yugioh']
  ];
  const sent = [];
  const sock = {
    generateMessageTag: () => 'direct-' + sent.length,
    relayMessage: async (jid, payload, options) => sent.push({ type: 'relay', jid, payload, options }),
    sendMessage: async (jid, content, options) => sent.push({ type: 'message', jid, content, options })
  };
  for (const [command, game] of cases) {
    const message = {
      key: { remoteJid: '12345-678@g.us', participant: '11111@s.whatsapp.net' },
      message: { extendedTextMessage: { contextInfo: { mentionedJid: ['22222@s.whatsapp.net'] } } }
    };
    assert.equal(await gamesCommand(sock, message, command), true, command + ' should be handled');
    const relay = sent.findLast(item => item.type === 'relay');
    const encoded = relay.payload.botForwardedMessage.message.richResponseMessage.unifiedResponse.data;
    const payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    const html = payload.sections[0].view_model.primitive.payload;
    assert.match(html, new RegExp('window\\.SON_INLINE_GAME="' + game + '"'));
    assert.match(html, /SON_INLINE_MULTIPLAYER=true/);
    assert.match(html, /id="roomPanel"/);
    assert.match(html, /id="onlineGame"/);
    const invite = sent.findLast(item => item.type === 'message');
    assert.deepEqual(invite.content.mentions, ['22222@s.whatsapp.net']);
  }
});

test('inline chess board uses WebView-compatible click handlers for squares and controls', async () => {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const file = resolve(dirname(fileURLToPath(import.meta.url)), '../games-app/public/chess.html');
  const html = await readFile(file, 'utf8');
  assert.match(html, /addEventListener\("click"/);
  assert.match(html, /data-row/);
  assert.match(html, /getElementById\("newGame"\)\.addEventListener\("click",start\)/);
  assert.match(html, /getElementById\("undoMove"\)\.addEventListener\("click",undo\)/);
  assert.doesNotMatch(html, /replaceChildren\s*\(/);
  assert.match(html, /\.cell\.w\{background:#/);
  assert.match(html, /webkitTextStroke/);
  assert.match(html, /id="turnLabel"/);
});

test('active Yu-Gi-Oh command is routed before the retired-command guard', async () => {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const file = resolve(dirname(fileURLToPath(import.meta.url)), '../whatsapp-bot/handlers/commandHandler.js');
  const source = await readFile(file, 'utf8');
  const route = source.indexOf('if (await gamesCommand(sock, m, text)) return true;');
  const retired = source.indexOf('if (isRetiredSonLegacyCommand(sonText))');
  assert.ok(route >= 0 && retired > route, 'games route must run before retired-name check');
});


test('WhatsApp games menu is a command list and never opens the website game page', async () => {
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, options) => sent.push({ jid, content, options }),
    relayMessage: async () => { throw new Error('game menu must not relay a website page'); }
  };
  const message = { key: { remoteJid: '12345@s.whatsapp.net' }, message: {} };
  assert.equal(await gamesCommand(sock, message, '.الألعاب'), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0].content.text, /لوحة مستقلة داخل محادثة واتساب/);
  assert.doesNotMatch(sent[0].content.text, /wabam\.go\.altare\.global|play\.html/);
  for (const command of ['.شطرنج', '.لودو', '.يوغي']) {
    assert.ok(sent[0].content.text.includes(command));
  }
});

test('game menu button metadata uses WhatsApp commands instead of website URLs', () => {
  const buttons = getGameMenuButtons();
  assert.equal(buttons.length, 8);
  assert.ok(buttons.every(button => typeof button.buttonId === 'string' && button.buttonId.startsWith('.') && !('url' in button)));
});
