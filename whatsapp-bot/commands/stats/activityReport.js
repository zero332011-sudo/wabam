import { getDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';

function dateKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function dayKeys(days, timeZone) {
  const keys = [];
  const now = new Date();
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(now.getTime() - offset * 24 * 60 * 60 * 1000);
    keys.push(dateKey(date, timeZone));
  }
  return keys;
}

export async function activityReportCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const trimmed = String(text || '').trim();
  if (!['.تقرير', '.تقرير 7', '.تقرير شهر'].includes(trimmed)) return false;

  if (!isDeveloper(sender)) {
    await sock.sendMessage(jid, { text: '⛔ أمر التقرير للمطورين المعتمدين فقط.' }, { quoted: message });
    return true;
  }

  const argument = trimmed.slice('.تقرير'.length).trim();
  const days = argument === 'شهر' ? 30 : argument === '7' || !argument ? 7 : 0;
  if (!days) {
    await sock.sendMessage(jid, {
      text: '📊 تقرير نشاط SON Bot\n\nالاستخدام:\n• .تقرير — آخر 7 أيام\n• .تقرير 7 — آخر 7 أيام\n• .تقرير شهر — آخر 30 يومًا'
    }, { quoted: message });
    return true;
  }

  const db = getDB();
  const keys = new Set(dayKeys(days, process.env.TIMEZONE || 'Africa/Cairo'));
  const groups = Object.entries(db.messageStats || {}).map(([groupId, stats]) => {
    const daily = Object.entries(stats.daily || {}).filter(([key]) => keys.has(key));
    const total = daily.reduce((sum, [, value]) => sum + Number(value?.total || 0), 0);
    return { groupId, total };
  }).filter(group => group.total > 0).sort((a, b) => b.total - a.total);

  const totalMessages = groups.reduce((sum, group) => sum + group.total, 0);
  const top = [];
  for (const group of groups.slice(0, 5)) {
    let name = 'مجموعة';
    try {
      const metadata = await sock.groupMetadata(group.groupId);
      name = String(metadata.subject || name).replace(/[\r\n]/g, ' ').slice(0, 48);
    } catch {}
    top.push('• ' + name + ': ' + group.total.toLocaleString('en-US') + ' رسالة');
  }

  const title = days === 30 ? 'آخر 30 يومًا' : 'آخر 7 أيام';
  const lines = [
    '📊 تقرير نشاط SON Bot',
    '━━━━━━━━━━━━━━━━',
    '🗓️ الفترة: ' + title,
    '👥 المجموعات النشطة: ' + groups.length,
    '💬 إجمالي الرسائل المسجلة: ' + totalMessages.toLocaleString('en-US'),
    '',
    '🏆 أعلى المجموعات نشاطًا:',
    ...(top.length ? top : ['• لا توجد بيانات نشاط مسجلة خلال هذه الفترة.']),
    '',
    '🌀 SON Malek'
  ];
  await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
  return true;
}
