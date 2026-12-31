import { getDB } from '../../database/db.js';
import { config } from '../../config/settings.js';

const sent = new Set();
const timingCache = new Map();
const names = { Fajr: 'الفجر', Dhuhr: 'الظهر', Asr: 'العصر', Maghrib: 'المغرب', Isha: 'العشاء' };
const wakeDua = 'الحمد لله الذي أحيانا بعدما أماتنا وإليه النشور.';
const sleepDua = 'باسمك اللهم أموت وأحيا.';
const mosqueDua = 'عند الخروج من المنزل: بسم الله، توكلت على الله، ولا حول ولا قوة إلا بالله.\nوعند دخول المسجد: اللهم افتح لي أبواب رحمتك.';
const afterPrayerDua = 'اللهم أعنّي على ذكرك وشكرك وحسن عبادتك.';
const afterPrayerDuaSource = 'https://hadeethenc.com/ar/browse/hadith/3518';

function safeTimeZone(value) {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return value; }
  catch { return config.timezone || 'Africa/Cairo'; }
}
function localParts(date = new Date(), timeZone = config.timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTimeZone(timeZone), year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}
function formatClock(value) {
  const [hour, minute] = String(value).slice(0, 5).split(':').map(Number);
  return (hour % 12 || 12) + ':' + String(minute).padStart(2, '0') + (hour >= 12 ? ' مساءً' : ' صباحًا');
}
function hijriParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
    timeZone: safeTimeZone(timeZone), day: 'numeric', month: 'numeric', year: 'numeric'
  });
  return Object.fromEntries(formatter.formatToParts(date)
    .filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}
function ramadanCountdown(timeZone) {
  try {
    const today = localParts(new Date(), timeZone);
    const start = Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day), 12);
    for (let offset = 0; offset <= 370; offset++) {
      const candidate = new Date(start + offset * 86400000);
      const hijri = hijriParts(candidate, timeZone);
      if (hijri.month === 9 && hijri.day === 1) {
        return offset === 0 ? '🌙 اليوم أول أيام رمضان وفق تقويم أم القرى.' :
          '🌙 متبقي ' + offset + ' يومًا على رمضان (موعد تقريبي وفق تقويم أم القرى).';
      }
    }
  } catch (error) {
    console.warn('Ramadan countdown unavailable:', error?.message || error);
  }
  return '🌙 اقترب شهر رمضان، نسأل الله أن يبلغنا إياه.';
}
function prayerDuaBlock(timeZone) {
  let isRajab = false;
  try { isRajab = hijriParts(new Date(), timeZone).month === 7; } catch {}
  return (isRajab ? '🤲 دعاء عام في شهر رجب (ليس دعاءً مخصوصًا للشهر):\n' : '🤲 دعاء صحيح يُقال بعد الصلاة:\n') +
    afterPrayerDua + '\n📚 المصدر: حديث صحيح — سنن أبي داود (1522)\n🔗 ' + afterPrayerDuaSource;
}

export function buildGroupMentionData(participants = [], botId = '') {
  const botValues = Array.isArray(botId) ? botId : [botId];
  const botDigits = new Set(botValues.map(value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '')).filter(Boolean));
  const byIdentity = new Map();
  for (const participant of participants || []) {
    const candidates = typeof participant === 'string'
      ? [participant]
      : [participant?.phoneNumber, participant?.id, participant?.lid];
    const raw = candidates.map(value => String(value || '').trim()).filter(Boolean)
      .find(value => value.endsWith('@s.whatsapp.net')) || candidates.map(value => String(value || '').trim()).find(Boolean);
    if (!raw) continue;
    const identity = String(raw).includes('@') ? String(raw) : String(raw) + '@s.whatsapp.net';
    const digits = identity.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (!digits || botDigits.has(digits)) continue;
    if (!byIdentity.has(digits)) byIdentity.set(digits, identity);
  }
  const mentions = [...byIdentity.values()];
  return {
    mentions,
    suffix: mentions.length
      ? '\n\n👥 تنبيه لأعضاء المجموعة:\n' + mentions.map(id => '@' + id.split('@')[0].split(':')[0]).join(' ')
      : ''
  };
}

async function groupMentionData(sock, jid) {
  try {
    const metadata = await sock.groupMetadata(jid);
    return buildGroupMentionData(metadata?.participants || [], [sock.user?.id, sock.user?.lid, sock.user?.phoneNumber]);
  } catch (error) {
    console.warn('Prayer group mentions unavailable:', jid, error?.message || error);
    return { mentions: [], suffix: '' };
  }
}

async function getTimings(city = config.prayerCity, country = config.prayerCountry) {
  const cacheKey = String(city) + '|' + String(country);
  const cached = timingCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 12 * 60 * 60 * 1000) return cached.value;
  const url = new URL('https://api.aladhan.com/v1/timingsByCity');
  url.search = new URLSearchParams({ city: String(city), country: String(country), method: '5' }).toString();
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Prayer API returned HTTP ' + response.status);
  const data = await response.json();
  if (!data?.data?.timings || !data?.data?.date?.gregorian?.date) throw new Error('Invalid prayer timings response');
  const value = { timings: data.data.timings, date: data.data.date.gregorian.date };
  timingCache.set(cacheKey, { value, fetchedAt: Date.now() });
  if (timingCache.size > 100) timingCache.delete(timingCache.keys().next().value);
  return value;
}

