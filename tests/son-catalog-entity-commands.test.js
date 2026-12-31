import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-catalog-entities-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { SON_COMMAND_CATALOG } = await import('../whatsapp-bot/commands/main/commandCatalog.js');
const { SON_CATALOG_ENTITY_COMMANDS, sonCatalogEntityCommand } =
  await import('../whatsapp-bot/commands/main/sonCatalogEntityCommands.js');

const sender = '201555555552@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
const message = { key: { remoteJid: sender, id: 'catalog-entity-test' } };
const run = command => sonCatalogEntityCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all generic catalog commands in sections 44-74 are routed', async () => {
  const sections = SON_COMMAND_CATALOG.filter(section => {
    const number = Number(section.id.replace('section-', ''));
    return (number >= 44 && number <= 74) || number === 9;
  });
  const actions = ['.إلغاء مشاركة', '.استعراض', '.إنشاء', '.تعديل', '.حذف', '.قائمة', '.تفاصيل',
    '.تفعيل', '.تعطيل', '.اعتماد', '.رفض', '.أرشفة', '.استعادة', '.تصدير', '.استيراد',
    '.معاينة', '.تقييم', '.سجل', '.تقرير', '.إعدادات', '.صلاحيات', '.مشاركة', '.تحديث'];
  const expected = sections.flatMap(section => section.commands.filter(command =>
    actions.some(action => command.startsWith(action + ' ')) &&
    (section.id !== 'section-9' || command.endsWith(' تشغيل الفعاليات'))));
  assert.equal(expected.length, 704);
  assert.equal(SON_CATALOG_ENTITY_COMMANDS.length, expected.length);
  assert.deepEqual(new Set(SON_CATALOG_ENTITY_COMMANDS), new Set(expected));
  for (const command of expected) {
    assert.equal(await run(command), true, command + ' must be handled');
    assert.ok(sent.at(-1)?.payload?.text, command + ' must return a useful response');
  }
});

test('catalog entities support create, edit, view, status, rating, sharing, export, archive, restore, and delete', async () => {
  assert.equal(await run('.إنشاء المظهر الشخصي عنوان تجريبي|وصف تجريبي'), true);
  const created = sent.at(-1).payload.text;
  const id = created.match(/ENT-[A-Z0-9-]+/)?.[0];
  assert.ok(id);

  assert.equal(await run('.تعديل المظهر الشخصي ' + id + '|عنوان محدث|وصف محدث'), true);
  assert.match(sent.at(-1).payload.text, /تم تحديث/);
  assert.equal(await run('.تفاصيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /عنوان محدث/);

  assert.equal(await run('.تفعيل المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /active/);
  assert.equal(await run('.تقييم المظهر الشخصي ' + id + '|5|ممتاز'), true);
  assert.match(sent.at(-1).payload.text, /5\/5/);
  assert.equal(await run('.مشاركة المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /مشاركة/);

  assert.equal(await run('.تصدير المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /عنوان محدث/);
  assert.equal(await run('.سجل المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /create/);
  assert.equal(await run('.تقرير المظهر الشخصي'), true);
  assert.match(sent.at(-1).payload.text, /الإجمالي: 1/);

  assert.equal(await run('.أرشفة المظهر الشخصي ' + id), true);
  assert.equal(await run('.استعادة المظهر الشخصي ' + id), true);
  assert.equal(await run('.صلاحيات المظهر الشخصي ' + id + '|خاص'), true);
  assert.equal(await run('.حذف المظهر الشخصي ' + id), true);
  assert.match(sent.at(-1).payload.text, /تم حذف/);
});

test('catalog entity import validates JSON and creates isolated records', async () => {
  assert.equal(await run('.استيراد النماذج [{"title":"نموذج تجريبي","description":"وصف"}]'), true);
  assert.match(sent.at(-1).payload.text, /تم استيراد 1 عنصرًا/);
  assert.equal(await run('.قائمة النماذج'), true);
  assert.match(sent.at(-1).payload.text, /نموذج تجريبي/);
});
