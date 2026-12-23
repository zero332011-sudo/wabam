import test from 'node:test';
import assert from 'node:assert/strict';
import { commandReactionEmoji, markCommandFailure, runWithCommandReactions } from '../src/command-reactions.js';

const cases = [
  ['.بحث قطة', '🔎'],
  ['.بحث صور مناظر طبيعية', '🔎'],
  ['.بحث فيديو مباراة', '🔎'],
  ['.بحث انمي دراغون بول', '🔎'],
  ['.فيديو طبيعة', '🎬'],
  ['.انمي دراغون بول', '🎞️'],
  ['.وسائط صورة قطط', '🔎'],
  ['.صلاه', '⏱️'],
  ['.قرآن', '📖'],
  ['.تنصيب رقم', '📱'],
  ['.صورة قطة', '🖼️'],
  ['.صوت مطر', '🎵'],
  ['.تحميل رابط', '📥'],
  ['.معلومات الرابط https://example.com', '🔗'],
  ['.شطرنج', '🎮'],
  ['.حاله', '📊']
];

for (const [command, emoji] of cases) {
  test('selects the right reaction for ' + command, () => {
    assert.equal(commandReactionEmoji(command), emoji);
  });
}

test('reacts with a start emoji then success when a command is handled', async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => sent.push(payload.react.text) };
  const message = { key: { id: 'm1', remoteJid: '123@s.whatsapp.net' } };
  const result = await runWithCommandReactions(sock, message, '.بحث cats', async () => true);
  assert.equal(result, true);
  assert.deepEqual(sent, ['🔎', '✅']);
});

test('reacts with a start emoji then failure when a command is not handled', async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => sent.push(payload.react.text) };
  const message = { key: { id: 'm2', remoteJid: '123@s.whatsapp.net' } };
  const result = await runWithCommandReactions(sock, message, '.بحث cats', async () => false);
  assert.equal(result, false);
  assert.deepEqual(sent, ['🔎', '❌']);
});

test('reacts with failure when a command handler throws', async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => sent.push(payload.react.text) };
  const message = { key: { id: 'm3', remoteJid: '123@s.whatsapp.net' } };
  await assert.rejects(
    runWithCommandReactions(sock, message, '.بحث cats', async () => { throw new Error('search failed'); }),
    /search failed/
  );
  assert.deepEqual(sent, ['🔎', '❌']);
});

test('does not react to ordinary messages or unrelated commands', async () => {
  assert.equal(commandReactionEmoji('hello'), '');
  assert.equal(commandReactionEmoji('.اوامر'), '');
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => sent.push(payload.react.text) };
  const message = { key: { id: 'm4', remoteJid: '123@s.whatsapp.net' } };
  await runWithCommandReactions(sock, message, '.اوامر', async () => true);
  assert.deepEqual(sent, []);
});

test('reacts with failure when a handled command reports an operational failure', async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => sent.push(payload.react.text) };
  const message = { key: { id: 'm5', remoteJid: '123@s.whatsapp.net' } };
  const result = await runWithCommandReactions(sock, message, '.بحث cats', async () => {
    markCommandFailure(message);
    return true;
  });
  assert.equal(result, true);
  assert.deepEqual(sent, ['🔎', '❌']);
  assert.equal(Object.getOwnPropertySymbols(message).length, 0);
});
