import { randomBytes } from 'node:crypto';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { buildGroupReportText, nextReportAt } from '../stats/sonReportCommands.js';

export const SON_SCHEDULE_COMMANDS = [
  '.جدولي', '.موعد جديد', '.مواعيدي', '.تعديل موعد', '.حذف موعد',
  '.تأكيد موعد', '.إلغاء موعد', '.تذكير جديد', '.تذكيراتي', '.تعديل تذكير',
  '.حذف تذكير', '.تذكير متكرر', '.إيقاف تذكير', '.استئناف تذكير',
  '.مؤقت', '.إيقاف المؤقت', '.منبه', '.منبهاتي', '.تعديل منبه',
  '.حذف منبه', '.جدولة رسالة', '.رسائلي المجدولة', '.تعديل رسالة مجدولة',
  '.حذف رسالة مجدولة', '.تقويم'
];

const clean = value => String(value || '').trim().slice(0, 700);
const makeId = prefix => prefix + '-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
const commandOf = text => [...SON_SCHEDULE_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const splitParts = value => String(value || '').split('|').map(part => clean(part));
const dateValue = value => {
  const parsed = new Date(String(value || '').trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
};
const dateText = value => value ? new Date(value).toLocaleString('ar-EG') : 'غير محدد';
const currentInstance = sock => String(process.env.INSTANCE_NUMBER || sock.user?.id || 'default');

export function parseTimerDuration(value) {
  const raw = String(value || '').trim().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(s|sec|ثانية|ث|m|min|دقيقة|د|h|hr|ساعة|س)?$/i);
  if (!match) throw new Error('اكتب مدة مثل 30 أو 30s أو 5m أو 1h.');
  const amount = Number(match[1]);
  const unit = String(match[2] || 's').toLowerCase();
  const multiplier = ['m', 'min', 'د', 'دقيقة'].includes(unit) ? 60 :
    ['h', 'hr', 'س', 'ساعة'].includes(unit) ? 3600 : 1;
  const seconds = Math.round(amount * multiplier);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 7 * 86400) throw new Error('مدة المؤقت يجب أن تكون بين ثانية و7 أيام.');
  return seconds;
}

export function nextDailyAt(time, after = Date.now()) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error('استخدم وقتًا بصيغة HH:MM مثل 07:30.');
  const hour = Number(match[1]), minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error('الوقت غير صالح.');
  const next = new Date(after);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= after) next.setDate(next.getDate() + 1);
  return next.getTime();
}

const ensureSchedule = user => {
  user.schedule ||= {};
  const schedule = user.schedule;
  schedule.appointments = Array.isArray(schedule.appointments) ? schedule.appointments : [];
  schedule.reminders = Array.isArray(schedule.reminders) ? schedule.reminders : [];
  schedule.alarms = Array.isArray(schedule.alarms) ? schedule.alarms : [];
  schedule.scheduledMessages = Array.isArray(schedule.scheduledMessages) ? schedule.scheduledMessages : [];
  return schedule;
};
const findItem = (items, value) => items.find(item => item.id === value || item.title?.toLocaleLowerCase() === String(value || '').toLocaleLowerCase());
const list = (items, render, empty) => items.length ? items.map((item, i) => (i + 1) + '. ' + render(item)).join('\n') : empty;
const addEntry = (base, title, dueAt, chatJid, instanceId) => ({
  id: makeId(base), title, dueAt, chatJid, instanceId, createdAt: Date.now(), sentAt: null
});

