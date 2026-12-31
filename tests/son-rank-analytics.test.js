import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-rank-analytics-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, getUser, saveDB } = await import('../whatsapp-bot/database/db.js');
const { rankCommand } = await import('../whatsapp-bot/commands/ranks/ranks.js');

const sender = '201555555571@s.whatsapp.net';
const memberTwo = '201555555572@s.whatsapp.net';
const memberThree = '201555555573@s.whatsapp.net';
const group = '120363000000001@g.us';
const sent = [];
const participants = [{ id: sender }, { id: memberTwo }, { id: memberThree }];
const sock = {
  groupMetadata: async () => ({ participants }),
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; }
};
const message = { key: { remoteJid: group, participant: sender } };
const run = command => rankCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('rank progress reports remaining automatic rank messages', async () => {
  const user = getUser(sender);
  user.rank = 2;
  user.xpMessageCount = 150;
  saveDB(getDB());
  assert.equal(await run('.تقدم الرتبة'), true);
  assert.match(sent.at(-1).payload.text, /الرسائل المطلوبة للترقية: 50/);
  assert.match(sent.at(-1).payload.text, /الرتبة التالية/);
});

test('group rank average and highest-rank commands use current member ranks', async () => {
  getUser(sender).rank = 2;
  getUser(memberTwo).rank = 4;
  getUser(memberThree).rank = 6;
  saveDB(getDB());

  assert.equal(await run('.متوسط الرتب'), true);
  assert.match(sent.at(-1).payload.text, /متوسط رقم الرتبة: 4\.00/);

  assert.equal(await run('.أعلى رتبة'), true);
  assert.match(sent.at(-1).payload.text, /أعلى رتب المجموعة/);
  assert.match(sent.at(-1).payload.text, /201555555573/);
  assert.ok(sent.at(-1).payload.mentions.includes(memberThree));
});
