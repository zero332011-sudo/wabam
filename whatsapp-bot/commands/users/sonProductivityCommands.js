import { randomBytes } from 'node:crypto';
import { getDB, getUser, saveDB } from '../../database/db.js';

export const SON_PRODUCTIVITY_COMMANDS = [
  '.قائمة اليوم', '.خطة اليوم', '.خطة الأسبوع', '.أهدافي', '.هدف جديد',
  '.تعديل هدف', '.حذف هدف', '.إنجاز هدف', '.أهدافي المكتملة', '.أهدافي المتأخرة',
  '.ترتيب الأولويات', '.أولوية اليوم', '.مراجعة اليوم', '.مراجعة الأسبوع',
  '.سجل الإنتاجية', '.مؤشر الإنجاز', '.جلسة تركيز', '.بدء التركيز',
  '.إنهاء التركيز', '.استراحة', '.جدول الاستراحات', '.مهمة عاجلة',
  '.تأجيل مهمة', '.تكرار مهمة', '.أرشيف المهام'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 500);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + randomBytes(3).toString('hex').toUpperCase();
const commandOf = text => [...SON_PRODUCTIVITY_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const normalizeDigits = value => String(value || '')
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const parseDate = value => {
  if (!value) return null;
  const raw = normalizeDigits(value);
  let match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let year, month, day;
  if (match) [, year, month, day] = match.map(Number);
  else {
    match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (match) [, day, month, year] = match.map(Number);
  }
  if (!match) return null;
  const date = new Date(year, month - 1, day, 23, 59, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date.getTime();
};
const parseDays = value => {
  const days = Number(normalizeDigits(value));
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : NaN;
};
const ensureProductivity = user => {
  user.sonProductivity ||= {};
  const data = user.sonProductivity;
  data.goals = Array.isArray(data.goals) ? data.goals : [];
  data.log = Array.isArray(data.log) ? data.log : [];
  data.breaks = Array.isArray(data.breaks) ? data.breaks : [];
  data.totalFocusMinutes = Math.max(0, Number(data.totalFocusMinutes) || 0);
  data.focusPlan ||= { minutes: 25, label: 'تركيز عام' };
  return data;
};
const goalBy = (data, id) => data.goals.find(item => item.id.toLowerCase() === String(id || '').toLowerCase());
const priorityLabel = value => ({ urgent: 'عاجلة', high: 'مرتفعة', normal: 'عادية', low: 'منخفضة' }[value] || 'عادية');
const priorityValue = value => ({ 'عاجلة': 'urgent', 'مرتفع': 'high', 'مرتفعة': 'high', 'عادي': 'normal', 'عادية': 'normal', 'منخفض': 'low', 'منخفضة': 'low' }[value] || '');
const statusLabel = value => ({ open: 'مفتوح', completed: 'مكتمل', deleted: 'محذوف' }[value] || value);
const dateLabel = value => value ? new Date(value).toLocaleDateString('ar-EG') : 'دون موعد';
const log = (data, sender, action, goalId = null) => {
  data.log.push({ id: makeId('log'), sender, action, goalId, at: Date.now() });
  if (data.log.length > 300) data.log.splice(0, data.log.length - 300);
};
const sortGoals = goals => [...goals].sort((a, b) =>
  ({ urgent: 0, high: 1, normal: 2, low: 3 }[a.priority] ?? 2) -
  ({ urgent: 0, high: 1, normal: 2, low: 3 }[b.priority] ?? 2) ||
  (a.dueAt || Number.MAX_SAFE_INTEGER) - (b.dueAt || Number.MAX_SAFE_INTEGER));
const formatGoal = item => '[' + item.id + '] ' + item.title + ' — ' + priorityLabel(item.priority) +
  ' — ' + dateLabel(item.dueAt) + ' — ' + statusLabel(item.status);
const addDays = (timestamp, interval) => {
  const date = new Date(timestamp || Date.now());
  if (interval === 'daily') date.setDate(date.getDate() + 1);
  else if (interval === 'weekly') date.setDate(date.getDate() + 7);
  else if (interval === 'monthly') date.setMonth(date.getMonth() + 1);
  return date.getTime();
};

export async function sonProductivityCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  const data = ensureProductivity(user);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const active = () => data.goals.filter(item => item.status === 'open');
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const todayEnd = todayStart.getTime() + 86400000;
  const todayGoals = () => active().filter(item => !item.dueAt || item.dueAt < todayEnd);
  const formatList = items => items.length ? items.map((item, index) => (index + 1) + '. ' + formatGoal(item)).join('\n') : 'لا توجد عناصر مطابقة.';

  if (command === '.أهدافي' || command === '.قائمة اليوم' || command === '.خطة اليوم' ||
      command === '.خطة الأسبوع' || command === '.ترتيب الأولويات' || command === '.أهدافي المكتملة' ||
      command === '.أهدافي المتأخرة' || command === '.أرشيف المهام') {
    let items = [];
    let title = command.slice(1);
    if (command === '.أهدافي') items = active();
    else if (command === '.قائمة اليوم') items = todayGoals();
    else if (command === '.خطة اليوم') items = sortGoals(todayGoals()).slice(0, 5);
    else if (command === '.خطة الأسبوع') items = active().filter(item => !item.dueAt || item.dueAt < Date.now() + 7 * 86400000);
    else if (command === '.ترتيب الأولويات') items = sortGoals(active());
    else if (command === '.أهدافي المكتملة') items = data.goals.filter(item => item.status === 'completed' || Number(item.completedCount || 0) > 0);
    else if (command === '.أهدافي المتأخرة') items = active().filter(item => item.dueAt && item.dueAt < todayStart.getTime());
    else items = data.goals.filter(item => ['completed', 'deleted'].includes(item.status));
    await send('📋 『 ' + title + ' 』\n' + formatList(command === '.أهدافي' || command === '.قائمة اليوم' ||
      command === '.خطة الأسبوع' || command === '.أهدافي المكتملة' || command === '.أهدافي المتأخرة' || command === '.أرشيف المهام'
      ? items : sortGoals(items)));
    return true;
  }

  if (command === '.هدف جديد' || command === '.مهمة عاجلة') {
    const [title, dateText, priorityText] = split(args);
    const actualTitle = command === '.مهمة عاجلة' ? args : title;
    if (!actualTitle) { await send('اكتب عنوان الهدف بعد الأمر.'); return true; }
    const dueAt = command === '.مهمة عاجلة' ? todayEnd - 1000 : (dateText ? parseDate(dateText) : null);
    if (command === '.هدف جديد' && dateText && !dueAt) { await send('التاريخ غير صالح. استخدم YYYY-MM-DD أو DD/MM/YYYY.'); return true; }
    const priority = command === '.مهمة عاجلة' ? 'urgent' : (priorityValue(priorityText) || 'normal');
    if (priorityText && !priorityValue(priorityText)) { await send('الأولوية: عاجلة أو مرتفعة أو عادية أو منخفضة.'); return true; }
    const item = { id: makeId('goal'), title: actualTitle, status: 'open', priority,
      dueAt, createdAt: Date.now(), completedAt: null, repeatInterval: null, completedCount: 0 };
    data.goals.push(item);
    log(data, sender, 'create', item.id);
    await persist('✅ تمت إضافة الهدف «' + actualTitle + '». رقمه: ' + item.id);
    return true;
  }

  if (command === '.تعديل هدف') {
    const [id, title, dateText, priorityText] = split(args);
    const item = goalBy(data, id);
    if (!item || item.status === 'deleted') { await send('❌ الهدف غير موجود.'); return true; }
    if (!title) { await send('الصيغة: .تعديل هدف رقم_الهدف | العنوان | التاريخ | الأولوية'); return true; }
    if (dateText && !parseDate(dateText)) { await send('التاريخ غير صالح.'); return true; }
    const priority = priorityValue(priorityText);
    if (priorityText && !priority) { await send('الأولوية: عاجلة أو مرتفعة أو عادية أو منخفضة.'); return true; }
    item.title = title;
    if (dateText) item.dueAt = parseDate(dateText);
    if (priority) item.priority = priority;
    item.updatedAt = Date.now();
    log(data, sender, 'update', item.id);
    await persist('✏️ تم تعديل الهدف.');
    return true;
  }

  if (command === '.حذف هدف' || command === '.إنجاز هدف') {
    const item = goalBy(data, args);
    if (!item || item.status !== 'open') { await send('❌ الهدف غير موجود أو ليس مفتوحًا.'); return true; }
    if (command === '.حذف هدف') {
      item.status = 'deleted';
      item.deletedAt = Date.now();
      log(data, sender, 'delete', item.id);
      await persist('🗑️ تم نقل الهدف إلى الأرشيف.');
      return true;
    }
    item.completedCount = Number(item.completedCount || 0) + 1;
    item.lastCompletedAt = Date.now();
    if (item.repeatInterval) {
      item.dueAt = addDays(Math.max(item.dueAt || Date.now(), Date.now()), item.repeatInterval);
      item.status = 'open';
      item.completedAt = null;
      log(data, sender, 'repeat-complete', item.id);
      await persist('🔁 تم تسجيل الإنجاز وتجديد الهدف المتكرر. الموعد التالي: ' + dateLabel(item.dueAt));
    } else {
      item.status = 'completed';
      item.completedAt = Date.now();
      log(data, sender, 'complete', item.id);
      await persist('🎉 تم إنجاز الهدف «' + item.title + '».');
    }
    return true;
  }

  if (command === '.أولوية اليوم') {
    if (!args) {
      await send('⭐ 『 أولويات اليوم 』\n' + formatList(sortGoals(todayGoals())));
      return true;
    }
    const item = goalBy(data, args);
    if (!item || item.status !== 'open') { await send('اكتب رقم هدف مفتوح لتحديده كأولوية اليوم.'); return true; }
    item.priority = 'urgent';
    item.dueAt = todayEnd - 1000;
    log(data, sender, 'today-priority', item.id);
    await persist('⭐ تم وضع الهدف ضمن أولويات اليوم.');
    return true;
  }

  if (command === '.مراجعة اليوم' || command === '.مراجعة الأسبوع' || command === '.مؤشر الإنجاز') {
    const since = command === '.مراجعة اليوم' ? todayStart.getTime() :
      command === '.مراجعة الأسبوع' ? Date.now() - 7 * 86400000 : 0;
    const completed = data.goals.filter(item => Math.max(item.completedAt || 0, item.lastCompletedAt || 0) >= since);
    const total = data.goals.filter(item => item.status !== 'deleted').length;
    const done = data.goals.filter(item => item.status === 'completed' || Number(item.completedCount || 0) > 0).length;
    const percent = total ? Math.round(done / total * 100) : 0;
    await send((command === '.مؤشر الإنجاز' ? '📈 『 مؤشر الإنجاز 』' : '🧭 『 ' + command.slice(1) + ' 』') +
      '\nالأهداف المكتملة في الفترة: ' + completed.length +
      '\nالأهداف المفتوحة: ' + active().length +
      '\nإجمالي الأهداف غير المحذوفة: ' + total +
      '\nنسبة الإنجاز التراكمية: ' + percent + '%' +
      '\nوقت التركيز المسجل: ' + data.totalFocusMinutes + ' دقيقة');
    return true;
  }

  if (command === '.سجل الإنتاجية') {
    const rows = data.log.slice(-30).reverse();
    await send('📜 『 سجل الإنتاجية 』\n' + (rows.length ? rows.map((row, index) =>
      (index + 1) + '. ' + row.action + (row.goalId ? ' — ' + row.goalId : '') +
      ' — ' + new Date(row.at).toLocaleString('ar-EG')).join('\n') : 'السجل فارغ.'));
    return true;
  }

  if (command === '.جلسة تركيز') {
    const [minutesText, label] = split(args);
    const minutes = minutesText ? Number(normalizeDigits(minutesText)) : 25;
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 180) {
      await send('الصيغة: .جلسة تركيز 25 | اسم المهمة. المدة من 5 إلى 180 دقيقة.'); return true;
    }
    data.focusPlan = { minutes, label: label || 'تركيز عام', updatedAt: Date.now() };
    await persist('🎯 تم إعداد جلسة تركيز لمدة ' + minutes + ' دقيقة: ' + data.focusPlan.label +
      '. استخدم .بدء التركيز لبدئها.');
    return true;
  }

  if (command === '.بدء التركيز') {
    if (data.activeFocus) { await send('⏱️ توجد جلسة تركيز نشطة بالفعل.'); return true; }
    data.activeFocus = { startedAt: Date.now(), plannedMinutes: data.focusPlan.minutes,
      label: data.focusPlan.label || 'تركيز عام' };
    log(data, sender, 'focus-start');
    await persist('▶️ بدأت جلسة التركيز: ' + data.activeFocus.label +
      '\nالمدة المخططة: ' + data.activeFocus.plannedMinutes + ' دقيقة.');
    return true;
  }

  if (command === '.إنهاء التركيز') {
    if (!data.activeFocus) { await send('ℹ️ لا توجد جلسة تركيز نشطة.'); return true; }
    const active = data.activeFocus;
    const minutes = Math.max(1, Math.round((Date.now() - active.startedAt) / 60000));
    data.totalFocusMinutes += minutes;
    data.focusSessions ||= [];
    data.focusSessions.push({ ...active, endedAt: Date.now(), minutes });
    data.activeFocus = null;
    log(data, sender, 'focus-end');
    await persist('✅ انتهت جلسة التركيز «' + active.label + '». المدة: ' + minutes + ' دقيقة.');
    return true;
  }

  if (command === '.استراحة') {
    const minutes = args ? Number(normalizeDigits(args)) : 5;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) { await send('مدة الاستراحة من 1 إلى 120 دقيقة.'); return true; }
    data.breaks.push({ minutes, at: Date.now() });
    if (data.breaks.length > 100) data.breaks.shift();
    log(data, sender, 'break', null);
    await persist('☕ تم تسجيل استراحة لمدة ' + minutes + ' دقيقة. خذ وقتك ثم عد عندما تكون مستعدًا.');
    return true;
  }

  if (command === '.جدول الاستراحات') {
    const rows = data.breaks.slice(-10).reverse();
    await send('☕ 『 جدول الاستراحات 』\nاقتراح اختياري: 25 دقيقة تركيز ثم 5 دقائق استراحة.\n' +
      (rows.length ? rows.map((item, index) => (index + 1) + '. ' + item.minutes + ' دقيقة — ' +
        new Date(item.at).toLocaleString('ar-EG')).join('\n') : 'لم تسجل استراحات بعد.'));
    return true;
  }

  if (command === '.تأجيل مهمة') {
    const [id, daysText] = split(args);
    const item = goalBy(data, id);
    const days = parseDays(daysText);
    if (!item || item.status !== 'open' || !days) {
      await send('الصيغة: .تأجيل مهمة رقم_الهدف | عدد الأيام (1–3650)'); return true;
    }
    item.dueAt = addDays(item.dueAt || Date.now(), 'daily');
    item.dueAt = addDays(item.dueAt, days - 1);
    item.updatedAt = Date.now();
    log(data, sender, 'postpone-' + days, item.id);
    await persist('📅 تم تأجيل الهدف ' + days + ' يومًا. الموعد الجديد: ' + dateLabel(item.dueAt));
    return true;
  }

  if (command === '.تكرار مهمة') {
    const [id, intervalText] = split(args);
    const item = goalBy(data, id);
    const interval = ({ 'يومي': 'daily', 'أسبوعي': 'weekly', 'شهري': 'monthly' }[intervalText]);
    if (!item || item.status !== 'open' || !interval) {
      await send('الصيغة: .تكرار مهمة رقم_الهدف | يومي أو أسبوعي أو شهري'); return true;
    }
    item.repeatInterval = interval;
    item.updatedAt = Date.now();
    log(data, sender, 'repeat-' + interval, item.id);
    await persist('🔁 تم ضبط تكرار الهدف ' + intervalText + '. عند إنجازه سيُنشأ موعده التالي تلقائيًا.');
    return true;
  }

  return false;
}
