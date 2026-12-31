import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-quality-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_QUALITY_COMMANDS, sonQualityCommand } = await import('../whatsapp-bot/commands/community/sonQualityCommands.js');

const admin = '202111111111@s.whatsapp.net';
const reviewer = '202222222222@s.whatsapp.net';
const requester = '202333333333@s.whatsapp.net';
getDB().ownerJids.push(admin);
saveDB(getDB());
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
async function run(sender, command) {
  const handled = await sonQualityCommand(sock, { key: { remoteJid: sender } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1).payload.text;
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 39 quality commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-39');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_QUALITY_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_QUALITY_COMMANDS.includes(command), command + ' must have a quality implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('quality reviews, assignments, notes, standards, scores, and scheduled reviews work', async () => {
  await run(admin, '.إضافة معيار جودة وضوح المحتوى|سهولة فهم النص|2');
  const standardId = getDB().sonQualityStandards[0].id;
  assert.match(await run(requester, '.معايير الجودة'), /وضوح المحتوى/);
  await run(admin, '.تعديل معيار جودة ' + standardId + '|وضوح الشرح|سهولة فهم المادة|3');
  assert.match(await run(requester, '.معايير الجودة'), /وضوح الشرح/);

  const created = await run(requester, '.مراجعة جديدة مراجعة دليل الاستخدام|مراجعة دقة ووضوح الدليل');
  const reviewId = created.match(/REV-[A-Z0-9-]+/)?.[0];
  assert.ok(reviewId);
  assert.match(await run(admin, '.قائمة المراجعة'), new RegExp(reviewId));
  await run(admin, '.تعيين مراجع ' + reviewId + '|202222222222');
  assert.equal(getDB().sonQualityReviews[0].reviewer, reviewer);
  await run(reviewer, '.بدء مراجعة ' + reviewId);
  assert.equal(getDB().sonQualityReviews[0].status, 'in_progress');

  const noteText = await run(reviewer, '.إضافة ملاحظة مراجعة ' + reviewId + '|أضف مثالًا توضيحيًا');
  const noteId = noteText.match(/NOTE-[A-Z0-9-]+/)?.[0];
  assert.ok(noteId);
  assert.match(await run(requester, '.ملاحظات المراجعة ' + reviewId), /مثالًا توضيحيًا/);
  assert.match(await run(requester, '.قائمة الملاحظات المفتوحة'), /مثالًا توضيحيًا/);
  await run(reviewer, '.إغلاق ملاحظة مراجعة ' + reviewId + '|' + noteId);
  assert.doesNotMatch(await run(requester, '.قائمة الملاحظات المفتوحة'), /مثالًا توضيحيًا/);

  await run(reviewer, '.تقييم الجودة ' + reviewId + '|' + standardId + '|90|مستوى جيد');
  assert.equal(getDB().sonQualityReviews[0].criterionScores[0].score, 90);
  await run(reviewer, '.إنهاء مراجعة ' + reviewId + '|90|الدليل واضح مع تحسينات بسيطة');
  assert.match(await run(requester, '.نتيجة المراجعة ' + reviewId), /90\/100/);
  assert.match(await run(requester, '.ملخص المراجعة ' + reviewId), /تحسينات بسيطة/);
  assert.match(await run(requester, '.تقرير الجودة'), /متوسط النتائج: 90.0/);
  await run(admin, '.اعتماد نتيجة ' + reviewId);
  assert.equal(getDB().sonQualityReviews[0].status, 'approved');
  assert.match(await run(admin, '.سجل الجودة'), /مراجعة دليل الاستخدام/);

  const second = await run(requester, '.مراجعة جديدة فحص صفحة الدعم|تجربة المستخدم');
  const secondId = second.match(/REV-[A-Z0-9-]+/)?.[0];
  await run(admin, '.تعيين مراجع ' + secondId + '|202222222222');
  await run(reviewer, '.بدء مراجعة ' + secondId);
  await run(reviewer, '.إنهاء مراجعة ' + secondId + '|60|تحتاج تحسينات');
  await run(admin, '.رفض نتيجة ' + secondId + '|لم تحقق المعايير');
  assert.equal(getDB().sonQualityReviews.find(item => item.id === secondId).status, 'rejected');
  await run(requester, '.طلب إعادة مراجعة ' + secondId + '|أضفت المتطلبات الناقصة');
  assert.equal(getDB().sonQualityReviews.find(item => item.id === secondId).status, 're_review_requested');
  assert.match(await run(admin, '.مقارنة المراجعات ' + reviewId + '|' + secondId), /60/);

  await run(admin, '.جدولة مراجعة تدقيق شهري|30|مراجعة النظام');
  const scheduleId = getDB().sonQualitySchedules[0].id;
  assert.match(await run(admin, '.مراجعة دورية'), /تدقيق شهري/);
  await run(admin, '.إلغاء مراجعة مجدولة ' + scheduleId);
  assert.equal(getDB().sonQualitySchedules[0].active, false);
  await run(admin, '.حذف معيار جودة ' + standardId);
  assert.equal(getDB().sonQualityStandards.length, 0);
});
