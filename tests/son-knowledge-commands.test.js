import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-knowledge-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getUser } = await import('../whatsapp-bot/database/db.js');
const { SON_KNOWLEDGE_COMMANDS, sonKnowledgeCommand } =
  await import('../whatsapp-bot/commands/knowledge/sonKnowledgeCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 33 knowledge commands are registered in the canonical catalogue', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-33');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_KNOWLEDGE_COMMANDS.length, 25);
  for (const command of SON_KNOWLEDGE_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must belong to section 33');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('knowledge commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonKnowledgeCommand \} from '\.\.\/commands\/knowledge\/sonKnowledgeCommands\.js'/);
  assert.match(handler, /sonKnowledgeCommand\(sock, m, text\)/);
});

test('knowledge quiz persists a question, grades the answer, and records the result', async () => {
  const user = '201111111111@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
  const message = { key: { remoteJid: user } };

  await sonKnowledgeCommand(sock, message, '.اختبار معلومات');
  const pending = getUser(user).sonKnowledgeQuiz;
  assert.ok(pending?.question);
  assert.match(sent.at(-1), /اختبار معلومات/);

  await sonKnowledgeCommand(sock, message, '.اختبار معلومات ' + pending.answer);
  assert.equal(getUser(user).sonKnowledgeQuiz, null);
  assert.match(sent.at(-1), /إجابة صحيحة/);
  assert.equal(getUser(user).sonKnowledgeQuizHistory.at(-1).correct, true);

  await sonKnowledgeCommand(sock, message, '.اختبار معلومات');
  const second = getUser(user).sonKnowledgeQuiz;
  await sonKnowledgeCommand(sock, message, '.اختبار معلومات إجابة غير صحيحة');
  assert.equal(getUser(user).sonKnowledgeQuiz, null);
  assert.equal(getUser(user).sonKnowledgeQuizHistory.at(-1).correct, false);
});

test('random facts are served locally and AI knowledge prompts return a response', async () => {
  const originalFetch = global.fetch;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'تعريف علمي تجريبي.' }] }] })
  });
  try {
    const sent = [];
    const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
    const message = { key: { remoteJid: '201222222222@s.whatsapp.net' } };
    await sonKnowledgeCommand(sock, message, '.معلومة عشوائية');
    assert.match(sent.at(-1), /معلومة عشوائية/);
    await sonKnowledgeCommand(sock, message, '.تعريف مصطلح الطاقة');
    assert.ok(sent.some(value => value.includes('تعريف علمي تجريبي')));
    await sonKnowledgeCommand(sock, message, '.مصادر موثوقة الطاقة الشمسية');
    assert.ok(sent.some(value => value.includes('تعريف علمي تجريبي')));
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});