export async function getPrayerSchedule(city = config.prayerCity, country = config.prayerCountry) {
  return getTimings(city, country);
}

async function sendPersonalReminders(sock) {
  const db = getDB();
  for (const [jid, user] of Object.entries(db.users || {})) {
    const settings = user?.islamicPackage;
    if (!settings?.active || (settings.prayerEnabled !== true && settings.adhkarEnabled !== true)) continue;
    const city = user.prayerCity || config.prayerCity;
    const country = user.timezoneCountry || config.prayerCountry;
    const timeZone = safeTimeZone(user.timezone || config.timezone);
    try {
      const { timings } = await getTimings(city, country);
      const parts = localParts(new Date(), timeZone);
      const now = parts.hour + ':' + parts.minute;
      const date = parts.year + '-' + parts.month + '-' + parts.day;
      const reminders = [];
      if (settings.adhkarEnabled === true && now === '07:00') reminders.push(['adhkar-morning', '🌅 أذكار الصباح', 'أصبحنا وأصبح الملك لله، والحمد لله.\\nاللهم بك أصبحنا وبك أمسينا وبك نحيا وبك نموت وإليك النشور.\\nرضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.']);
      if (settings.adhkarEnabled === true && now === '18:00') reminders.push(['adhkar-evening', '🌇 أذكار المساء', 'أمسينا وأمسى الملك لله، والحمد لله.\\nاللهم بك أمسينا وبك أصبحنا وبك نحيا وبك نموت وإليك المصير.\\nرضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.']);
      if (settings.prayerEnabled !== true) {
        for (const [kind, title, body] of reminders) {
          const sentKey = date + ':' + jid + ':' + kind;
          if (sent.has(sentKey)) continue;
          await sock.sendMessage(jid, { text: title + '\\n\\n' + body + '\\n\\n🌿 باقة طاعة الله — WABAM' });
          sent.add(sentKey);
        }
        continue;
      }
      if (settings.wakeTime === now) reminders.push(['wake', '🌅 دعاء الاستيقاظ', wakeDua]);
      if (settings.sleepTime === now) reminders.push(['sleep', '🌙 دعاء النوم', sleepDua]);
      for (const [key, label] of Object.entries(names)) {
        if (String(timings[key]).slice(0, 5) === now) {
          reminders.push(['prayer-' + key, '🕌 حان وقت صلاة ' + label,
            'حان وقت الصلاة. لا تنسَ الاستعداد لها.\n\n' + mosqueDua + '\n\n' +
            ramadanCountdown(timeZone) + '\n\n' + prayerDuaBlock(timeZone)]);
        }
      }
      for (const [kind, title, body] of reminders) {
        const sentKey = date + ':' + jid + ':' + kind;
        if (sent.has(sentKey)) continue;
        await sock.sendMessage(jid, { text: title + '\n\n' + body + '\n\n🌿 باقة طاعة الله — WABAM' });
        sent.add(sentKey);
      }
    } catch (error) {
      console.error('Personal Islamic reminder:', jid, error?.message || error);
    }
  }
}

export async function checkPrayer(sock) {
  if (checking) return;
  checking = true;
  try {
    await sendPersonalReminders(sock);
    const db = getDB();
    for (const [jid, group] of Object.entries(db.groups || {})) {
      if (group?.prayerEnabled !== true) continue;
      const city = group?.prayerCity || config.prayerCity;
      const country = group?.prayerCountry || config.prayerCountry;
      const timeZone = safeTimeZone(group?.timezone || config.timezone);
      try {
        const { timings } = await getTimings(city, country);
        const parts = localParts(new Date(), timeZone);
        const now = parts.hour + ':' + parts.minute;
        const date = parts.year + '-' + parts.month + '-' + parts.day;
        const prayer = Object.entries(names).find(([key]) => String(timings[key]).slice(0, 5) === now);
        if (!prayer) continue;
        const sentKey = date + ':' + jid + ':' + prayer[0];
        if (sent.has(sentKey)) continue;
        const groupMentions = await groupMentionData(sock, jid);
        await sock.sendMessage(jid, {
          text: '🕌 حان الآن موعد صلاة ' + prayer[1] + ' بتوقيت ' + (group?.prayerCityLabel || city) +
            '، الساعة ' + formatClock(now) + '. تقبل الله منكم.\n\n' +
            ramadanCountdown(timeZone) + '\n\n' + prayerDuaBlock(timeZone) +
            '\n\n🌿 لا تنسوا الصلاة — WABAM' + groupMentions.suffix,
          mentions: groupMentions.mentions
        });
        sent.add(sentKey);
      } catch (error) {
        console.error('Prayer group:', jid, error?.message || error);
      }
    }
    if (sent.size > 5000) sent.clear();
  } finally {
    checking = false;
  }
}

let interval = null;
let checking = false;
export function startPrayerSystem(sock) {
  if (interval) clearInterval(interval);
  timingCache.clear();
  checkPrayer(sock).catch(error => console.error('Prayer check:', error));
  interval = setInterval(() => checkPrayer(sock).catch(error => console.error('Prayer check:', error)), 60000);
  interval.unref?.();
  return interval;
}
