import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sendChessAppFileFromTelegram,
  startChessFromTelegram
} from '../whatsapp-bot/games/chess.js';

function mockSocket() {
  const sent = [];
  return {
    sent,
    async sendMessage(jid, content, options) {
      sent.push({ jid, content, options });
      return { key: { remoteJid: jid } };
    }
  };
}

test('Telegram chess file bridge exports and sends the HTML board', async () => {
  const sock = mockSocket();
  const result = await sendChessAppFileFromTelegram(sock, 'group@g.us', 'owner@s.whatsapp.net');
  assert.equal(sock.sent.length, 2);
  assert.equal(sock.sent[0].content.fileName, 'الشطرنج.html');
  assert.equal(sock.sent[0].content.document instanceof Uint8Array, true);
  assert.equal(sock.sent[0].content.mimetype, 'text/html');
  assert.deepEqual(sock.sent[1].content.mentions, ['owner@s.whatsapp.net']);
  assert.equal(result.mimetype, 'text/html');
});

test('Telegram chess start bridge requires both players and sends the board', async () => {
  const sock = mockSocket();
  await assert.rejects(
    startChessFromTelegram(sock, 'group@g.us', 'owner@s.whatsapp.net', ''),
    /لازم تحديد لاعبي الشطرنج/
  );
  assert.equal(sock.sent.length, 0);

  await startChessFromTelegram(
    sock,
    'group@g.us',
    'owner@s.whatsapp.net',
    'opponent@s.whatsapp.net'
  );
  assert.equal(sock.sent.length, 2);
  assert.deepEqual(sock.sent[1].content.mentions, [
    'owner@s.whatsapp.net',
    'opponent@s.whatsapp.net'
  ]);
  assert.match(sock.sent[1].content.text, /لا تزامن النقلات بين جهازين/);
});
