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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-text-catalog-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { SON_TEXT_CATALOG_COMMANDS, sonTextCatalogCommand } =
  await import('../whatsapp-bot/commands/main/sonTextCatalogCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('all section 29 text catalog commands are registered and visible', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-29');
  assert.ok(section);
  assert.equal(SON_COMMAND_COUNT, 2027);
  assert.equal(SON_TEXT_CATALOG_COMMANDS.length, 15);
  for (const command of SON_TEXT_CATALOG_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must be in section 29');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
});

test('text catalog utilities are routed before the legacy extraTools handler without editing it', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonTextCatalogCommand \} from '\.\.\/commands\/main\/sonTextCatalogCommands\.js'/);
  assert.ok(handler.indexOf('sonTextCatalogCommand(sock, m, text)') < handler.indexOf('extraTools(sock, m, text, sender)'));
  const mediaTools = read('whatsapp-bot/commands/main/extraTools.js');
  assert.ok(mediaTools.includes('export async function extraTools'));
});

test('text counting, merging, formatting, extraction, and masking produce distinct results', async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
  const message = { key: { remoteJid: '201111111111@s.whatsapp.net' } };
  const run = async text => { await sonTextCatalogCommand(sock, message, text); return sent.at(-1); };

  assert.match(await run('.عد الكلمات مرحبا بالعالم'), /2/);
  assert.match(await run('.عد الحروف a b'), /3/);
  assert.match(await run('.عد الأسطر سطر أول\n\nسطر ثان'), /2/);
  assert.equal(await run('.تحويل إلى أحرف كبيرة hello World'), 'HELLO WORLD');
  assert.equal(await run('.تحويل إلى أحرف صغيرة HELLO World'), 'hello world');
  assert.equal(await run('.دمج النصوص فاصلة | واحد | اثنان'), 'واحد، اثنان');
  assert.match(await run('.استخراج البريد user@gmail.com test@gmail.com a@example.org'), /gmail\.com — 2/);
  const masked = await run('.إخفاء بيانات النص user@gmail.com +201012345678');
  assert.equal(masked.includes('user@gmail.com'), false);
  assert.equal(masked.includes('+201012345678'), false);
  assert.match(await run('.تنسيق جدول الاسم | العمر\nعلي | 15'), /\| الاسم \| العمر \|/);
  assert.match(await run('.تحويل تاريخ نصي 15/01/2027'), /2027-01-15/);
  assert.equal(await run('.تحويل أرقام عربية 123'), '١٢٣');
  assert.equal(await run('.تحويل أرقام إنجليزية ١٢٣'), '123');
  assert.match(await run('.كشف اللغة السلام hello'), /العربية/);
});

test('AI-assisted tashkeel and dictionary commands return the AI response', async () => {
  const originalFetch = global.fetch;
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-key';
  global.fetch = async () => ({
    ok: true,
    json: async () => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'نَصٌّ مُشَكَّلٌ' }] }] })
  });
  try {
    const sent = [];
    const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
    const message = { key: { remoteJid: '201222222222@s.whatsapp.net' } };
    await sonTextCatalogCommand(sock, message, '.إضافة التشكيل نص عربي');
    assert.ok(sent.some(value => value.includes('نَصٌّ مُشَكَّلٌ')));
    sent.length = 0;
    await sonTextCatalogCommand(sock, message, '.قاموس كلمة معرفة');
    assert.ok(sent.some(value => value.includes('نَصٌّ مُشَكَّلٌ')));
  } finally {
    global.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  }
});
