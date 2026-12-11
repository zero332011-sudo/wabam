import 'dotenv/config';

const digits = value => String(value || '').replace(/\D/g, '');

function normalizeEgyptianNumber(value) {
  let number = digits(value);
  if (!number) return '';
  if (number.startsWith('0020')) number = number.slice(2);
  else if (number.startsWith('0')) number = '20' + number.slice(1);
  else if (!number.startsWith('20')) number = '20' + number;
  return number;
}

export const config = {
  name: process.env.BOT_NAME || 'WABAM',
  developerId: String(process.env.DEVELOPER_ID || '69033026138303').replace(/\D/g, ''),
  developerNumber: normalizeEgyptianNumber(process.env.DEVELOPER_NUMBER || '01032219184'),
  contactNumber: process.env.CONTACT_NUMBER || '01032219184',
  owner: normalizeEgyptianNumber(process.env.OWNER_NUMBER),
  ownerJid: String(process.env.OWNER_JID || ''),
  pairingNumber: normalizeEgyptianNumber(process.env.PAIRING_NUMBER),
  timezone: process.env.TIMEZONE || 'Africa/Cairo',
  prayerCity: process.env.PRAYER_CITY || 'Sohag',
  prayerCityLabel: 'سوهاج',
  prayerCountry: process.env.PRAYER_COUNTRY || 'Egypt',
  prefix: '.'
};

// الرتب مرتبة من 1 (البداية) إلى 50 (الإمبراطور).
export const ranks = [
  null,
  "🌑 البداية",
  "✨ الوميض",
  "⭐ النجمة",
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
