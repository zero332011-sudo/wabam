import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-events-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_EVENT_COMMANDS, sonEventCommand } = await import('../whatsapp-bot/commands/community/sonEventCommands.js');

const organizer = '201999999991@s.whatsapp.net';
const member = '201999999992@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
async function run(sender, command) {
  const handled = await sonEventCommand(sock, { key: { remoteJid: sender } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1);
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 37 event commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-37');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_EVENT_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_EVENT_COMMANDS.includes(command), command + ' must have an event implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('non-organizers cannot edit, delete, start, end, or administer another organizer event', async () => {
  const created = await run(organizer, '.فعالية جديدة اختبار صلاحيات المنظم|2030-05-01 18:00|');
  const eventId = created.payload.text.match(/EVT-[A-Z0-9-]+/)?.[0];
  assert.ok(eventId);
  const event = getDB().sonEvents.find(item => item.id === eventId);
  const commands = [
    '.تعديل فعالية ' + eventId + '|تغيير غير مصرح|2030-05-02 18:00|',
    '.حذف فعالية ' + eventId,
    '.قائمة المسجلين ' + eventId,
    '.تذكير فعالية ' + eventId,
    '.بدء فعالية ' + eventId,
    '.إنهاء فعالية ' + eventId,
    '.تعيين منظم ' + eventId + '|201999999992',
    '.تقرير فعالية ' + eventId,
    '.جوائز المشاركين ' + eventId + '|جائزة'
  ];
  for (const command of commands) {
    assert.match((await run(member, command)).payload.text, /متاح لمنظم الفعالية فقط/);
  }
  assert.equal(event.title, 'اختبار صلاحيات المنظم');
  assert.equal(event.status, 'scheduled');
  assert.equal(event.organizer, organizer);
  assert.ok(getDB().sonEvents.some(item => item.id === eventId));
  await run(organizer, '.حذف فعالية ' + eventId);
});

test('community events support scheduling, registration, organizer tools, feedback, and archive', async () => {
  const created = await run(organizer, '.فعالية جديدة يوم المجتمع|2030-01-15 18:00|لقاء مجتمعي');
  const eventId = created.payload.text.match(/EVT-[A-Z0-9-]+/)?.[0];
  assert.ok(eventId);
  assert.match((await run(member, '.تفاصيل فعالية ' + eventId)).payload.text, /يوم المجتمع/);
  assert.match((await run(organizer, '.منظم الفعالية ' + eventId)).payload.text, /201999999991/);

  await run(member, '.التسجيل في فعالية ' + eventId);
  assert.ok(getDB().sonEvents[0].participants.includes(member));
  assert.match((await run(organizer, '.قائمة المسجلين ' + eventId)).payload.text, /201999999992/);

  await run(organizer, '.تعديل فعالية ' + eventId + '|يوم SON|2030-01-16 18:00|موعد معدل');
  assert.equal(getDB().sonEvents[0].title, 'يوم SON');
  assert.match((await run(organizer, '.تقويم المجموعة')).payload.text, /يوم SON/);
  assert.match((await run(organizer, '.جدول الفعاليات')).payload.text, /يوم SON/);
  assert.match((await run(organizer, '.فعاليات قادمة')).payload.text, /يوم SON/);

  await run(organizer, '.تعيين منظم ' + eventId + '|201999999992');
  assert.equal(getDB().sonEvents[0].organizer, member);
  await run(member, '.تذكير فعالية ' + eventId);
  assert.ok(sent.some(item => item.jid === member && /تذكير بفعالية/.test(item.payload.text)));
  await run(member, '.بدء فعالية ' + eventId);
  assert.equal(getDB().sonEvents[0].status, 'live');
  await run(member, '.إنهاء فعالية ' + eventId);
  assert.equal(getDB().sonEvents[0].status, 'ended');

  assert.match((await run(member, '.تقييم فعالية ' + eventId + '|5|ممتاز')).payload.text, /حفظ تقييمك/);
  assert.match((await run(member, '.شهادة مشاركة ' + eventId)).payload.text, /شهادة مشاركة/);
  assert.match((await run(member, '.تقرير فعالية ' + eventId)).payload.text, /متوسط التقييم: 5.0/);
  await run(member, '.جوائز المشاركين ' + eventId + '|شارة المجتمع');
  assert.ok(sent.some(item => item.jid === member && /جائزة مشاركة/.test(item.payload.text)));

  const copied = await run(member, '.نسخ فعالية ' + eventId + '|2031-01-15 18:00');
  const copiedId = copied.payload.text.match(/EVT-[A-Z0-9-]+/)?.[0];
  assert.ok(copiedId);
  assert.match((await run(member, '.أرشيف الفعاليات')).payload.text, /يوم SON/);
  assert.match((await run(member, '.فعاليات سابقة')).payload.text, /يوم SON/);
  await run(member, '.إلغاء التسجيل فعالية ' + eventId);
  assert.equal(getDB().sonEvents[0].participants.includes(member), false);
  await run(member, '.حذف فعالية ' + copiedId);
  assert.equal(getDB().sonEvents.some(item => item.id === copiedId), false);
});

test('event proposals can be suggested, voted on, and invitations can be sent', async () => {
  const proposal = await run(member, '.اقتراح فعالية ورشة تعلم|2030-02-01 17:00|ورشة تعليمية');
  const eventId = proposal.payload.text.match(/EVT-[A-Z0-9-]+/)?.[0];
  assert.ok(eventId);
  await run(organizer, '.تصويت فعالية ' + eventId + '|نعم');
  assert.ok(getDB().sonEvents.find(item => item.id === eventId).votes.yes.includes(organizer));

  const created = await run(organizer, '.فعالية جديدة لقاء خاص|2030-03-01 18:00|');
  const inviteId = created.payload.text.match(/EVT-[A-Z0-9-]+/)?.[0];
  assert.ok(inviteId);
  await run(organizer, '.دعوة لفعالية ' + inviteId + '|201999999992');
  assert.ok(getDB().sonEvents.find(item => item.id === inviteId).invited.includes(member));
  assert.ok(sent.some(item => item.jid === member && /دعوة للمشاركة/.test(item.payload.text)));
  await run(organizer, '.حذف فعالية ' + inviteId);
  await run(organizer, '.حذف فعالية ' + eventId);
});
