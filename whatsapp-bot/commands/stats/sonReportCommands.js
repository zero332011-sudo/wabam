import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';
import { isSonMentionAllowed } from '../users/sonUserPreferenceCommands.js';

export const SON_REPORT_COMMANDS = [
  '.تقرير يومي', '.تقرير أسبوعي', '.تقرير شهري', '.تقرير مخصص', '.إنشاء تقرير',
  '.تقاريري', '.آخر تقرير', '.حذف تقرير', '.مقارنة التقارير', '.ملخص النشاط',
  '.ملخص الإدارة', '.ملخص الأعضاء', '.ملخص الرسائل', '.ملخص التنبيهات',
  '.إحصاء يومي', '.إحصاء أسبوعي', '.إحصاء شهري', '.رسم الإحصائيات',
  '.تصدير الإحصائيات', '.تصدير الأعضاء', '.تصدير السجلات', '.تنزيل التقرير',
  '.جدولة تقرير', '.إيقاف التقرير الدوري', '.سجل التقارير'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 500);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'report-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_REPORT_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const normalizeDigits = value => String(value || '')
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const ensureGroup = (db, jid) => {
  db.groups ||= {};
  db.groups[jid] ||= {};
  const group = db.groups[jid];
  group.sonReports = Array.isArray(group.sonReports) ? group.sonReports : [];
  group.sonReportLog = Array.isArray(group.sonReportLog) ? group.sonReportLog : [];
  return group;
};
const dateKey = (date, timeZone = process.env.TIMEZONE || 'Africa/Cairo') => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
};
const periodKeys = (days, now = Date.now()) => Array.from({ length: days }, (_, index) =>
  dateKey(new Date(now - (days - index - 1) * 86400000)));
const getStats = (db, jid, days = 7, now = Date.now()) => {
  const stats = db.messageStats?.[jid] || {};
  const keys = periodKeys(days, now);
  const daily = stats.daily || {};
  const rows = keys.map(date => ({ date, total: number(daily[date]?.total) }));
  const messages = rows.reduce((sum, row) => sum + row.total, 0);
  const members = Object.entries(stats.members || {}).map(([user, count]) => [user, number(count)])
    .filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]);
  return { stats, rows, messages, members, activeMembers: members.length };
};
const reportTitle = days => days === 1 ? 'يومي' : days === 7 ? 'أسبوعي' : days === 30 ? 'شهري' : 'آخر ' + days + ' يوم';
export function buildGroupReportText(db, jid, days = 7, now = Date.now(), subject = 'تقرير نشاط المجموعة') {
  const stats = getStats(db, jid, days, now);
  const top = stats.members.slice(0, 5).map(([user, count], index) =>
    (index + 1) + '. ' + (isSonMentionAllowed(db, user) ? mention(user) : 'عضو لا يرغب بالمنشن') +
    ' — ' + count.toLocaleString('en-US') + ' رسالة');
  return [
    '📊 『 ' + subject + ' 』',
    'الفترة: ' + reportTitle(days),
    'إجمالي الرسائل المسجلة: ' + stats.messages.toLocaleString('en-US'),
    'الأعضاء ذوو النشاط المسجل: ' + stats.activeMembers,
    '',
    '🏆 أعلى المتفاعلين:',
    ...(top.length ? top : ['لا توجد بيانات نشاط مسجلة.']),
    '',
    '📅 التوزيع اليومي:',
    ...stats.rows.map(row => row.date + ' — ' + row.total.toLocaleString('en-US') + ' رسالة')
  ].join('\n');
}

export function nextReportAt(frequency, time, after = Date.now()) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) throw new Error('استخدم وقتًا بصيغة HH:MM مثل 08:30.');
  const hour = Number(match[1]), minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error('الوقت غير صالح.');
  const next = new Date(after);
  next.setHours(hour, minute, 0, 0);
  if (frequency === 'daily') {
    if (next.getTime() <= after) next.setDate(next.getDate() + 1);
  } else if (frequency === 'weekly') {
    let daysUntilMonday = (8 - next.getDay()) % 7;
    if (next.getTime() <= after && daysUntilMonday === 0) daysUntilMonday = 7;
    next.setDate(next.getDate() + daysUntilMonday);
  } else if (frequency === 'monthly') {
    if (next.getTime() <= after) {
      const day = next.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + 1);
      const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      next.setDate(Math.min(day, lastDay));
    }
  } else {
    throw new Error('نوع التقرير يجب أن يكون يومي أو أسبوعي أو شهري.');
  }
  return next.getTime();
}

