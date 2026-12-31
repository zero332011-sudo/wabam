import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-group-settings-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { sonGroupManagementCommand } = await import('../whatsapp-bot/commands/group/sonGroupManagementCommands.js');

const group = '120363000000000001@g.us';
const sender = '201555555555@s.whatsapp.net';
const bot = '201555555556@s.whatsapp.net';
const sent = [];
const settingUpdates = [];
let announce = false;
const sock = {
  user: { id: bot },
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; },
  groupMetadata: async () => ({
    subject: 'مجموعة الاختبار', announce,
    participants: [{ id: sender, admin: 'admin' }, { id: bot, admin: 'admin' }]
  }),
  groupSettingUpdate: async (jid, setting) => { settingUpdates.push({ jid, setting }); announce = setting === 'announcement'; }
};
const message = {
  key: { remoteJid: group, participant: sender },
  message: { extendedTextMessage: { contextInfo: { stanzaId: 'quoted-message', participant: sender, remoteJid: group } } }
};
const run = command => sonGroupManagementCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all nine group settings commands are routed', async () => {
  for (const command of ['.وداع تشغيل','.وداع إيقاف','.تعيين صورة المجموعة','.تغيير صورة المجموعة',
    '.تثبيت رسالة','.إلغاء تثبيت رسالة','.قفل المجموعة','.فتح المجموعة','.وضع المجموعة']) {
    assert.equal(await run(command), true, command + ' must be handled');
    assert.ok(sent.at(-1)?.payload?.text || sent.at(-1)?.payload?.pin, command + ' must respond');
  }
});

test('farewell mode persists and group lock/unlock call WhatsApp group settings', async () => {
  assert.equal(await run('.وداع تشغيل'), true);
  assert.equal(getDB().groups[group].leaveEnabled, true);
  assert.equal(await run('.وداع إيقاف'), true);
  assert.equal(getDB().groups[group].leaveEnabled, false);

  assert.equal(await run('.قفل المجموعة'), true);
  assert.equal(settingUpdates.at(-1).setting, 'announcement');
  assert.equal(await run('.فتح المجموعة'), true);
  assert.equal(settingUpdates.at(-1).setting, 'not_announcement');
  assert.equal(await run('.وضع المجموعة'), true);
  assert.match(sent.at(-1).payload.text, /جميع الأعضاء/);
});

test('pin and unpin operate on the replied-to message', async () => {
  assert.equal(await run('.تثبيت رسالة'), true);
  assert.equal(sent.findLast(item => item.payload.pin)?.payload.pin.type, 1);
  assert.equal(await run('.إلغاء تثبيت رسالة'), true);
  assert.equal(sent.findLast(item => item.payload.pin)?.payload.pin.type, 0);
});
