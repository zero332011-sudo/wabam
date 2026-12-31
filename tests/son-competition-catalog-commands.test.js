import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-competition-catalog-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { competitionCommand } = await import('../whatsapp-bot/commands/competitions/competition.js');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');

const group = '120363000000000000@g.us';
const first = '201555555561@s.whatsapp.net';
const second = '201555555562@s.whatsapp.net';
const sent = [];
const sock = {
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; },
  groupMetadata: async () => ({ participants: [{ id: first, admin: 'admin' }, { id: second, admin: null }] })
};
const makeMessage = sender => ({ key: { remoteJid: group, participant: sender } });
const run = (command, sender = first) => competitionCommand(sock, makeMessage(sender), command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all ten remaining catalog competition commands are routed', async () => {
  const commands = ['.فعالية', '.فعالية أسرع إجابة', '.فعالية تفكيك', '.اشتراك', '.انسحاب',
    '.ترتيب اللاعبين', '.سجل ألعابي', '.جولة جديدة', '.تخطي السؤال', '.تشكيل فريق'];
  for (const command of commands) {
    const result = await run(command);
    assert.equal(result, true, command + ' must be handled');
    assert.ok(sent.at(-1)?.payload?.text, command + ' must reply');
  }
});

test('competition aliases, player registration, team formation and round controls work', async () => {
  assert.equal(await run('.اشتراك'), true);
  assert.equal(await run('.اشتراك', second), true);
  assert.equal(await run('.تشكيل فريق'), true);
  assert.match(sent.at(-1).payload.text, /الفريق الأول/);

  assert.equal(await run('.فعالية أسرع إجابة'), true);
  assert.match(sent.at(-1).payload.text, /أسرع إجابة/);
  assert.equal(await run('.تخطي السؤال'), true);
  assert.match(sent.at(-1).payload.text, /تم تخطي السؤال/);

  assert.equal(await run('.فعالية تفكيك'), true);
  assert.match(sent.at(-1).payload.text, /تفكيك الكلمات/);
  assert.equal(await run('.جولة جديدة'), true);
  assert.match(sent.at(-1).payload.text, /جولة جديدة/);
  assert.equal(await run('.تخطي السؤال'), true);

  assert.equal(await run('.انسحاب', second), true);
  assert.equal(await run('.ترتيب اللاعبين'), true);
  assert.equal(await run('.سجل ألعابي'), true);
  assert.equal(await run('.فعالية'), true);
  assert.match(sent.at(-1).payload.text, /مسابقات SON BOT/);
});

test('catalog competition commands reject private execution with a clear group-only response', async () => {
  const result = await competitionCommand(sock, { key: { remoteJid: first } }, '.فعالية أسرع إجابة');
  assert.equal(result, true);
  assert.match(sent.at(-1).payload.text, /داخل المجموعات فقط/);
});
