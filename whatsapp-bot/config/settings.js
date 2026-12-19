import 'dotenv/config';

const digits = value => String(value || '').replace(/\D/g, '');

function normalizePhoneNumber(value) {
  const raw = String(value || '').trim();
  let number = digits(raw);
  if (!number) return '';

  // Explicit international formats must never receive Egypt's +20 prefix.
  // Accept +48..., 0048..., and other E.164 country codes unchanged.
  if (raw.startsWith('+')) return number;
  if (raw.startsWith('00')) return number.slice(2);

  // Keep backwards compatibility for Egyptian local numbers only.
  if (number.startsWith('0')) return '20' + number.slice(1);

  // A number already entered with a country code is treated as international.
  return number;
}

export const config = {
  name: process.env.BOT_NAME || 'SON Bot',
  developerId: String(process.env.DEVELOPER_ID || '69033026138303').replace(/\D/g, ''),
  developerNumber: normalizePhoneNumber(process.env.DEVELOPER_NUMBER || '01032219184'),
  contactNumber: process.env.CONTACT_NUMBER || '01032219184',
  owner: normalizePhoneNumber(process.env.OWNER_NUMBER),
  ownerJid: String(process.env.OWNER_JID || ''),
  pairingNumber: normalizePhoneNumber(process.env.PAIRING_NUMBER),
  timezone: process.env.TIMEZONE || 'Africa/Cairo',
  prayerCity: process.env.PRAYER_CITY || 'Sohag',
  prayerCityLabel: 'سوهاج',
  prayerCountry: process.env.PRAYER_COUNTRY || 'Egypt',
  prefix: '.'
};

// الرتب مرتبة من 1 (البداية) إلى 50 (الإمبراطور).
export const ranks = [
  null,
  "🌑 عبد فقير",
  "✨ عبد",
  "⭐ عضو",
  "🍀 المحظوظ",
  "🌻 النشيط",
  "🌼 الواعد",
  "🌸 الصاعد",
  "🍃 المتعلم",
  "🌿 المبتدئ",
  "🌱 المتدرب",
  "🏊 السباح",
  "🧗 المتسلق",
  "🏃 العدّاء",
  "🎮 اللاعب",
  "🎵 الموسيقي",
  "🎨 الفنان",
  "✍️ الكاتب",
  "📚 الحكيم",
  "🧠 الاستراتيجي",
  "🎯 القناص",
  "🪓 المهاجم",
  "🏹 الرامي",
  "⚔️ الجندي",
  "🛡️ الجندي الأول",
  "💪 المقاتل المبتدئ",
  "🔥 المقاتل",
  "🐉 المحارب",
  "🦁 المحارب الأسطوري",
  "⚡ البطل",
  "🌟 الأسطورة",
  "🗡️ فارس مساعد",
  "⚔️ فارس",
  "🏹 قائد الحرس",
  "🛡️ حارس القصر",
  "💰 أمين الخزينة",
  "🗝️ أمين السر",
  "⚖️ القاضي",
  "📜 المستشار",
  "🏛️ الوزير",
  "💎 الحاكم",
  "🛡️ نائب القائد",
  "🗡️ القائد الميداني",
  "🎖️ القائد",
  "⚔️ القائد الأعلى",
  "🛡️ نائب الأمير",
  "🤴 الأمير",
  "🛡️ نائب الملك",
  "👑 الملك",
  "🛡️ نائب الإمبراطور",
  "👑 الإمبراطور"
];

export const canPromote = rank => Number(rank) >= 43 && Number(rank) <= 50;
