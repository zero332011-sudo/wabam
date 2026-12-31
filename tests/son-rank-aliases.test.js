import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-rank-aliases-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getUser } = await import('../whatsapp-bot/database/db.js');
const { rankCommand } = await import('../whatsapp-bot/commands/ranks/ranks.js');

const group = '120363000000000003@g.us';
const sender = '201555555559@s.whatsapp.net';
const target = '201555555560@s.whatsapp.net';
const sent = [];
const sock = {
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; },
  groupMetadata: async () => ({ participants: [{ id: sender, admin: 'admin' }, { id: target, admin: null }] })
};
const message = { key: { remoteJid: group, participant: sender }, message: { extendedTextMessage: { contextInfo: { mentionedJid: [target] } } } };
const run = command => rankCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('rank catalog aliases display, promote and demote correctly', async () => {
  assert.equal(await run('.رتبة'), true);
  assert.match(sent.at(-1).payload.text, /بطاقة الرتبة/);

  assert.equal(await run('.ترقية 5'), true);
  assert.equal(getUser(target).rank, 5);
  assert.match(sent.at(-1).payload.text, /تم تحديث رتبة/);

  assert.equal(await run('.تنزيل'), true);
  assert.equal(getUser(target).rank, 1);
  assert.match(sent.at(-1).payload.text, /إعادته للرتبة الأساسية/);
});
