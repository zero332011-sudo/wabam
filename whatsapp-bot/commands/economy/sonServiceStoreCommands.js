import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';

export const SON_SERVICE_COMMANDS = [
  '.كتالوج الخدمات', '.خدمة جديدة', '.تفاصيل خدمة', '.طلب خدمة', '.طلباتي',
  '.حالة طلب', '.إلغاء طلب', '.تأكيد استلام طلب', '.تقييم خدمة',
  '.تقييماتي للخدمات', '.مقارنة خدمات', '.قائمة الباقات', '.تفاصيل باقة',
  '.اشتراك باقة', '.تجديد باقة', '.إلغاء باقة', '.سجل الاشتراكات',
  '.فاتورة خدمة', '.سجل الفواتير', '.طريقة الدفع المتاحة', '.سياسة الاسترجاع',
  '.طلب استرجاع', '.حالة الاسترجاع', '.قسيمة خصم', '.التحقق من قسيمة'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 500);
const parts = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const money = value => Number(value || 0).toLocaleString('en-US') + ' ج';
const avgRating = service => {
  const ratings = Array.isArray(service.ratings) ? service.ratings : [];
  return ratings.length ? (ratings.reduce((sum, item) => sum + item.rating, 0) / ratings.length).toFixed(1) : 'لا يوجد';
};
const serviceById = (db, value) => db.sonServices.find(item => item.id.toLowerCase() === String(value || '').toLowerCase() || item.name.toLowerCase() === String(value || '').toLowerCase());
const packageById = (db, value) => db.sonServicePackages.find(item => item.id.toLowerCase() === String(value || '').toLowerCase() || item.name.toLowerCase() === String(value || '').toLowerCase());
const orderById = (db, value) => db.sonServiceOrders.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const subscriptionById = (db, value) => db.sonServiceSubscriptions.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const invoiceById = (db, value) => db.sonServiceInvoices.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const refundById = (db, value) => db.sonServiceRefunds.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const couponByCode = (db, value) => db.sonServiceCoupons.find(item => item.code.toLowerCase() === String(value || '').toLowerCase());

