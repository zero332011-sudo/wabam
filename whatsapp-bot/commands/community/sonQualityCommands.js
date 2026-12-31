import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';

export const SON_QUALITY_COMMANDS = [
  '.قائمة المراجعة', '.مراجعة جديدة', '.تعيين مراجع', '.بدء مراجعة', '.إنهاء مراجعة',
  '.نتيجة المراجعة', '.ملاحظات المراجعة', '.إضافة ملاحظة مراجعة', '.إغلاق ملاحظة مراجعة',
  '.قائمة الملاحظات المفتوحة', '.تقرير الجودة', '.معايير الجودة', '.إضافة معيار جودة',
  '.تعديل معيار جودة', '.حذف معيار جودة', '.تقييم الجودة', '.سجل الجودة',
  '.مراجعة دورية', '.جدولة مراجعة', '.إلغاء مراجعة مجدولة', '.اعتماد نتيجة',
  '.رفض نتيجة', '.طلب إعادة مراجعة', '.مقارنة المراجعات', '.ملخص المراجعة'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const reviewById = (db, value) => db.sonQualityReviews.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const standardById = (db, value) => db.sonQualityStandards.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const scheduleById = (db, value) => db.sonQualitySchedules.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const isAdmin = sender => isDeveloper(sender) || isOwner(sender);
let schedulerBusy = false;
function runQualityScheduler() {
  if (schedulerBusy) return;
  schedulerBusy = true;
  try {
    const db = getDB();
    db.sonQualitySchedules ||= [];
    db.sonQualityReviews ||= [];
    const now = Date.now();
    let changed = false;
    for (const schedule of db.sonQualitySchedules) {
      if (!schedule.active || !schedule.nextAt || schedule.nextAt > now) continue;
      db.sonQualityReviews.push({
        id: makeId('REV'), title: schedule.title, scope: schedule.scope || '',
        requestedBy: schedule.createdBy, reviewer: null, status: 'pending',
        scheduledFrom: schedule.id, createdAt: now, updatedAt: now,
        notes: [], criterionScores: [], result: ''
      });
      schedule.lastAt = now;
      schedule.nextAt = now + schedule.intervalDays * 86400000;
      changed = true;
    }
    if (changed) saveDB(db);
  } catch (error) { console.error('[SON quality scheduler]', error?.message || error); }
  finally { schedulerBusy = false; }
}
const qualityTimer = setInterval(runQualityScheduler, 60_000);
qualityTimer.unref?.();

export async function sonQualityCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_QUALITY_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonQualityReviews ||= [];
  db.sonQualityStandards ||= [];
  db.sonQualitySchedules ||= [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const admin = isAdmin(sender);
  const reviewerAllowed = review => admin || review?.reviewer === sender;
  const needReviewer = async review => {
    if (review && reviewerAllowed(review)) return true;
    await send('⛔ هذا الإجراء متاح للمراجع المعيّن أو المطور فقط.');
    return false;
  };

  if (command === '.مراجعة جديدة') {
    const [title, scope] = split(args);
    if (!title) { await send('استخدم: .مراجعة جديدة عنوان المراجعة|النطاق أو الوصف'); return true; }
    const review = { id: makeId('REV'), title, scope: scope || '', requestedBy: sender,
      reviewer: null, status: 'pending', createdAt: Date.now(), updatedAt: Date.now(),
      notes: [], criterionScores: [], result: '' };
    db.sonQualityReviews.push(review);
    await persist('✅ تم إنشاء طلب المراجعة. المعرّف: ' + review.id);
    return true;
  }

  if (command === '.قائمة المراجعة' || command === '.سجل الجودة') {
    const rows = [...db.sonQualityReviews]
      .filter(review => admin || review.requestedBy === sender || review.reviewer === sender)
      .sort((a, b) => b.createdAt - a.createdAt);
    const selected = command === '.قائمة المراجعة'
      ? rows.filter(review => !['approved', 'rejected'].includes(review.status))
      : rows.filter(review => ['completed', 'approved', 'rejected'].includes(review.status));
    await send('📋 『 ' + command.slice(1) + ' 』\n' + (selected.length
      ? selected.map((review, index) => (index + 1) + '. [' + review.id + '] ' + review.title + ' — ' + review.status).join('\n')
      : 'لا توجد مراجعات في هذه القائمة.'));
    return true;
  }

  if (command === '.تعيين مراجع') {
    if (!admin) { await send('⛔ تعيين المراجعين للمطور فقط.'); return true; }
    const [reviewId, number] = split(args);
    const review = reviewById(db, reviewId);
    const digits = String(number || '').replace(/\D/g, '');
    if (!review || digits.length < 10 || digits.length > 15) { await send('استخدم: .تعيين مراجع REV-ID|رقم المراجع'); return true; }
    review.reviewer = digits + '@s.whatsapp.net';
    review.status = 'assigned';
    review.updatedAt = Date.now();
    await persist('👤 تم تعيين المراجع ' + digits + ' للمراجعة ' + review.id + '.');
    return true;
  }

  const [reviewId, value, extra] = split(args);
  const review = reviewById(db, reviewId);

  if (command === '.بدء مراجعة') {
    if (!await needReviewer(review)) return true;
    if (review.status === 'approved' || review.status === 'rejected') { await send('لا يمكن بدء مراجعة مغلقة.'); return true; }
    review.status = 'in_progress';
    review.startedAt = Date.now();
    review.updatedAt = Date.now();
    await persist('▶️ بدأت المراجعة ' + review.id + '.');
    return true;
  }

  if (command === '.إنهاء مراجعة') {
    if (!await needReviewer(review)) return true;
    const score = Number(value);
    if (!Number.isFinite(score) || score < 0 || score > 100 || !extra) {
      await send('استخدم: .إنهاء مراجعة REV-ID|النتيجة من 0 إلى 100|ملخص النتيجة');
      return true;
    }
    review.score = score;
    review.result = extra;
    review.status = 'completed';
    review.completedAt = Date.now();
    review.updatedAt = Date.now();
    await persist('✅ تم إنهاء المراجعة. النتيجة: ' + score + '/100.');
    return true;
  }

  if (command === '.نتيجة المراجعة' || command === '.ملخص المراجعة') {
    if (!review || (!admin && review.requestedBy !== sender && review.reviewer !== sender)) {
      await send('❌ المراجعة غير موجودة أو لا تملك صلاحية عرضها.'); return true;
    }
    await send('🧾 『 ' + (command === '.ملخص المراجعة' ? 'ملخص المراجعة' : 'نتيجة المراجعة') + ' 』\n' +
      'المعرّف: ' + review.id + '\nالعنوان: ' + review.title + '\nالحالة: ' + review.status +
      '\nالمراجع: ' + (review.reviewer || 'لم يُعيّن') +
      '\nالنتيجة: ' + (review.score ?? 'لم تُسجل') + '/100' +
      '\nالملخص: ' + (review.result || 'لم تُسجل نتيجة بعد.'));
    return true;
  }

  if (command === '.ملاحظات المراجعة') {
    if (!review || (!admin && review.requestedBy !== sender && review.reviewer !== sender)) {
      await send('❌ المراجعة غير موجودة أو لا تملك صلاحية عرضها.'); return true;
    }
    await send('📝 ملاحظات المراجعة ' + review.id + '\n' +
      (review.notes.length ? review.notes.map(note => '[' + note.id + '] ' + note.text + ' — ' + note.status).join('\n') : 'لا توجد ملاحظات.'));
    return true;
  }

  if (command === '.إضافة ملاحظة مراجعة') {
    if (!await needReviewer(review)) return true;
    if (!value) { await send('استخدم: .إضافة ملاحظة مراجعة REV-ID|نص الملاحظة'); return true; }
    const note = { id: makeId('NOTE'), text: value, by: sender, status: 'open', createdAt: Date.now() };
    review.notes.push(note);
    review.updatedAt = Date.now();
    await persist('📝 تمت إضافة الملاحظة. المعرّف: ' + note.id);
    return true;
  }

  if (command === '.إغلاق ملاحظة مراجعة') {
    if (!await needReviewer(review)) return true;
    const note = review.notes.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
    if (!note) { await send('الملاحظة غير موجودة ضمن هذه المراجعة.'); return true; }
    note.status = 'closed';
    note.closedAt = Date.now();
    await persist('✅ تم إغلاق الملاحظة.');
    return true;
  }

  if (command === '.قائمة الملاحظات المفتوحة') {
    const rows = db.sonQualityReviews.flatMap(item => item.notes
      .filter(note => note.status === 'open' && (admin || item.requestedBy === sender || item.reviewer === sender))
      .map(note => '[' + note.id + '] ' + item.title + ': ' + note.text));
    await send('📝 『 الملاحظات المفتوحة 』\n' + (rows.length ? rows.join('\n') : 'لا توجد ملاحظات مفتوحة.'));
    return true;
  }

  if (command === '.معايير الجودة') {
    await send('📏 『 معايير الجودة 』\n' + (db.sonQualityStandards.length
      ? db.sonQualityStandards.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name + ' — الوزن ' + item.weight).join('\n')
      : 'لا توجد معايير مسجلة.'));
    return true;
  }

  if (command === '.إضافة معيار جودة') {
    if (!admin) { await send('⛔ إدارة المعايير للمطور فقط.'); return true; }
    const [name, description, weightText] = split(args);
    const weight = Number(weightText || 1);
    if (!name || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
      await send('استخدم: .إضافة معيار جودة الاسم|الوصف|الوزن من 1 إلى 100'); return true;
    }
    const standard = { id: makeId('STD'), name, description: description || '', weight, createdAt: Date.now() };
    db.sonQualityStandards.push(standard);
    await persist('✅ تم إضافة معيار الجودة. المعرّف: ' + standard.id);
    return true;
  }

  if (command === '.تعديل معيار جودة') {
    if (!admin) { await send('⛔ إدارة المعايير للمطور فقط.'); return true; }
    const [standardId, name, description, weightText] = split(args);
    const standard = standardById(db, standardId);
    const weight = Number(weightText || standard?.weight);
    if (!standard || !name || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
      await send('استخدم: .تعديل معيار جودة STD-ID|الاسم|الوصف|الوزن'); return true;
    }
    standard.name = name;
    standard.description = description || '';
    standard.weight = weight;
    standard.updatedAt = Date.now();
    await persist('✏️ تم تعديل معيار الجودة.');
    return true;
  }

  if (command === '.حذف معيار جودة') {
    if (!admin) { await send('⛔ إدارة المعايير للمطور فقط.'); return true; }
    const standard = standardById(db, args);
    if (!standard) { await send('المعيار غير موجود.'); return true; }
    db.sonQualityStandards = db.sonQualityStandards.filter(item => item.id !== standard.id);
    await persist('🗑️ تم حذف معيار الجودة.');
    return true;
  }

  if (command === '.تقييم الجودة') {
    if (!await needReviewer(review)) return true;
    const [standardId, scoreText, note] = split(args.slice(reviewId.length).replace(/^\|/, ''));
    const standard = standardById(db, standardId);
    const score = Number(scoreText);
    if (!standard || !Number.isFinite(score) || score < 0 || score > 100) {
      await send('استخدم: .تقييم الجودة REV-ID|STD-ID|النتيجة 0-100|ملاحظة'); return true;
    }
    review.criterionScores ||= [];
    const existing = review.criterionScores.find(item => item.standardId === standard.id);
    const result = { standardId: standard.id, name: standard.name, score, note: note || '' };
    if (existing) Object.assign(existing, result); else review.criterionScores.push(result);
    await persist('📊 تم حفظ تقييم معيار ' + standard.name + ': ' + score + '/100.');
    return true;
  }

  if (command === '.تقرير الجودة') {
    const reviews = db.sonQualityReviews.filter(item => admin || item.requestedBy === sender || item.reviewer === sender);
    const completed = reviews.filter(item => ['completed', 'approved', 'rejected'].includes(item.status));
    const average = completed.length ? (completed.reduce((sum, item) => sum + Number(item.score || 0), 0) / completed.length).toFixed(1) : 'لا يوجد';
    const openNotes = reviews.reduce((sum, item) => sum + item.notes.filter(note => note.status === 'open').length, 0);
    await send('📊 تقرير الجودة\nإجمالي المراجعات: ' + reviews.length +
      '\nالمكتملة: ' + completed.length + '\nمتوسط النتائج: ' + average +
      '\nالملاحظات المفتوحة: ' + openNotes + '\nمعايير الجودة: ' + db.sonQualityStandards.length);
    return true;
  }

  if (command === '.جدولة مراجعة') {
    if (!admin) { await send('⛔ جدولة المراجعات للمطور فقط.'); return true; }
    const [title, intervalText, scope] = split(args);
    const intervalDays = Number(intervalText);
    if (!title || !Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) {
      await send('استخدم: .جدولة مراجعة العنوان|الفاصل بالأيام 1-365|النطاق'); return true;
    }
    const schedule = { id: makeId('QSCH'), title, intervalDays, scope: scope || '',
      nextAt: Date.now() + intervalDays * 86400000, createdBy: sender, active: true, createdAt: Date.now() };
    db.sonQualitySchedules.push(schedule);
    await persist('🗓️ تمت جدولة المراجعة الدورية. المعرّف: ' + schedule.id);
    return true;
  }

  if (command === '.مراجعة دورية') {
    const rows = db.sonQualitySchedules.filter(item => admin || item.createdBy === sender);
    await send('🔁 『 المراجعات الدورية 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.title + ' — كل ' + item.intervalDays + ' يوم — التالي: ' + new Date(item.nextAt).toLocaleString('ar-EG') + ' — ' + (item.active ? 'نشطة' : 'متوقفة')).join('\n')
      : 'لا توجد مراجعات دورية.'));
    return true;
  }

  if (command === '.إلغاء مراجعة مجدولة') {
    if (!admin) { await send('⛔ إلغاء الجدولة للمطور فقط.'); return true; }
    const schedule = scheduleById(db, args);
    if (!schedule) { await send('المراجعة المجدولة غير موجودة.'); return true; }
    schedule.active = false;
    schedule.cancelledAt = Date.now();
    await persist('تم إيقاف المراجعة الدورية ' + schedule.id + '.');
    return true;
  }

  if (command === '.اعتماد نتيجة' || command === '.رفض نتيجة') {
    if (!admin) { await send('⛔ اعتماد النتائج ورفضها للمطور فقط.'); return true; }
    if (!review || review.status !== 'completed') { await send('يجب إنهاء المراجعة قبل اعتماد نتيجتها أو رفضها.'); return true; }
    review.status = command === '.اعتماد نتيجة' ? 'approved' : 'rejected';
    review.decisionBy = sender;
    review.decisionAt = Date.now();
    if (command === '.رفض نتيجة') review.rejectionReason = value || '';
    await persist(command === '.اعتماد نتيجة' ? '✅ تم اعتماد نتيجة المراجعة.' : 'تم رفض نتيجة المراجعة.');
    return true;
  }

  if (command === '.طلب إعادة مراجعة') {
    if (!review || !value || (!admin && review.requestedBy !== sender)) {
      await send('استخدم: .طلب إعادة مراجعة REV-ID|سبب طلب الإعادة، لمراجعة تملكها.'); return true;
    }
    review.status = 're_review_requested';
    review.re_review_reason = value;
    review.updatedAt = Date.now();
    await persist('📩 تم تسجيل طلب إعادة المراجعة.');
    return true;
  }

  if (command === '.مقارنة المراجعات') {
    const [firstId, secondId] = split(args);
    const first = reviewById(db, firstId), second = reviewById(db, secondId);
    if (!first || !second || (!admin && [first, second].some(item => item.requestedBy !== sender && item.reviewer !== sender))) {
      await send('استخدم: .مقارنة المراجعات REV-ID-1|REV-ID-2 لمراجعتين يمكنك الوصول إليهما.'); return true;
    }
    await send('⚖️ مقارنة المراجعات\n' + first.title + ': ' + (first.score ?? 'لا توجد نتيجة') +
      '\n' + second.title + ': ' + (second.score ?? 'لا توجد نتيجة'));
    return true;
  }

  return false;
}
