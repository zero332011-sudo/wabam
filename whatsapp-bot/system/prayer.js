import { getDB } from '../database/db.js';
import { config } from '../config/settings.js';

const sent = new Set();
function formatClock(value) {
  const [h, m] = String(value).slice(0, 5).split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'مساءً' : 'صباحًا'}`;
}
function cairoParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
}
const names = { Fajr: 'الفجر', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };
const prayerDua = 'اللهم اجعل في قلبي نورًا، وفي لساني نورًا، واجعل في سمعي نورًا، واجعل في بصري نورًا، واجعل من أمامي نورًا ومن خلفي نورًا.';
const wakeDua = 'الحمد لله الذي أحيانا بعدما أماتنا وإليه النشور.';
const sleepDua = 'باسمك اللهم أموت وأحيا.';
const mosqueDua = 'اللهم اجعل في قلبي نورًا، وفي لساني نورًا، واجعل في سمعي نورًا، واجعل في بصري نورًا، واجعل من فوقي نورًا ومن تحتي نورًا، وعن يميني نورًا وعن شمالي نورًا، ومن أمامي نورًا ومن خلفي نورًا، واجعل لي نورًا.';
const timingsUrl = new URL('https://api.aladhan.com/v1/timingsByCity');
timingsUrl.search = new URLSearchParams({
  city: config.prayerCity, country: config.prayerCountry, method: '5'
}).toString();

let interval = null;
let timingsCache = null;
let timingsFetchedAt = 0;
let checking = false;

async function getTimings() {
  const twelveHours = 12 * 60 * 60 * 1000;
  if (timingsCache && Date.now() - timingsFetchedAt < twelveHours) return timingsCache;
  const response = await fetch(timingsUrl, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Prayer API returned HTTP ' + response.status);
  const data = await response.json();
  if (!data?.data?.timings || !data?.data?.date?.gregorian?.date) throw new Error('Invalid prayer timings response');
  timingsCache = { timings: data.data.timings, date: data.data.date.gregorian.date };
  timingsFetchedAt = Date.now();
  return timingsCache;
}

export async function getPrayerSchedule() { return getTimings(); }

async function sendPersonalReminders(sock, timings, date, now) {
  const db = getDB();
  for (const [jid, user] of Object.entries(db.users || {})) {
    const settings = user?.islamicPackage;
    if (!settings?.active || settings.prayerEnabled !== true) continue;
    const reminders = [];
    if (settings.wakeTime === now) reminders.push(['wake', '🌅 دعاء الاستيقاظ', wakeDua]);
    if (settings.sleepTime === now) reminders.push(['sleep', '🌙 دعاء النوم', sleepDua]);
    for (const [key, label] of Object.entries(names)) {
      if (String(timings[key]).slice(0, 5) === now) {
        reminders.push(['prayer-' + key, '🕌 حان وقت صلاة ' + label, 'حان وقت الصلاة. لا تنسَ الاستعداد لها، وهذا دعاء الذهاب إلى المسجد:\n\n' + mosqueDua]);
      }
    }
    for (const [kind, title, body] of reminders) {
      const sentKey = date + ':' + jid + ':' + kind;
      if (sent.has(sentKey)) continue;
      try {
        await sock.sendMessage(jid, { text: title + '\n\n' + body + '\n\n🌿 باقة طاعة الله — WABAM' });
        sent.add(sentKey);
      } catch (error) {
        console.error('Personal Islamic reminder:', jid, error?.message || error);
      }
    }
  }
}

export async function checkPrayer(sock) {
  if (checking) return;
  checking = true;
  try {
    const { timings, date } = await getTimings();
    const parts = cairoParts();
    const now = parts.hour + ':' + parts.minute;
    const dateKey = parts.year + '-' + parts.month + '-' + parts.day;
    await sendPersonalReminders(sock, timings, dateKey, now);

    const prayer = Object.entries(names).find(([key]) => String(timings[key]).slice(0, 5) === now);
    if (!prayer) return;
    const sentKey = date + ':' + prayer[0];
    if (sent.has(sentKey)) return;
    const db = getDB();
    for (const [jid, group] of Object.entries(db.groups)) {
      if (group?.prayerEnabled === false) continue;
      try {
        const meta = await sock.groupMetadata(jid);
        const members = (meta.participants || []).map(x => x.id || x.lid).filter(Boolean);
        if (!members.length) continue;
        const mentionLine = members.map(id => '@' + id.split('@')[0].split(':')[0]).join(' ');
        await sock.sendMessage(jid, {
          text: [
            '🕌 حان الآن موعد صلاة ' + prayer[1] + ' بتوقيت ' + config.prayerCityLabel + '، الساعة ' + formatClock(now) + '. تقبل الله منكم.',
            '📢 @الكل', '', mentionLine, mentionLine, mentionLine
          ].join('\n'),
          mentions: members
        });
      } catch (error) {
        console.error('Prayer group:', jid, error?.message || error);
      }
    }
    sent.add(sentKey);
    if (sent.size > 2000) sent.clear();
  } catch (error) {
    console.error('Prayer check:', error);
  } finally {
    checking = false;
  }
}

export function startPrayerSystem(sock) {
  if (interval) clearInterval(interval);
  timingsCache = null;
  timingsFetchedAt = 0;
  checkPrayer(sock);
  interval = setInterval(() => checkPrayer(sock), 60000);
  return interval;
}