export async function sonServiceStoreCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_SERVICE_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonServices ||= [];
  db.sonServiceOrders ||= [];
  db.sonServicePackages ||= [];
  db.sonServiceSubscriptions ||= [];
  db.sonServiceInvoices ||= [];
  db.sonServiceRefunds ||= [];
  db.sonServiceCoupons ||= [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const developer = isDeveloper(sender) || isOwner(sender);

  if (command === '.كتالوج الخدمات') {
    const active = db.sonServices.filter(item => item.active !== false);
    await send('🛍️ 『 كتالوج الخدمات 』\n' + (active.length
      ? active.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name + ' — ' + money(item.price) + ' — التقييم: ' + avgRating(item)).join('\n')
      : 'لا توجد خدمات منشورة حاليًا. يضيف المطور الخدمات من خلال .خدمة جديدة.'));
    return true;
  }

  if (command === '.خدمة جديدة') {
    if (!developer) { await send('⛔ إضافة الخدمات والباقات متاحة للمطور فقط.'); return true; }
    const fields = parts(args);
    if (fields[0]?.toLowerCase() === 'باقة') {
      const [, name, priceText, daysText, description] = fields;
      const price = Number(priceText), days = Number(daysText);
      if (!name || !Number.isSafeInteger(price) || price < 0 || !Number.isInteger(days) || days < 1 || days > 3650) {
        await send('استخدم: .خدمة جديدة باقة|اسم الباقة|السعر|عدد الأيام|الوصف');
        return true;
      }
      const item = { id: makeId('PKG'), name, price, days, description: description || 'باقة خدمة رقمية.', active: true, createdAt: Date.now() };
      db.sonServicePackages.push(item);
      await persist('✅ تمت إضافة الباقة «' + name + '». المعرّف: ' + item.id);
      return true;
    }
    const [name, priceText, description] = fields;
    const price = Number(priceText);
    if (!name || !Number.isSafeInteger(price) || price < 0) {
      await send('استخدم: .خدمة جديدة اسم الخدمة|السعر|الوصف');
      return true;
    }
    const item = { id: makeId('SRV'), name, price, description: description || 'خدمة رقمية.', active: true, ratings: [], createdAt: Date.now() };
    db.sonServices.push(item);
    await persist('✅ تمت إضافة الخدمة «' + name + '». المعرّف: ' + item.id);
    return true;
  }

  if (command === '.تفاصيل خدمة') {
    const item = serviceById(db, args);
    if (!item || item.active === false) { await send('❌ الخدمة غير موجودة أو غير متاحة.'); return true; }
    await send('🧾 『 تفاصيل الخدمة 』\n' + item.name + '\nالمعرّف: ' + item.id +
      '\nالسعر: ' + money(item.price) + '\nالتقييم: ' + avgRating(item) +
      '\nعدد التقييمات: ' + (item.ratings || []).length + '\nالوصف: ' + item.description);
    return true;
  }

  if (command === '.طلب خدمة') {
    const [serviceId, details, couponCode] = parts(args);
    const service = serviceById(db, serviceId);
    if (!service || service.active === false) { await send('❌ الخدمة غير موجودة. راجع .كتالوج الخدمات.'); return true; }
    if (!details) { await send('استخدم: .طلب خدمة SERVICE-ID|تفاصيل المطلوب|كود الخصم (اختياري)'); return true; }
    let discountPercent = 0;
    if (couponCode) {
      const coupon = couponByCode(db, couponCode);
      if (!coupon || coupon.active === false || (coupon.expiresAt && coupon.expiresAt <= Date.now()) ||
          (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses)) {
        await send('⚠️ كود الخصم غير صالح أو انتهى.'); return true;
      }
      discountPercent = coupon.percent;
      coupon.usedCount = Number(coupon.usedCount || 0) + 1;
    }
    const order = { id: makeId('ORD'), user: sender, serviceId: service.id, serviceName: service.name,
      details, basePrice: service.price, discountPercent,
      price: Math.round(service.price * (100 - discountPercent) / 100),
      status: 'pending', createdAt: Date.now(), updatedAt: Date.now() };
    db.sonServiceOrders.push(order);
    await persist('✅ تم تسجيل طلب الخدمة.\nرقم الطلب: ' + order.id + '\nالخدمة: ' + service.name +
      '\nالسعر بعد الخصم: ' + money(order.price) + '\nالحالة: قيد المراجعة. احتفظ برقم الطلب.');
    return true;
  }

  if (command === '.طلباتي') {
    const orders = db.sonServiceOrders.filter(item => item.user === sender).sort((a, b) => b.createdAt - a.createdAt);
    await send('📦 『 طلباتي 』\n' + (orders.length
      ? orders.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.serviceName + ' — ' + item.status + ' — ' + money(item.price)).join('\n')
      : 'لا توجد طلبات مسجلة لحسابك.'));
    return true;
  }

  if (command === '.حالة طلب') {
    const [orderId, nextStatus] = parts(args);
    const order = orderById(db, orderId);
    if (!order || (order.user !== sender && !developer)) { await send('❌ الطلب غير موجود أو لا تملك صلاحية عرضه.'); return true; }
    if (nextStatus) {
      if (!developer || !['جاهز', 'مرفوض', 'قيد المراجعة'].includes(nextStatus)) {
        await send('⛔ تغيير حالة الطلب للمطور فقط. الحالات: جاهز، مرفوض، قيد المراجعة.');
        return true;
      }
      order.status = nextStatus === 'جاهز' ? 'ready' : nextStatus === 'مرفوض' ? 'rejected' : 'pending';
      order.updatedAt = Date.now();
      await persist('تم تحديث حالة الطلب ' + order.id + ' إلى ' + nextStatus + '.');
      return true;
    }
    const status = { pending: 'قيد المراجعة', ready: 'جاهز للاستلام', completed: 'مكتمل', cancelled: 'ملغي', rejected: 'مرفوض' }[order.status] || order.status;
    await send('📦 حالة الطلب ' + order.id + '\nالخدمة: ' + order.serviceName + '\nالحالة: ' + status +
      '\nالمبلغ: ' + money(order.price) + '\nالتفاصيل: ' + order.details);
    return true;
  }

  if (command === '.إلغاء طلب') {
    const order = orderById(db, args);
    if (!order || (order.user !== sender && !developer)) { await send('❌ الطلب غير موجود أو لا تملك صلاحية إلغائه.'); return true; }
    if (order.status === 'completed') { await send('⚠️ لا يمكن إلغاء طلب مكتمل؛ استخدم طلب الاسترجاع إذا انطبق.'); return true; }
    if (order.status === 'cancelled') { await send('الطلب ملغي بالفعل.'); return true; }
    order.status = 'cancelled';
    order.updatedAt = Date.now();
    await persist('🗑️ تم إلغاء الطلب ' + order.id + '.');
    return true;
  }

  if (command === '.تأكيد استلام طلب') {
    const order = orderById(db, args);
    if (!order || order.user !== sender) { await send('❌ الطلب غير موجود ضمن طلباتك.'); return true; }
    if (order.status !== 'ready') { await send('⚠️ لا يمكن تأكيد الاستلام قبل أن يحدّث المطور حالة الطلب إلى «جاهز».'); return true; }
    order.status = 'completed';
    order.receivedAt = Date.now();
    order.updatedAt = Date.now();
    await persist('✅ تم تأكيد استلام الخدمة. يمكنك الآن تقييمها باستخدام .تقييم خدمة ' + order.serviceId + '|5|ملاحظتك.');
    return true;
  }

  if (command === '.تقييم خدمة') {
    const [serviceId, ratingText, comment] = parts(args);
    const service = serviceById(db, serviceId);
    const rating = Number(ratingText);
    const completed = db.sonServiceOrders.some(order => order.user === sender && order.serviceId === serviceId && order.status === 'completed');
    if (!service || !completed || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      await send('استخدم: .تقييم خدمة SERVICE-ID|1-5|تعليق اختياري، بعد تأكيد استلام الخدمة.');
      return true;
    }
    service.ratings ||= [];
    const existing = service.ratings.find(item => item.user === sender);
    if (existing) { existing.rating = rating; existing.comment = comment || ''; existing.updatedAt = Date.now(); }
    else service.ratings.push({ user: sender, rating, comment: comment || '', createdAt: Date.now() });
    await persist('⭐ تم حفظ تقييمك للخدمة ' + service.name + ': ' + rating + '/5.');
    return true;
  }

  if (command === '.تقييماتي للخدمات') {
    const rows = db.sonServices.flatMap(service => (service.ratings || [])
      .filter(item => item.user === sender).map(item => service.name + ' — ' + item.rating + '/5' + (item.comment ? ' — ' + item.comment : '')));
    await send('⭐ 『 تقييماتي للخدمات 』\n' + (rows.length ? rows.join('\n') : 'لم تسجل تقييمات بعد.'));
    return true;
  }

  if (command === '.مقارنة خدمات') {
    const ids = parts(args).filter(Boolean);
    if (ids.length < 2) { await send('استخدم: .مقارنة خدمات SERVICE-ID-1|SERVICE-ID-2'); return true; }
    const selected = ids.slice(0, 5).map(value => serviceById(db, value)).filter(item => item && item.active !== false);
    if (selected.length < 2) { await send('❌ أدخل معرّفين صحيحين على الأقل لخدمات متاحة.'); return true; }
    await send('⚖️ 『 مقارنة الخدمات 』\n' + selected.map(item =>
      item.name + ' [' + item.id + '] — ' + money(item.price) + ' — التقييم: ' + avgRating(item) +
      ' — التقييمات: ' + (item.ratings || []).length).join('\n'));
    return true;
  }

  if (command === '.قائمة الباقات') {
    const packages = db.sonServicePackages.filter(item => item.active !== false);
    await send('📦 『 الباقات 』\n' + (packages.length
      ? packages.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name + ' — ' + money(item.price) + ' — ' + item.days + ' يوم').join('\n')
      : 'لا توجد باقات منشورة حاليًا.'));
    return true;
  }

  if (command === '.تفاصيل باقة') {
    const item = packageById(db, args);
    if (!item || item.active === false) { await send('❌ الباقة غير موجودة أو غير متاحة.'); return true; }
    await send('📦 『 تفاصيل الباقة 』\n' + item.name + '\nالمعرّف: ' + item.id +
      '\nالسعر: ' + money(item.price) + '\nالمدة: ' + item.days + ' يوم\nالوصف: ' + item.description);
    return true;
  }

  if (command === '.اشتراك باقة') {
    const item = packageById(db, args);
    if (!item || item.active === false) { await send('❌ الباقة غير موجودة. راجع .قائمة الباقات.'); return true; }
    const subscription = { id: makeId('SUB'), user: sender, packageId: item.id, packageName: item.name,
      price: item.price, days: item.days, status: 'pending', createdAt: Date.now(), expiresAt: null };
    db.sonServiceSubscriptions.push(subscription);
    await persist('✅ تم تسجيل طلب الاشتراك في «' + item.name + '».\nرقم الاشتراك: ' + subscription.id +
      '\nالحالة: بانتظار مراجعة الدفع اليدوي من المسؤول.');
    return true;
  }

  if (command === '.تجديد باقة') {
    const [subscriptionId, action] = parts(args);
    const subscription = subscriptionById(db, subscriptionId);
    if (!subscription || (subscription.user !== sender && !developer)) { await send('❌ الاشتراك غير موجود أو لا تملك صلاحيته.'); return true; }
    if (developer && action === 'تأكيد') {
      const item = packageById(db, subscription.packageId);
      if (!item) { await send('❌ الباقة الأصلية لم تعد موجودة.'); return true; }
      const base = Math.max(Date.now(), Number(subscription.expiresAt || 0));
      subscription.expiresAt = base + item.days * 86400000;
      subscription.status = 'active';
      subscription.renewedAt = Date.now();
      await persist('✅ تم اعتماد تجديد الاشتراك ' + subscription.id + '. ينتهي في ' + new Date(subscription.expiresAt).toLocaleString('ar-EG'));
      return true;
    }
    subscription.renewalRequestedAt = Date.now();
    subscription.status = subscription.status === 'active' ? 'renewal_pending' : 'pending';
    await persist('📩 تم تسجيل طلب تجديد الاشتراك ' + subscription.id + '. ينتظر اعتماد المسؤول.');
    return true;
  }

  if (command === '.إلغاء باقة') {
    const subscription = subscriptionById(db, args);
    if (!subscription || (subscription.user !== sender && !developer)) { await send('❌ الاشتراك غير موجود أو لا تملك صلاحيته.'); return true; }
    if (subscription.status === 'cancelled') { await send('الاشتراك ملغي بالفعل.'); return true; }
    subscription.status = 'cancelled';
    subscription.cancelledAt = Date.now();
    await persist('تم إلغاء الاشتراك ' + subscription.id + '.');
    return true;
  }

  if (command === '.سجل الاشتراكات') {
    const rows = db.sonServiceSubscriptions.filter(item => item.user === sender || developer)
      .sort((a, b) => b.createdAt - a.createdAt);
    await send('📚 『 سجل الاشتراكات 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.packageName + ' — ' + item.status +
        (item.expiresAt ? ' — ينتهي ' + new Date(item.expiresAt).toLocaleDateString('ar-EG') : '')).join('\n')
      : 'لا توجد اشتراكات مسجلة.'));
    return true;
  }

  if (command === '.فاتورة خدمة') {
    const order = orderById(db, args);
    if (!order || (order.user !== sender && !developer)) { await send('❌ الطلب غير موجود أو لا تملك صلاحية إصدار فاتورته.'); return true; }
    let invoice = db.sonServiceInvoices.find(item => item.orderId === order.id);
    if (!invoice) {
      invoice = { id: makeId('INV'), orderId: order.id, user: order.user, amount: order.price,
        status: 'awaiting_manual_payment', createdAt: Date.now() };
      db.sonServiceInvoices.push(invoice);
      saveDB(db);
    }
    await send('🧾 『 فاتورة الخدمة 』\nرقم الفاتورة: ' + invoice.id + '\nالطلب: ' + order.id +
      '\nالخدمة: ' + order.serviceName + '\nالمبلغ: ' + money(invoice.amount) +
      '\nالحالة: بانتظار تأكيد الدفع يدويًا من المسؤول. هذه الفاتورة ليست إيصال دفع.');
    return true;
  }

  if (command === '.سجل الفواتير') {
    const rows = db.sonServiceInvoices.filter(item => item.user === sender || developer)
      .sort((a, b) => b.createdAt - a.createdAt);
    await send('🧾 『 سجل الفواتير 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + money(item.amount) + ' — ' + item.status).join('\n')
      : 'لا توجد فواتير.'));
    return true;
  }

  if (command === '.طريقة الدفع المتاحة') {
    const instructions = String(process.env.SON_PAYMENT_INSTRUCTIONS || '').trim();
    await send('💳 『 طريقة الدفع 』\n' + (instructions
      ? instructions.slice(0, 1200)
      : 'لا توجد بوابة دفع إلكترونية متصلة حاليًا. يتم الاتفاق على طريقة الدفع مع مسؤول البوت يدويًا بعد مراجعة الطلب. لا ترسل كلمات مرور أو بيانات بطاقاتك داخل المحادثة.'));
    return true;
  }

  if (command === '.سياسة الاسترجاع') {
    await send('📜 『 سياسة الاسترجاع 』\nيمكن تقديم طلب استرجاع من خلال .طلب استرجاع INVOICE-ID|سبب الطلب.\nتتم مراجعة الطلب حسب حالة الخدمة والاتفاق المسبق، ولا يعتبر تسجيل الطلب موافقة تلقائية على الاسترجاع.\nلا تشارك بيانات دفع حساسة داخل المحادثة.');
    return true;
  }

  if (command === '.طلب استرجاع') {
    const [invoiceId, reason] = parts(args);
    const invoice = invoiceById(db, invoiceId);
    if (!invoice || invoice.user !== sender || !reason) { await send('استخدم: .طلب استرجاع INVOICE-ID|سبب الطلب، للفواتير الخاصة بك فقط.'); return true; }
    const existing = db.sonServiceRefunds.find(item => item.invoiceId === invoice.id && item.status === 'pending');
    if (existing) { await send('يوجد طلب استرجاع مفتوح بالفعل: ' + existing.id); return true; }
    const refund = { id: makeId('REF'), invoiceId: invoice.id, user: sender, reason, status: 'pending', createdAt: Date.now() };
    db.sonServiceRefunds.push(refund);
    await persist('📩 تم تسجيل طلب الاسترجاع.\nالمعرّف: ' + refund.id + '\nالحالة: قيد المراجعة.');
    return true;
  }

  if (command === '.حالة الاسترجاع') {
    const [refundId, nextStatus] = parts(args);
    const refund = refundById(db, refundId);
    if (!refund || (refund.user !== sender && !developer)) { await send('❌ طلب الاسترجاع غير موجود أو لا تملك صلاحية عرضه.'); return true; }
    if (nextStatus) {
      if (!developer || !['مقبول', 'مرفوض', 'قيد المراجعة'].includes(nextStatus)) {
        await send('⛔ تحديث حالة الاسترجاع للمطور فقط. الحالات: مقبول، مرفوض، قيد المراجعة.');
        return true;
      }
      refund.status = nextStatus === 'مقبول' ? 'approved' : nextStatus === 'مرفوض' ? 'rejected' : 'pending';
      refund.updatedAt = Date.now();
      await persist('تم تحديث طلب الاسترجاع ' + refund.id + ' إلى ' + nextStatus + '.');
      return true;
    }
    const status = { pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'مرفوض' }[refund.status] || refund.status;
    await send('📩 حالة الاسترجاع ' + refund.id + '\\nالفاتورة: ' + refund.invoiceId +
      '\\nالحالة: ' + status + '\\nالسبب: ' + refund.reason);
    return true;
  }

  if (command === '.قسيمة خصم') {
    if (!developer) { await send('⛔ إنشاء قسائم الخصم متاح للمطور فقط.'); return true; }
    const [codeText, percentText, usesText] = parts(args);
    const code = codeText.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    const percent = Number(percentText), maxUses = Number(usesText || 1);
    if (!code || !Number.isInteger(percent) || percent < 1 || percent > 90 ||
        !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000 || couponByCode(db, code)) {
      await send('استخدم: .قسيمة خصم CODE|نسبة 1-90|عدد الاستخدامات');
      return true;
    }
    db.sonServiceCoupons.push({ code, percent, maxUses, usedCount: 0, active: true, createdAt: Date.now() });
    await persist('🎟️ تم إنشاء قسيمة ' + code + ' بخصم ' + percent + '% وعدد ' + maxUses + ' استخدام.');
    return true;
  }

  if (command === '.التحقق من قسيمة') {
    const coupon = couponByCode(db, args);
    if (!coupon || coupon.active === false || (coupon.expiresAt && coupon.expiresAt <= Date.now()) ||
        (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses)) {
      await send('❌ القسيمة غير صالحة أو منتهية أو استُنفدت.');
      return true;
    }
    await send('✅ القسيمة صالحة. نسبة الخصم: ' + coupon.percent + '% — الاستخدامات المتبقية: ' +
      (coupon.maxUses > 0 ? coupon.maxUses - coupon.usedCount : 'غير محدودة'));
    return true;
  }

  return false;
}
