import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-communication-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_COMMUNICATION_COMMANDS, sonCommunicationCommand } =
  await import('../whatsapp-bot/commands/users/sonCommunicationCommands.js');

const owner = '202444444441@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => {
  sent.push({ jid, payload });
  return { key: { id: 'WA-' + sent.length } };
} };
async function run(command) {
  const handled = await sonCommunicationCommand(sock, { key: { remoteJid: owner } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1).payload.text;
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 40 communication commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-40');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_COMMUNICATION_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_COMMUNICATION_COMMANDS.includes(command), command + ' must have a communication implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('contacts, groups, saved messages, templates, and self-test messaging work', async () => {
  const contact = await run('.إضافة جهة اتصال فريق العمل|201234567890|جهة اتصال تجريبية');
  const contactId = contact.match(/CON-[A-Z0-9-]+/)?.[0];
  assert.ok(contactId);
  assert.match(await run('.جهات الاتصال'), /فريق العمل/);
  assert.match(await run('.بحث جهة اتصال 201234'), /فريق العمل/);
  await run('.تعديل جهة اتصال ' + contactId + '|فريق الدعم|201234567891|محدّث');
  assert.match(await run('.بحث جهة اتصال فريق الدعم'), /فريق الدعم/);

  const group = await run('.مجموعة اتصال جديدة فريق العمل');
  const groupId = group.match(/CG-[A-Z0-9-]+/)?.[0];
  assert.ok(groupId);
  await run('.إضافة جهة لمجموعة ' + groupId + '|' + contactId);
  assert.match(await run('.مجموعات الاتصال'), /فريق العمل — 1 جهة/);
  await run('.إزالة جهة من مجموعة ' + groupId + '|' + contactId);
  assert.match(await run('.مجموعات الاتصال'), /فريق العمل — 0 جهة/);

  const saved = await run('.حفظ رسالة ترحيب|مرحبًا بك في SON BOT');
  const savedId = saved.match(/MSG-[A-Z0-9-]+/)?.[0];
  assert.ok(savedId);
  assert.match(await run('.رسالة محفوظة'), /ترحيب/);
  assert.match(await run('.رسالة محفوظة ' + savedId), /مرحبًا بك/);
  await run('.تعديل رسالة محفوظة ' + savedId + '|ترحيب جديد|أهلًا بك');
  assert.match(await run('.رسالة محفوظة ' + savedId), /أهلًا بك/);

  const template = await run('.قالب رسالة جديد متابعة|نذكرك بموعدك');
  const templateId = template.match(/TPL-[A-Z0-9-]+/)?.[0];
  assert.ok(templateId);
  assert.match(await run('.قوالب الرسائل'), /متابعة/);
  await run('.تعديل قالب رسالة ' + templateId + '|متابعة محدثة|تم تحديث الموعد');
  assert.match(await run('.معاينة رسالة ' + templateId), /تم تحديث الموعد/);

  await run('.إرسال تجريبي ' + templateId);
  assert.ok(sent.some(item => item.jid === owner && item.payload.text === 'تم تحديث الموعد'));
  const log = getLatestLogId();
  assert.ok(log);
  assert.match(await run('.سجل الرسائل المرسلة'), new RegExp(log));
  assert.match(await run('.حالة الرسالة ' + log), /لا يتوفر/);
  await run('.إعادة إرسال رسالة ' + log);
  assert.ok(sent.some(item => item.jid === owner && item.payload.text === 'تم تحديث الموعد'));
  assert.match(await run('.رسائل محفوظة حديثة'), /ترحيب جديد/);
  assert.match(await run('.بحث في سجل الرسائل تم تحديث'), /قالب/);

  await run('.حذف قالب رسالة ' + templateId);
  await run('.حذف رسالة محفوظة ' + savedId);
  await run('.أرشفة جهة اتصال ' + contactId);
  assert.match(await run('.جهات الاتصال'), /مؤرشفة/);
  await run('.حذف جهة اتصال ' + contactId);
  assert.doesNotMatch(await run('.جهات الاتصال'), /فريق الدعم/);
});

function getLatestLogId() {
  const match = sent.map(item => item.payload.text || '').join('\n').match(/OUT-[A-Z0-9-]+/g);
  return match?.at(-1) || null;
}