export async function sonScheduleCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  const schedule = ensureSchedule(user);
  const instanceId = currentInstance(sock);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const appointmentBy = value => findItem(schedule.appointments, value);
  const reminderBy = value => findItem(schedule.reminders, value);
  const alarmBy = value => findItem(schedule.alarms, value);
  const messageBy = value => findItem(schedule.scheduledMessages, value);

  if (command === '.موعد جديد') {
    const [title, rawDate] = splitParts(args);
    const dueAt = dateValue(rawDate);
    if (!title || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .موعد جديد عنوان الموعد | 2027-01-15 18:00'); return true; }
    const item = addEntry('appt', title, dueAt, jid, instanceId);
    item.status = 'pending';
    schedule.appointments.push(item);
    await persist('📅 تم تسجيل الموعد «' + title + '». رقمه: ' + item.id);
    return true;
  }

  if (command === '.مواعيدي') {
    const items = schedule.appointments.filter(item => item.status !== 'cancelled').sort((a, b) => a.dueAt - b.dueAt);
    await send('📅 『 مواعيدي 』\n' + list(items, item =>
      '[' + item.id + '] ' + item.title + ' — ' + dateText(item.dueAt) + ' — ' + (item.status === 'confirmed' ? 'مؤكد' : 'بانتظار التأكيد'),
      'لا توجد مواعيد مسجلة.'));
    return true;
  }

  if (command === '.تعديل موعد') {
    const [key, second, third] = splitParts(args);
    const item = appointmentBy(key);
    if (!item) { await send('❌ الموعد غير موجود.'); return true; }
    const date = third || second;
    const dueAt = dateValue(date);
    if (!dueAt || dueAt <= Date.now()) { await send('الصيغة: .تعديل موعد رقم الموعد | عنوان جديد | تاريخ جديد'); return true; }
    if (third) item.title = second || item.title;
    item.dueAt = dueAt; item.sentAt = null; item.status = 'pending';
    await persist('✏️ تم تحديث الموعد «' + item.title + '» إلى ' + dateText(dueAt) + '.');
    return true;
  }

  if (command === '.حذف موعد' || command === '.تأكيد موعد' || command === '.إلغاء موعد') {
    if (!args) { await send('اكتب رقم الموعد. استخدم .مواعيدي لعرض الأرقام.'); return true; }
    const item = appointmentBy(args);
    if (!item) { await send('❌ الموعد غير موجود.'); return true; }
    if (command === '.حذف موعد') schedule.appointments = schedule.appointments.filter(value => value.id !== item.id);
    else item.status = command === '.تأكيد موعد' ? 'confirmed' : 'cancelled';
    await persist(command === '.حذف موعد' ? '🗑️ تم حذف الموعد.' : command === '.تأكيد موعد' ? '✅ تم تأكيد الموعد «' + item.title + '».' : '🚫 تم إلغاء الموعد «' + item.title + '».');
    return true;
  }

  if (command === '.تذكير جديد') {
    const [title, rawDate] = splitParts(args);
    const dueAt = dateValue(rawDate);
    if (!title || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .تذكير جديد نص التذكير | 2027-01-15 18:00'); return true; }
    schedule.reminders.push({ ...addEntry('rem', title, dueAt, jid, instanceId), active: true, repeat: null });
    await persist('🔔 تم إنشاء التذكير «' + title + '». رقمه: ' + schedule.reminders.at(-1).id);
    return true;
  }

  if (command === '.تذكير متكرر') {
    const [title, time] = splitParts(args);
    if (!title || !time) { await send('الصيغة: .تذكير متكرر نص التذكير | HH:MM (يتكرر يوميًا)'); return true; }
    let dueAt;
    try { dueAt = nextDailyAt(time); } catch (error) { await send('⚠️ ' + error.message); return true; }
    const item = { ...addEntry('rem', title, dueAt, jid, instanceId), active: true, repeat: 'daily', repeatTime: time };
    schedule.reminders.push(item);
    await persist('🔁 تم إنشاء تذكير يومي «' + title + '» عند ' + time + '. رقمه: ' + item.id);
    return true;
  }

  if (command === '.تذكيراتي') {
    const items = schedule.reminders.sort((a, b) => a.dueAt - b.dueAt);
    await send('🔔 『 تذكيراتي 』\n' + list(items, item =>
      '[' + item.id + '] ' + item.title + ' — ' + dateText(item.dueAt) +
      (item.repeat === 'daily' ? ' — يومي' : '') + ' — ' + (item.active ? 'نشط' : 'متوقف'),
      'لا توجد تذكيرات.'));
    return true;
  }

  if (command === '.تعديل تذكير') {
    const [key, second, third] = splitParts(args);
    const item = reminderBy(key);
    if (!item) { await send('❌ التذكير غير موجود.'); return true; }
    const date = third || second;
    const dueAt = dateValue(date);
    if (!dueAt || dueAt <= Date.now()) { await send('الصيغة: .تعديل تذكير الرقم | النص الجديد | التاريخ الجديد'); return true; }
    if (third) item.title = second || item.title;
    item.dueAt = dueAt; item.sentAt = null; item.active = true; item.repeat = null;
    await persist('✏️ تم تحديث التذكير «' + item.title + '».');
    return true;
  }

  if (command === '.حذف تذكير' || command === '.إيقاف تذكير' || command === '.استئناف تذكير') {
    if (!args) { await send('اكتب رقم التذكير. استخدم .تذكيراتي لعرض الأرقام.'); return true; }
    const item = reminderBy(args);
    if (!item) { await send('❌ التذكير غير موجود.'); return true; }
    if (command === '.حذف تذكير') schedule.reminders = schedule.reminders.filter(value => value.id !== item.id);
    else if (command === '.إيقاف تذكير') item.active = false;
    else {
      item.active = true; item.sentAt = null;
      if (item.repeat === 'daily') item.dueAt = nextDailyAt(item.repeatTime);
      else if (item.dueAt <= Date.now()) item.dueAt = Date.now() + 60_000;
    }
    await persist(command === '.حذف تذكير' ? '🗑️ تم حذف التذكير.' : command === '.إيقاف تذكير' ? '⏸️ تم إيقاف التذكير.' : '▶️ تم استئناف التذكير.');
    return true;
  }

  if (command === '.مؤقت') {
    if (schedule.activeTimer) {
      const remaining = Math.max(0, Math.ceil((schedule.activeTimer.dueAt - Date.now()) / 1000));
      await send('⏳ لديك مؤقت نشط بالفعل. المتبقي: ' + remaining + ' ثانية. أوقفه أولًا باستخدام .إيقاف المؤقت.');
      return true;
    }
    if (!args) { await send('الصيغة: .مؤقت 30s أو .مؤقت 5m أو .مؤقت 1h'); return true; }
    let seconds;
    try { seconds = parseTimerDuration(args); } catch (error) { await send('⚠️ ' + error.message); return true; }
    schedule.activeTimer = { id: makeId('timer'), dueAt: Date.now() + seconds * 1000, chatJid: jid, instanceId, createdAt: Date.now() };
    await persist('⏳ بدأ المؤقت لمدة ' + seconds + ' ثانية. رقمه: ' + schedule.activeTimer.id);
    return true;
  }

  if (command === '.إيقاف المؤقت') {
    if (!schedule.activeTimer) { await send('ℹ️ لا يوجد مؤقت نشط.'); return true; }
    schedule.activeTimer = null;
    await persist('⏹️ تم إيقاف المؤقت.');
    return true;
  }

  if (command === '.منبه') {
    const [title, rawDate] = splitParts(args);
    const dueAt = dateValue(rawDate);
    if (!title || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .منبه اسم المنبه | 2027-01-15 07:00'); return true; }
    schedule.alarms.push(addEntry('alarm', title, dueAt, jid, instanceId));
    await persist('⏰ تم ضبط المنبه «' + title + '». رقمه: ' + schedule.alarms.at(-1).id);
    return true;
  }

  if (command === '.منبهاتي') {
    await send('⏰ 『 منبهاتي 』\n' + list([...schedule.alarms].sort((a, b) => a.dueAt - b.dueAt), item =>
      '[' + item.id + '] ' + item.title + ' — ' + dateText(item.dueAt) + (item.sentAt ? ' — تم التنبيه' : ' — ينتظر'),
      'لا توجد منبهات.'));
    return true;
  }

  if (command === '.تعديل منبه') {
    const [key, title, rawDate] = splitParts(args);
    const item = alarmBy(key);
    const dueAt = dateValue(rawDate);
    if (!item || !title || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .تعديل منبه الرقم | الاسم الجديد | التاريخ الجديد'); return true; }
    item.title = title; item.dueAt = dueAt; item.sentAt = null;
    await persist('✏️ تم تحديث المنبه «' + title + '».');
    return true;
  }

  if (command === '.حذف منبه') {
    const item = alarmBy(args);
    if (!item) { await send('❌ المنبه غير موجود.'); return true; }
    schedule.alarms = schedule.alarms.filter(value => value.id !== item.id);
    await persist('🗑️ تم حذف المنبه «' + item.title + '».');
    return true;
  }

  if (command === '.جدولة رسالة') {
    if (jid.endsWith('@g.us')) {
      let isAdmin = false;
      try {
        const metadata = await sock.groupMetadata(jid);
        const participant = (metadata.participants || []).find(item =>
          [item.id, item.jid, item.lid].filter(Boolean).some(value =>
            String(value) === String(sender) ||
            String(value).split('@')[0].split(':')[0] === String(sender).split('@')[0].split(':')[0]));
        isAdmin = participant?.admin === 'admin' || participant?.admin === 'superadmin';
      } catch { isAdmin = false; }
      if (!isAdmin) {
        await send('⛔ جدولة الرسائل داخل المجموعات متاحة للمشرفين فقط.');
        return true;
      }
    }
    const separator = args.indexOf('|');
    const body = separator >= 0 ? clean(args.slice(0, separator)) : '';
    const dueAt = separator >= 0 ? dateValue(args.slice(separator + 1)) : null;
    if (!body || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .جدولة رسالة نص الرسالة | 2027-01-15 18:00'); return true; }
    schedule.scheduledMessages.push(addEntry('msg', body, dueAt, jid, instanceId));
    await persist('📨 تمت جدولة الرسالة. رقمها: ' + schedule.scheduledMessages.at(-1).id);
    return true;
  }

  if (command === '.رسائلي المجدولة') {
    await send('📨 『 رسائلي المجدولة 』\n' + list([...schedule.scheduledMessages].sort((a, b) => a.dueAt - b.dueAt), item =>
      '[' + item.id + '] ' + item.title.slice(0, 90) + ' — ' + dateText(item.dueAt) + (item.sentAt ? ' — أُرسلت' : ' — تنتظر الإرسال'),
      'لا توجد رسائل مجدولة.'));
    return true;
  }

  if (command === '.تعديل رسالة مجدولة') {
    const separator = args.indexOf('|');
    const key = separator >= 0 ? clean(args.slice(0, separator)) : '';
    const [body, rawDate] = separator >= 0 ? splitParts(args.slice(separator + 1)) : [];
    const item = messageBy(key);
    const dueAt = dateValue(rawDate);
    if (!item || !body || !dueAt || dueAt <= Date.now()) { await send('الصيغة: .تعديل رسالة مجدولة الرقم | النص الجديد | التاريخ الجديد'); return true; }
    item.title = body; item.dueAt = dueAt; item.sentAt = null;
    await persist('✏️ تم تحديث الرسالة المجدولة.');
    return true;
  }

  if (command === '.حذف رسالة مجدولة') {
    const item = messageBy(args);
    if (!item) { await send('❌ الرسالة المجدولة غير موجودة.'); return true; }
    schedule.scheduledMessages = schedule.scheduledMessages.filter(value => value.id !== item.id);
    await persist('🗑️ تم حذف الرسالة المجدولة.');
    return true;
  }

  if (command === '.جدولي' || command === '.تقويم') {
    const start = command === '.تقويم' ? new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() : Date.now();
    const end = command === '.تقويم' ? new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).getTime() : Number.MAX_SAFE_INTEGER;
    const events = [
      ...schedule.appointments.filter(item => item.status !== 'cancelled').map(item => ({ ...item, kind: 'موعد' })),
      ...schedule.reminders.filter(item => item.active).map(item => ({ ...item, kind: item.repeat === 'daily' ? 'تذكير يومي' : 'تذكير' })),
      ...schedule.alarms.filter(item => !item.sentAt).map(item => ({ ...item, kind: 'منبه' })),
      ...schedule.scheduledMessages.filter(item => !item.sentAt).map(item => ({ ...item, kind: 'رسالة' }))
    ].filter(item => item.dueAt >= start && item.dueAt < end).sort((a, b) => a.dueAt - b.dueAt).slice(0, 30);
    await send((command === '.تقويم' ? '🗓️ 『 تقويم هذا الشهر 』' : '📋 『 جدولي القادم 』') + '\n' +
      list(events, item => dateText(item.dueAt) + ' — ' + item.kind + ': ' + item.title, 'لا توجد عناصر مجدولة في هذه الفترة.'));
    return true;
  }

  return false;
}

export async function dispatchDueScheduleItems(sock, now = Date.now()) {
  const db = getDB();
  const instanceId = currentInstance(sock);
  let changed = false;
  const dueMessages = [];
  const enqueue = (item, body, fallbackJid) => {
    const target = item?.chatJid || fallbackJid;
    if (!item || !target || !String(target).includes('@') || item.sentAt || !item.dueAt || item.dueAt > now || (item.instanceId && item.instanceId !== instanceId)) return false;
    dueMessages.push({ item, body, target });
    return true;
  };
  for (const [userJid, user] of Object.entries(db.users || {})) {
    const schedule = user?.schedule;
    if (!schedule) continue;
    for (const item of schedule.appointments || []) {
      if (item.status !== 'cancelled') enqueue(item, '📅 تذكير بموعدك: ' + item.title + '\n' + dateText(item.dueAt), userJid);
    }
    for (const item of schedule.reminders || []) {
      if (item.active) enqueue(item, '🔔 تذكير: ' + item.title + '\n' + dateText(item.dueAt), userJid);
    }
    for (const item of schedule.alarms || []) enqueue(item, '⏰ المنبه: ' + item.title, userJid);
    for (const item of schedule.scheduledMessages || []) enqueue(item, item.title, userJid);
    if (schedule.activeTimer) enqueue(schedule.activeTimer, '⏳ انتهى المؤقت الذي بدأته.', userJid);
  }
  const dueGroupReports = [];
  for (const [groupJid, group] of Object.entries(db.groups || {})) {
    const plan = group?.sonReportSchedule;
    if (!plan?.active || !plan.nextAt || plan.nextAt > now ||
        (plan.instanceId && plan.instanceId !== instanceId)) continue;
    const days = plan.frequency === 'daily' ? 1 : plan.frequency === 'monthly' ? 30 : 7;
    dueGroupReports.push({ groupJid, group, plan, days });
  }
  for (const entry of dueMessages) {
    try {
      await sock.sendMessage(entry.target, { text: entry.body });
      entry.item.sentAt = now;
      if (entry.item.announcementId && entry.item.groupJid) {
        const announcement = db.groups?.[entry.item.groupJid]?.sonAnnouncements?.find(item => item.id === entry.item.announcementId);
        if (announcement) { announcement.status = 'published'; announcement.publishedAt = now; }
      }
      if (entry.item.repeat === 'daily' && entry.item.active) {
        entry.item.lastSentAt = now;
        entry.item.sentAt = null;
        entry.item.dueAt = nextDailyAt(entry.item.repeatTime, now + 1000);
      }
      changed = true;
      if (entry.item.id?.startsWith('timer-')) {
        for (const user of Object.values(db.users || {})) {
          if (user.schedule?.activeTimer?.id === entry.item.id) user.schedule.activeTimer = null;
        }
      }
    } catch (error) {
      console.warn('SON scheduled delivery failed:', entry.item.id, error?.message || error);
    }
  }
  for (const entry of dueGroupReports) {
    try {
      await sock.sendMessage(entry.groupJid, {
        text: buildGroupReportText(db, entry.groupJid, entry.days, now, 'تقرير دوري للمجموعة')
      });
      entry.plan.lastSentAt = now;
      entry.plan.nextAt = nextReportAt(entry.plan.frequency, entry.plan.time, now + 1000);
      changed = true;
    } catch (error) {
      entry.plan.nextAt = now + 60_000;
      changed = true;
      console.warn('SON scheduled group report failed:', entry.groupJid, error?.message || error);
    }
  }
  if (changed) saveDB(db);
  return dueMessages.length + dueGroupReports.length;
}

export function startSonScheduler(sock) {
  let running = false;
  const check = async () => {
    if (running) return;
    running = true;
    try { await dispatchDueScheduleItems(sock); }
    catch (error) { console.error('SON scheduler failed:', error?.message || error); }
    finally { running = false; }
  };
  const timer = setInterval(check, 15_000);
  timer.unref?.();
  check();
  return () => clearInterval(timer);
}
