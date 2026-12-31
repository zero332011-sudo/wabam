import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-entertainment-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, getUser } = await import('../whatsapp-bot/database/db.js');
const { SON_ENTERTAINMENT_COMMANDS, sonEntertainmentCommand } =
  await import('../whatsapp-bot/commands/community/sonEntertainmentCommands.js');

const group = '120363000000000002@g.us';
const sender = '201555555557@s.whatsapp.net';
const target = '201555555558@s.whatsapp.net';
const sent = [];
const sock = {
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; },
  groupMetadata: async () => ({ participants: [{ id: sender, admin: 'admin' }] })
};
const message = {
  key: { remoteJid: group, participant: sender },
  message: { extendedTextMessage: { contextInfo: { mentionedJid: [target] } } }
};
const run = command => sonEntertainmentCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 11 safe entertainment and event award commands are routed', async () => {
  assert.equal(SON_ENTERTAINMENT_COMMANDS.length, 11);
  for (const command of SON_ENTERTAINMENT_COMMANDS) {
    assert.equal(await run(command), true, command + ' must be handled');
    assert.ok(sent.at(-1)?.payload?.text, command + ' must respond');
  }
});

test('event awards update the wallet and financial transaction history', async () => {
  assert.equal(await run('.تسليم جائزة @201555555558|250|مشاركة مميزة'), true);
  assert.match(sent.at(-1).payload.text, /تم تسليم جائزة/);
  assert.equal(getUser(target).wallet, 250);
  assert.equal(getUser(target).transactions.at(-1).kind, 'جائزة فعالية');
  assert.equal(getDB().sonEventAwards.length, 1);

  assert.equal(await run('.قائمة الفائزين'), true);
  assert.match(sent.at(-1).payload.text, /مشاركة مميزة/);
  assert.equal(await run('.أفضل مشارك'), true);
  assert.match(sent.at(-1).payload.text, /أفضل مشارك/);
  assert.equal(await run('.ترتيب الفعاليات'), true);
  assert.match(sent.at(-1).payload.text, /ترتيب المشاركين/);
  assert.equal(await run('.إحصائيات الترفيه'), true);
  assert.match(sent.at(-1).payload.text, /إجمالي المكافآت: 250/);
});
