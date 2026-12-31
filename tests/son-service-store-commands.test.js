import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-service-store-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_SERVICE_COMMANDS, sonServiceStoreCommand } = await import('../whatsapp-bot/commands/economy/sonServiceStoreCommands.js');

const developer = '201888888881@s.whatsapp.net';
const customer = '201888888882@s.whatsapp.net';
const db = getDB();
db.ownerJids ||= [];
db.ownerJids.push(developer);
saveDB(db);
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
async function run(sender, command) {
  const handled = await sonServiceStoreCommand(sock, { key: { remoteJid: sender } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1).payload.text;
}

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 36 service commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-36');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_SERVICE_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_SERVICE_COMMANDS.includes(command), command + ' must have an implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('services, orders, invoices, refunds, packages, subscriptions, and coupons work end to end', async () => {
  const serviceText = await run(developer, '.خدمة جديدة تصميم شعار|1000|تصميم شعار حسب الطلب');
  const serviceId = serviceText.match(/SRV-[A-Z0-9-]+/)?.[0];
  assert.ok(serviceId);
  assert.match(await run(customer, '.كتالوج الخدمات'), /تصميم شعار/);
  assert.match(await run(customer, '.تفاصيل خدمة ' + serviceId), /1,?000/);

  await run(developer, '.خدمة جديدة كتابة محتوى|500|كتابة محتوى رقمي');
  const secondServiceId = getDB().sonServices[1].id;
  assert.match(await run(customer, '.مقارنة خدمات ' + serviceId + '|' + secondServiceId), /كتابة محتوى/);

  await run(developer, '.قسيمة خصم SAVE10|10|2');
  assert.match(await run(customer, '.التحقق من قسيمة SAVE10'), /صالحة/);
  const orderText = await run(customer, '.طلب خدمة ' + serviceId + '|تصميم شعار لمشروع|SAVE10');
  const orderId = orderText.match(/ORD-[A-Z0-9-]+/)?.[0];
  assert.ok(orderId);
  assert.match(orderText, /900 ج/);
  assert.match(await run(customer, '.طلباتي'), new RegExp(orderId));
  assert.match(await run(customer, '.حالة طلب ' + orderId), /قيد المراجعة/);

  await run(developer, '.حالة طلب ' + orderId + '|جاهز');
  assert.match(await run(customer, '.حالة طلب ' + orderId), /جاهز للاستلام/);
  assert.match(await run(customer, '.تأكيد استلام طلب ' + orderId), /تأكيد استلام الخدمة/);
  assert.match(await run(customer, '.تقييم خدمة ' + serviceId + '|5|ممتاز'), /5\/5/);
  assert.match(await run(customer, '.تقييماتي للخدمات'), /تصميم شعار/);

  const cancelledText = await run(customer, '.طلب خدمة ' + secondServiceId + '|مقال تعريفي');
  const cancelledId = cancelledText.match(/ORD-[A-Z0-9-]+/)?.[0];
  assert.ok(cancelledId);
  assert.match(await run(customer, '.إلغاء طلب ' + cancelledId), /تم إلغاء الطلب/);
  assert.match(await run(customer, '.حالة طلب ' + cancelledId), /ملغي/);

  const packageText = await run(developer, '.خدمة جديدة باقة|باقة شهرية|200|30|دعم شهري');
  const packageId = packageText.match(/PKG-[A-Z0-9-]+/)?.[0];
  assert.ok(packageId);
  assert.match(await run(customer, '.قائمة الباقات'), /باقة شهرية/);
  assert.match(await run(customer, '.تفاصيل باقة ' + packageId), /30 يوم/);
  const subscriptionText = await run(customer, '.اشتراك باقة ' + packageId);
  const subscriptionId = subscriptionText.match(/SUB-[A-Z0-9-]+/)?.[0];
  assert.ok(subscriptionId);
  assert.match(await run(customer, '.تجديد باقة ' + subscriptionId), /طلب تجديد الاشتراك/);
  assert.match(await run(developer, '.تجديد باقة ' + subscriptionId + '|تأكيد'), /تم اعتماد تجديد الاشتراك/);
  assert.match(await run(customer, '.سجل الاشتراكات'), new RegExp(subscriptionId));
  assert.match(await run(customer, '.إلغاء باقة ' + subscriptionId), /تم إلغاء الاشتراك/);

  const invoiceText = await run(customer, '.فاتورة خدمة ' + orderId);
  const invoiceId = invoiceText.match(/INV-[A-Z0-9-]+/)?.[0];
  assert.ok(invoiceId);
  assert.match(await run(customer, '.سجل الفواتير'), new RegExp(invoiceId));
  assert.match(await run(customer, '.طريقة الدفع المتاحة'), /لا توجد بوابة دفع/);
  assert.match(await run(customer, '.سياسة الاسترجاع'), /سياسة الاسترجاع/);
  const refundText = await run(customer, '.طلب استرجاع ' + invoiceId + '|سبب الاختبار');
  const refundId = refundText.match(/REF-[A-Z0-9-]+/)?.[0];
  assert.ok(refundId);
  assert.match(await run(customer, '.حالة الاسترجاع ' + refundId), /قيد المراجعة/);
  assert.match(await run(developer, '.حالة الاسترجاع ' + refundId + '|مقبول'), /تم تحديث طلب الاسترجاع/);
  assert.match(await run(customer, '.حالة الاسترجاع ' + refundId), /مقبول/);
});
