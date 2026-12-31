import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-translation-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
process.env.GEMINI_API_KEY = 'TEST_TRANSLATION_KEY';
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_TRANSLATION_COMMANDS, sonTranslationCommand } =
  await import('../whatsapp-bot/commands/knowledge/sonTranslationCommands.js');

let fetchCount = 0;
globalThis.fetch = async (_url, options) => {
  fetchCount++;
  const body = JSON.parse(options.body);
  assert.equal(body.store, false);
  return {
    ok: true,
    status: 200,
    json: async () => ({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'ترجمة تجريبية' }] }] })
  };
};
const owner = '204111111111@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 'wa-' + sent.length } }; } };
async function run(command) {
  const handled = await sonTranslationCommand(sock, { key: { remoteJid: owner } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1);
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 42 translation commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-42');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_TRANSLATION_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_TRANSLATION_COMMANDS.includes(command), command + ' must have a translation implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('translation, language detection, review, glossary, and export workflows work', async () => {
  for (const command of [
    '.ترجمة تلقائية Hello world',
    '.ترجمة إلى العربية Hello',
    '.ترجمة إلى الإنجليزية مرحبا',
    '.ترجمة إلى الفرنسية Hello',
    '.ترجمة إلى الإسبانية Hello',
    '.ترجمة إلى الألمانية Hello',
    '.ترجمة إلى التركية Hello',
    '.ترجمة إلى اليابانية Hello',
    '.ترجمة إلى الكورية Hello',
    '.ترجمة إلى الصينية Hello',
    '.كشف لغة النص Bonjour',
    '.مقارنة ترجمتين Hello|مرحبا|أهلا',
    '.تحسين الترجمة نص مترجم',
    '.تبسيط الترجمة نص معقد',
    '.ترجمة رسمية نص',
    '.ترجمة عامية نص'
  ]) {
    assert.match((await run(command)).payload.text, /ترجمة تجريبية/);
  }
  assert.equal(fetchCount, 16);

  await run('.استيراد قاموس server=خادم;database=قاعدة بيانات');
  assert.match((await run('.قاموس ثنائي اللغة')).payload.text, /server ⇢ خادم/);
  assert.match((await run('.مصطلحات الترجمة')).payload.text, /database ⇢ قاعدة بيانات/);
  assert.match((await run('.توحيد المصطلحات server database')).payload.text, /خادم قاعدة بيانات/);

  const saved = await run('.حفظ ترجمة Hello|Arabic|مرحبا');
  const id = saved.payload.text.match(/TR-[A-Z0-9-]+/)?.[0];
  assert.ok(id);
  assert.match((await run('.ترجماتي المحفوظة')).payload.text, new RegExp(id));
  assert.match((await run('.مراجعة ترجمة ' + id + '|تحقق من التهجئة')).payload.text, /ملاحظة مراجعة/);
  assert.match((await run('.تقييم ترجمة ' + id + '|5|ممتاز')).payload.text, /5\/5/);
  const exported = await run('.تصدير الترجمة ' + id);
  assert.equal(exported.payload.fileName, 'translation-' + id + '.txt');
});
