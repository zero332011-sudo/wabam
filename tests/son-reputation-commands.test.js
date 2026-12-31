import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-reputation-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { SON_REPUTATION_COMMANDS, sonReputationCommand } =
  await import('../whatsapp-bot/commands/community/sonReputationCommands.js');

const group = '120363000000000000@g.us';
const sender = '201555555553@s.whatsapp.net';
const target = '201555555554@s.whatsapp.net';
const sent = [];
const sock = {
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; },
  groupMetadata: async () => ({ participants: [{ id: sender, admin: 'admin' }, { id: target, admin: null }] })
};
const message = {
  key: { remoteJid: group, participant: sender },
  message: { extendedTextMessage: { contextInfo: { mentionedJid: [target] } } }
};
const run = command => sonReputationCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 24 reputation commands are routed and return a response', async () => {
  assert.equal(SON_REPUTATION_COMMANDS.length, 25);
  for (const command of SON_REPUTATION_COMMANDS) {
    assert.equal(await run(command), true, command + ' must be handled');
    assert.ok(sent.at(-1)?.payload?.text, command + ' must respond');
  }
});

test('rating creation, moderation, reply, report, member summary and group statistics work', async () => {
  assert.equal(await run('.إضافة تقييم @201555555554|5|تعاون ممتاز'), true);
  const id = sent.at(-1).payload.text.match(/RAT-[A-Z0-9-]+/)?.[0];
  assert.ok(id);

  assert.equal(await run('.تقييمات معلقة'), true);
  assert.match(sent.at(-1).payload.text, new RegExp(id));

  assert.equal(await run('.مراجعة تقييم ' + id), true);
  assert.match(sent.at(-1).payload.text, /تعاون ممتاز/);

  assert.equal(await run('.اعتماد تقييم ' + id), true);
  assert.match(sent.at(-1).payload.text, /اعتماد/);

  assert.equal(await run('.تقييم عضو @201555555554'), true);
  assert.match(sent.at(-1).payload.text, /5\.00\/5/);

  assert.equal(await run('.تقييمات العضو @201555555554'), true);
  assert.match(sent.at(-1).payload.text, new RegExp(id));

  assert.equal(await run('.تقييم المجموعة'), true);
  assert.match(sent.at(-1).payload.text, /5\.00\/5/);

  assert.equal(await run('.تقييمات المجموعة'), true);
  assert.match(sent.at(-1).payload.text, new RegExp(id));

  assert.equal(await run('.الإبلاغ عن تقييم ' + id + '|ملاحظة للمراجعة'), true);
  assert.match(sent.at(-1).payload.text, /تسجيل البلاغ/);

  const targetMessage = {
    key: { remoteJid: group, participant: target },
    message: { extendedTextMessage: { contextInfo: {} } }
  };
  assert.equal(await sonReputationCommand(sock, targetMessage, '.الرد على تقييم ' + id + '|شكرًا على التقييم'), true);
  assert.match(sent.at(-1).payload.text, /حفظ ردك/);

  assert.equal(await run('.مكافأة السمعة @201555555554|مساعدة الفريق'), true);
  assert.match(sent.at(-1).payload.text, /تم منح مكافأة سمعة/);
  assert.equal(await sonReputationCommand(sock, targetMessage, '.سمعتي'), true);
  assert.match(sent.at(-1).payload.text, /مكافآت السمعة: 1/);
  assert.match(sent.at(-1).payload.text, /مساعدة الفريق/);
});
