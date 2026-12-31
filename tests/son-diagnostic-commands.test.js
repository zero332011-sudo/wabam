import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-diagnostics-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
process.env.OWNER_NUMBER = '203111111111';
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_DIAGNOSTIC_COMMANDS, sonDiagnosticCommand } =
  await import('../whatsapp-bot/commands/developer/sonDiagnosticCommands.js');
getDB().ownerJids.push('203111111111@s.whatsapp.net');
saveDB(getDB());

const sent = [];
const sock = {
  user: { id: '203111111111@s.whatsapp.net' },
  ws: { readyState: 1 },
  ev: { on() {} },
  sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 'test' } }; }
};
async function run(command) {
  const handled = await sonDiagnosticCommand(sock, { key: { remoteJid: '203111111111@s.whatsapp.net' } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1).payload.text;
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all diagnostic commands deny ordinary members before exposing system details', async () => {
  const member = '203111111112@s.whatsapp.net';
  for (const command of SON_DIAGNOSTIC_COMMANDS) {
    const before = sent.length;
    const handled = await sonDiagnosticCommand(sock, { key: { remoteJid: member } }, command);
    assert.equal(handled, true, command + ' must be intercepted');
    assert.equal(sent.length, before + 1, command + ' must send one denial');
    assert.match(sent.at(-1).payload.text, /متاحة لمالك البوت والمطورين المعتمدين فقط/);
    assert.doesNotMatch(sent.at(-1).payload.text, /Node.js|الذاكرة|المعالجات|مساحة وحدة التخزين|قاعدة البيانات/);
  }
});

test('all 25 section 41 diagnostic commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-41');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_DIAGNOSTIC_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_DIAGNOSTIC_COMMANDS.includes(command), command + ' must have a diagnostic implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('system, storage, database, connection, dependency, and config diagnostics respond safely', async () => {
  assert.match(await run('.معلومات النظام'), /Node.js/);
  assert.match(await run('.إصدار البوت'), /إصدار SON BOT/);
  assert.match(await run('.وقت التشغيل'), /مدة تشغيل العملية/);
  assert.match(await run('.استهلاك الذاكرة'), /RSS/);
  assert.match(await run('.استهلاك المعالج'), /متوسط الحمل/);
  assert.match(await run('.مساحة التخزين'), /مساحة وحدة التخزين/);
  assert.match(await run('.حالة قاعدة البيانات'), /الحالة:/);
  assert.match(await run('.فحص قاعدة البيانات'), /فحص قاعدة البيانات/);
  assert.match(await run('.فحص سلامة البيانات'), /فحص سلامة البيانات/);
  assert.match(await run('.حالة الاتصال'), /اتصال واتساب/);
  assert.match(await run('.فحص الاتصال'), /فحص بنية الاتصال/);
  assert.match(await run('.حالة المهام المجدولة'), /المهام المجدولة/);
  assert.match(await run('.قائمة المهام المجدولة'), /المهام المجدولة/);
  assert.match(await run('.سجل النظام'), /لا يوجد ملف سجل دائم/);
  assert.match(await run('.تصدير سجل النظام'), /لا يوجد ملف سجل دائم/);
  assert.match(await run('.مستوى السجل'), /مستوى السجل الحالي/);
  assert.match(await run('.تغيير مستوى السجل warn'), /حفظ مستوى السجل/);
  assert.equal(getDB().systemLogLevel, 'warn');
  assert.match(await run('.فحص التبعيات'), /فحص التبعيات/);
  assert.match(await run('.حالة التبعيات'), /حالة التبعيات/);
  assert.match(await run('.فحص الإعدادات'), /فحص الإعدادات/);
  assert.match(await run('.التحقق من الإعدادات'), /التحقق|إعدادات/);
  assert.match(await run('.تقرير التشخيص'), /تقرير التشخيص/);
  assert.match(await run('.معرف الجلسة'), /معرّف الجلسة/);
  assert.match(await run('.حالة الجلسة'), /حالة جلسة واتساب/);
  assert.match(await run('.إعادة تحميل الإعدادات'), /إعادة قراءة قاعدة البيانات/);
});