async function isGroupAdmin(sock, jid, sender) {
  if (isDeveloper(sender)) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value => sameUser(value, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}
const log = (group, sender, action, reportId = null) => {
  group.sonReportLog.push({ id: makeId(), sender, action, reportId, at: Date.now() });
  if (group.sonReportLog.length > 500) group.sonReportLog.splice(0, group.sonReportLog.length - 500);
};
const formatReportList = items => items.map((item, index) =>
  (index + 1) + '. [' + item.id + '] ' + item.title + ' — ' + reportTitle(item.days) +
  ' — ' + new Date(item.createdAt).toLocaleString('ar-EG')).join('\n');
const createSnapshot = (db, jid, group, sender, title, days) => {
  const stats = getStats(db, jid, days);
  const report = {
    id: makeId(), title, days, createdBy: sender, createdAt: Date.now(),
    messages: stats.messages, activeMembers: stats.activeMembers,
    daily: stats.rows, body: buildGroupReportText(db, jid, days, Date.now(), title)
  };
  group.sonReports.push(report);
  log(group, sender, 'create', report.id);
  return report;
};

export async function sonReportCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('📊 أوامر تقارير المجموعة تعمل داخل مجموعات واتساب.'); return true; }

  const db = getDB();
  const group = ensureGroup(db, jid);
  const admin = await isGroupAdmin(sock, jid, sender);
  const requireAdmin = async () => {
    if (admin) return true;
    await send('⛔ هذا الإجراء متاح لمشرفي المجموعة فقط.');
    return false;
  };
  const persist = async body => { saveDB(db); await send(body); };
  const stats7 = getStats(db, jid, 7);
  const metadata = async () => {
    try { return await sock.groupMetadata(jid); }
    catch { return null; }
  };
  const reportBy = key => group.sonReports.find(item =>
    item.id.toLowerCase() === String(key || '').toLowerCase());

  if (command === '.تقرير يومي' || command === '.تقرير أسبوعي' || command === '.تقرير شهري' || command === '.تقرير مخصص') {
    const days = command === '.تقرير يومي' ? 1 : command === '.تقرير أسبوعي' ? 7 :
      command === '.تقرير شهري' ? 30 : Number(normalizeDigits(args));
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      await send('اكتب عدد الأيام من 1 إلى 365. مثال: .تقرير مخصص 14'); return true;
    }
    await send(buildGroupReportText(db, jid, days));
    return true;
  }

  if (command === '.إنشاء تقرير') {
    const [title, rawDays] = split(args);
    const days = rawDays ? Number(normalizeDigits(rawDays)) : 7;
    if (!title || !Number.isInteger(days) || days < 1 || days > 365) {
      await send('الصيغة: .إنشاء تقرير عنوان التقرير | عدد الأيام (1–365)'); return true;
    }
    const report = createSnapshot(db, jid, group, sender, title, days);
    await persist('✅ تم إنشاء التقرير «' + title + '». رقمه: ' + report.id);
    return true;
  }

  if (command === '.تقاريري') {
    const items = group.sonReports.filter(item => sameUser(item.createdBy, sender));
    await send('📚 『 تقاريري 』\n' + (items.length ? formatReportList(items.slice(-20).reverse()) : 'لم تنشئ تقارير بعد.'));
    return true;
  }

  if (command === '.آخر تقرير') {
    const item = group.sonReports.at(-1);
    await send(item ? item.body : 'لا يوجد تقرير محفوظ بعد. استخدم .إنشاء تقرير.');
    return true;
  }

  if (command === '.مقارنة التقارير') {
    const [firstKey, secondKey] = split(args);
    const reports = group.sonReports;
    const first = firstKey ? reportBy(firstKey) : reports.at(-2);
    const second = secondKey ? reportBy(secondKey) : reports.at(-1);
    if (!first || !second || first === second) { await send('يلزم وجود تقريرين مختلفين. استخدم .تقاريري لعرض الأرقام.'); return true; }
    const diff = second.messages - first.messages;
    await send('📈 『 مقارنة التقارير 』\n' + first.title + ': ' + first.messages +
      ' رسالة\n' + second.title + ': ' + second.messages + ' رسالة\nالتغير: ' +
      (diff > 0 ? '+' : '') + diff + ' رسالة\nالأعضاء النشطون: ' + first.activeMembers + ' ← ' + second.activeMembers);
    return true;
  }

  if (command === '.حذف تقرير') {
    if (!args) { await send('اكتب رقم التقرير.'); return true; }
    const item = reportBy(args);
    if (!item) { await send('❌ التقرير غير موجود.'); return true; }
    if (!admin && !sameUser(item.createdBy, sender)) { await send('⛔ لا يمكنك حذف تقرير لا تملكه.'); return true; }
    group.sonReports = group.sonReports.filter(value => value.id !== item.id);
    log(group, sender, 'delete', item.id);
    await persist('🗑️ تم حذف التقرير.');
    return true;
  }

  if (command === '.ملخص النشاط') {
    await send(buildGroupReportText(db, jid, 7, Date.now(), 'ملخص النشاط'));
    return true;
  }

  if (command === '.ملخص الإدارة') {
    const keys = ['groupAuditLogs', 'adminLogs', 'moderationLogs'];
    const count = keys.reduce((sum, key) => sum + (Array.isArray(db[key]) ?
      db[key].filter(row => !row.group || row.group === jid).length : Array.isArray(db[key]?.[jid]) ? db[key][jid].length : 0), 0);
    await send('🛡️ 『 ملخص الإدارة 』\nالسجلات الإدارية المتاحة: ' + count +
      '\nتقارير محفوظة: ' + group.sonReports.length +
      '\nسياسات الوصول: ' + (group.sonMembership?.policies?.length || 0));
    return true;
  }

  if (command === '.ملخص الأعضاء') {
    const info = await metadata();
    if (!info) { await send('❌ تعذر قراءة قائمة أعضاء المجموعة.'); return true; }
    const admins = (info.participants || []).filter(item => ['admin', 'superadmin'].includes(item.admin)).length;
    await send('👥 『 ملخص الأعضاء 』\nالأعضاء الحاليون: ' + (info.participants || []).length +
      '\nالمشرفون: ' + admins + '\nأعضاء لديهم نشاط مسجل: ' + stats7.activeMembers);
    return true;
  }

  if (command === '.ملخص الرسائل' || command === '.إحصاء يومي' || command === '.إحصاء أسبوعي' || command === '.إحصاء شهري') {
    const days = command === '.إحصاء يومي' ? 1 : command === '.إحصاء أسبوعي' ? 7 :
      command === '.إحصاء شهري' ? 30 : 7;
    const stats = getStats(db, jid, days);
    await send('💬 『 ' + command.slice(1) + ' 』\nالفترة: ' + reportTitle(days) +
      '\nالرسائل: ' + stats.messages.toLocaleString('en-US') +
      '\nالأعضاء النشطون: ' + stats.activeMembers);
    return true;
  }

  if (command === '.ملخص التنبيهات') {
    const announcements = group.sonAnnouncements || [];
    const scheduled = announcements.filter(item => item.status === 'scheduled').length;
    const published = announcements.filter(item => item.status === 'published').length;
    const paused = announcements.filter(item => item.status === 'paused').length;
    await send('🔔 『 ملخص التنبيهات 』\nالإعلانات المجدولة: ' + scheduled +
      '\nالمنشورة: ' + published + '\nالمتوقفة: ' + paused +
      '\nجدولة التقارير الدورية: ' + (group.sonReportSchedule?.active ? 'مفعلة' : 'متوقفة'));
    return true;
  }

  if (command === '.رسم الإحصائيات') {
    const rows = stats7.rows;
    const max = Math.max(1, ...rows.map(row => row.total));
    await send('📊 『 رسم الرسائل لآخر 7 أيام 』\n' + rows.map(row =>
      row.date + ' ' + '█'.repeat(Math.min(20, Math.round(row.total / max * 20))) +
      ' ' + row.total.toLocaleString('en-US')).join('\n'));
    return true;
  }

  if (command === '.تصدير الإحصائيات' || command === '.تصدير الأعضاء' || command === '.تصدير السجلات' || command === '.تنزيل التقرير') {
    if (command !== '.تصدير الإحصائيات' && !await requireAdmin()) return true;
    let body = '';
    let fileName = 'son-report.txt';
    if (command === '.تصدير الإحصائيات') {
      body = buildGroupReportText(db, jid, 30, Date.now(), 'تصدير إحصائيات المجموعة');
      fileName = 'son-statistics.txt';
    } else if (command === '.تصدير الأعضاء') {
      const info = await metadata();
      if (!info) { await send('❌ تعذر قراءة قائمة أعضاء المجموعة.'); return true; }
      body = ['SON BOT — قائمة أعضاء المجموعة', ...((info.participants || []).map((member, index) =>
        (index + 1) + '. ' + (member.id || member.lid || member.phoneNumber || 'unknown') +
        ' — ' + (member.admin === 'superadmin' ? 'مالك' : member.admin === 'admin' ? 'مشرف' : 'عضو')))].join('\n');
      fileName = 'son-members.txt';
    } else if (command === '.تصدير السجلات') {
      const rows = [...(group.sonReportLog || []), ...(group.sonEditorialLog || []),
        ...(group.sonMembership?.policyLog || [])].slice(-200);
      body = ['SON BOT — سجلات المجموعة', ...rows.map(row =>
        [row.action || 'event', row.sender || '', row.reportId || row.policyId || row.itemId || '',
          row.at ? new Date(row.at).toISOString() : ''].join(' | '))].join('\n');
      fileName = 'son-logs.txt';
    } else {
      const report = group.sonReports.at(-1);
      if (!report) { await send('لا يوجد تقرير محفوظ للتنزيل. استخدم .إنشاء تقرير أولًا.'); return true; }
      body = report.body;
      fileName = 'son-' + report.id.toLowerCase() + '.txt';
    }
    await sock.sendMessage(jid, {
      document: Buffer.from(body, 'utf8'),
      mimetype: 'text/plain',
      fileName
    }, { quoted: message });
    return true;
  }

  if (command === '.جدولة تقرير') {
    if (!await requireAdmin()) return true;
    const [rawFrequency, time] = split(args);
    const frequency = rawFrequency === 'يومي' ? 'daily' : rawFrequency === 'أسبوعي' ? 'weekly' :
      rawFrequency === 'شهري' ? 'monthly' : '';
    if (!frequency || !time) { await send('الصيغة: .جدولة تقرير يومي | 08:00 أو أسبوعي أو شهري | HH:MM'); return true; }
    let nextAt;
    try { nextAt = nextReportAt(frequency, time); } catch (error) { await send('⚠️ ' + error.message); return true; }
    group.sonReportSchedule = {
      active: true, frequency, time, nextAt, createdBy: sender,
      instanceId: String(process.env.INSTANCE_NUMBER || sock.user?.id || 'default'),
      createdAt: Date.now(), lastSentAt: null
    };
    await persist('⏰ تمت جدولة التقارير ' + rawFrequency + ' عند ' + time + '.');
    return true;
  }

  if (command === '.إيقاف التقرير الدوري') {
    if (!await requireAdmin()) return true;
    if (!group.sonReportSchedule?.active) { await send('ℹ️ لا توجد جدولة تقارير دورية نشطة.'); return true; }
    group.sonReportSchedule.active = false;
    group.sonReportSchedule.stoppedAt = Date.now();
    await persist('⏸️ تم إيقاف التقارير الدورية.');
    return true;
  }

  if (command === '.سجل التقارير') {
    if (!await requireAdmin()) return true;
    await send('📜 『 سجل التقارير 』\n' + (group.sonReportLog.length ? group.sonReportLog.slice(-30).reverse().map((row, index) =>
      (index + 1) + '. ' + row.action + ' — ' + mention(row.sender) + ' — ' + new Date(row.at).toLocaleString('ar-EG')).join('\n') :
      'لا توجد عمليات مسجلة.'));
    return true;
  }

  return false;
}
