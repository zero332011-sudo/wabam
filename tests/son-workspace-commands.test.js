import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-workspace-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');

const { SON_WORKSPACE_COMMANDS, SON_WORKSPACE_SECTIONS, sonWorkspaceCommand } =
  await import('../whatsapp-bot/commands/workspace/sonWorkspaceCommands.js');

const sender = '201555555561@s.whatsapp.net';
const target = '201555555562@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
const message = {
  key: { remoteJid: sender },
  message: { extendedTextMessage: { contextInfo: { mentionedJid: [target] } } }
};
const run = command => sonWorkspaceCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('phase one exposes 200 distinct commands across eight workspace sections', async () => {
  assert.equal(SON_WORKSPACE_SECTIONS.length, 31);
  assert.equal(SON_WORKSPACE_COMMANDS.length, 759);
  assert.equal(new Set(SON_WORKSPACE_COMMANDS).size, 759);
  for (const command of SON_WORKSPACE_COMMANDS) {
    assert.equal(await run(command), true, command + ' must be routed');
    assert.ok(sent.at(-1)?.payload?.text, command + ' must respond');
  }
});

test('phase two adds the learning and integrations workspaces with independent records', async () => {
  assert.equal(await run('.إنشاء الدورات دورة اختبار|محتوى الدورة'), true);
  const courseId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(courseId);
  assert.equal(await run('.اعتماد الدورات ' + courseId), true);
  assert.match(sent.at(-1).payload.text, /approved/);
  assert.equal(await run('.قائمة الدورات'), true);
  assert.match(sent.at(-1).payload.text, /دورة اختبار/);

  assert.equal(await run('.إنشاء التكاملات خدمة اختبار|وصف الخدمة'), true);
  const integrationId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(integrationId);
  assert.equal(await run('.تفاصيل التكاملات ' + integrationId), true);
  assert.match(sent.at(-1).payload.text, /خدمة اختبار/);
});

test('phase three supports analytics and project workspaces using the catalog استعراض action', async () => {
  assert.equal(await run('.إنشاء تحليلات الأداء تقرير الأداء|ملخص شهري'), true);
  const reportId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(reportId);
  assert.equal(await run('.استعراض تحليلات الأداء'), true);
  assert.match(sent.at(-1).payload.text, /تقرير الأداء/);
  assert.equal(await run('.تقرير تحليلات الأداء'), true);
  assert.match(sent.at(-1).payload.text, /تقرير التقارير والتحليلات المتقدمة/);

  assert.equal(await run('.إنشاء المشاريع مشروع تجريبي|وصف المشروع'), true);
  const projectId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(projectId);
  assert.equal(await run('.تفاصيل المشاريع ' + projectId), true);
  assert.match(sent.at(-1).payload.text, /مشروع تجريبي/);
});

test('phase four completes quality, risk, asset and subscription workspace sections', async () => {
  assert.equal(await run('.إنشاء المخاطر خطر تجريبي|مراجعة صلاحيات الوصول'), true);
  const riskId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(riskId);
  assert.equal(await run('.استعراض المخاطر'), true);
  assert.match(sent.at(-1).payload.text, /خطر تجريبي/);
  assert.equal(await run('.اعتماد المخاطر ' + riskId), true);
  assert.match(sent.at(-1).payload.text, /approved/);

  assert.equal(await run('.إنشاء اشتراكات الخدمات اشتراك تجريبي|خطة شهرية'), true);
  const subscriptionId = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(subscriptionId);
  assert.equal(await run('.تفاصيل اشتراكات الخدمات ' + subscriptionId), true);
  assert.match(sent.at(-1).payload.text, /اشتراك تجريبي/);
});

test('workspace records support create, edit, status, rating, history, archive and restore', async () => {
  assert.equal(await run('.إنشاء المظهر الشخصي مظهر الاختبار|وصف أولي'), true);
  const id = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(id);

  assert.equal(await run('.تفاصيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /مظهر الاختبار/);

  assert.equal(await run('.تعديل المظهر الشخصي ' + id + '|مظهر جديد|وصف جديد'), true);
  assert.match(sent.at(-1).payload.text, /تم تعديل السجل/);

  assert.equal(await run('.تحديث المظهر الشخصي ' + id + '|مراجعة الإصدار الأول'), true);
  assert.match(sent.at(-1).payload.text, /تم تحديث السجل/);

  assert.equal(await run('.تفعيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /active/);

  assert.equal(await run('.تقييم المظهر الشخصي ' + id + '|5|ممتاز'), true);
  assert.match(sent.at(-1).payload.text, /5\/5/);

  assert.equal(await run('.سجل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /تعديل/);
  assert.match(sent.at(-1).payload.text, /تقييم/);

  assert.equal(await run('.أرشفة المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /أرشفة/);

  assert.equal(await run('.استعادة المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /استعادة/);

  assert.equal(await run('.حذف المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /نقل السجل إلى المحذوفات/);

  assert.equal(await run('.استعادة المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /تمت استعادة السجل/);
});

test('workspace sharing, permissions, import, export, search and reports are functional', async () => {
  assert.equal(await run('.إنشاء المظهر الشخصي سجل مشاركة|تفاصيل المشاركة'), true);
  const id = sent.at(-1).payload.text.match(/WS-[A-Z0-9-]+/)?.[0];
  assert.ok(id);

  assert.equal(await run('.مشاركة المظهر الشخصي ' + id + '|@201555555562'), true);
  assert.match(sent.at(-1).payload.text, /تمت مشاركة السجل/);

  const targetMessage = { key: { remoteJid: target }, message: {} };
  assert.equal(await sonWorkspaceCommand(sock, targetMessage, '.تفاصيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /سجل مشاركة/);

  assert.equal(await run('.صلاحيات المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /المشاركون/);

  assert.equal(await run('.إلغاء مشاركة المظهر الشخصي ' + id + '|@201555555562'), true);
  assert.match(sent.at(-1).payload.text, /إلغاء مشاركة/);

  assert.equal(await sonWorkspaceCommand(sock, targetMessage, '.تفاصيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /لم أجد سجلًا/);

  assert.equal(await run('.تصدير المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /"title"/);

  assert.equal(await run('.استيراد المظهر الشخصي {"title":"Imported item","description":"Imported description"}'), true);
  assert.match(sent.at(-1).payload.text, /تم استيراد 1 سجل/);

  assert.equal(await run('.بحث المظهر الشخصي Imported'), true);
  assert.match(sent.at(-1).payload.text, /Imported item/);

  assert.equal(await run('.نسخ المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /تم نسخ السجل/);

  assert.equal(await run('.إعدادات المظهر الشخصي اللون=أزرق'), true);
  assert.match(sent.at(-1).payload.text, /حفظ إعداد اللون/);

  assert.equal(await run('.تقرير المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /تقرير التخصيص والمظهر/);

  assert.equal(await run('.قائمة المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /Imported item/);
});
