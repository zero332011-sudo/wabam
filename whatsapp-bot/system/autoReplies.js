const REPLIES = [
  { id: 'salam', patterns: [/^(السلام عليكم|سلام عليكم|السلام عليكم ورحمه الله وبركاته|السلام عليكم ورحمة الله وبركاته|سلامو عليكم)$/], reply: 'وعليكم السلام ورحمة الله وبركاته 🌿' },
  { id: 'morning', patterns: [/^(صباح الخير|صباح النور|صباح الفل|صباح الورد)( يا .+)?$/], reply: 'صباح النور والسرور، يومك سعيد ومليان خير ☀️' },
  { id: 'evening', patterns: [/^(مساء الخير|مساء النور|مساء الفل|مساء الورد)( يا .+)?$/], reply: 'مساء النور والسرور، أتمنى لك وقتًا جميلًا 🌙' },
  { id: 'welcome', patterns: [/^(مرحبا|اهلا|اهلا وسهلا|اهلين|هلا|يا هلا|ازيك|ازيكم|كيفك|كيف حالك|كيف الحال)( يا .+)?$/], reply: 'أهلًا وسهلًا بك 🌸 نورت المحادثة!' },
  { id: 'thanks', patterns: [/^(شكرا|شكرا جدا|متشكر|متشكره|تسلم|تسلمي|تسلم ايدك|مشكور|مشكوره|جزاك الله خيرا|جزاك الله خير|بارك الله فيك|ربنا يكرمك|الله يكرمك)$/], reply: 'العفو، تحت أمرك! ربنا يكرمك ويبارك فيك 🤍' },
  { id: 'youre-welcome', patterns: [/^(العفو|عفوا|العفو يا فندم|ولا يهمك|لا شكر على واجب)$/], reply: 'ربنا يديم الود والاحترام بينا 🌷' },
  { id: 'apology', patterns: [/^(اسف|اسفه|انا اسف|انا اسفه|حقك عليا|حقك علي|معلش|سامحني|سامحيني)$/], reply: 'ولا يهمك، حصل خير 🤍' },
  { id: 'how-are-you', patterns: [/^(عامل ايه|عامله ايه|عاملين ايه|اخبارك ايه|اخبارك|كيف امورك|كيفك عامل ايه)$/], reply: 'الحمد لله بخير، شكرًا لسؤالك 😊 يا رب تكون بخير.' },
  { id: 'fine', patterns: [/^(الحمد لله|الحمدلله|تمام الحمد لله|بخير الحمد لله|كويس الحمد لله|تمام)$/], reply: 'دائمًا يا رب، ربنا يديم عليك الخير والعافية 🤲' },
  { id: 'goodnight', patterns: [/^(تصبح على خير|تصبحي على خير|ليله سعيده|ليلة سعيدة|احلام سعيده|أحلام سعيدة)$/], reply: 'وأنت من أهل الخير، ليلة هادئة وسعيدة 🌙' },
  { id: 'goodbye', patterns: [/^(مع السلامه|مع السلامة|في امان الله|اشوفك على خير|الى اللقاء|سلام|باي|باى)$/], reply: 'في أمان الله، نلقاك على خير 👋' },
  { id: 'friday', patterns: [/^(جمعه مباركه|جمعة مباركة|جمعة طيبة)$/], reply: 'بارك الله فيك، وجعلها جمعة خير ورحمة 🌿' },
  { id: 'dua', patterns: [/^(امين|آمين|اللهم امين|اللهم آمين)$/], reply: 'آمين يا رب، ولك بالمثل 🤲' },
  { id: 'blessing', patterns: [/^(بارك الله فيك|ربنا يبارك فيك|الله يبارك فيك)$/], reply: 'وفيك بارك الله، جزاك الله خيرًا 🌿' },
  { id: 'congratulations', patterns: [/^(مبروك|الف مبروك|ألف مبروك|مبروك عليك|مبروك ليك)$/], reply: 'الله يبارك فيك! أتمنى لك دوام النجاح والتوفيق 🎉' },
  { id: 'encouragement', patterns: [/^(بالتوفيق|ربنا يوفقك|الله يوفقك|شد حيلك|ربنا معاك|الله معك)$/], reply: 'آمين، وإياك يا رب. بالتوفيق والنجاح دائمًا ⭐' },
  { id: 'eid', patterns: [/^(عيد مبارك|كل سنه وانت طيب|كل سنة وانت طيب|كل عام وانتم بخير|كل عام وانت بخير)$/], reply: 'وأنت طيب وبخير، أعاده الله عليك بالخير والبركات 🎉' },
  { id: 'ramadan', patterns: [/^(رمضان كريم|رمضان مبارك|كل سنه وانت طيب رمضان)$/], reply: 'علينا وعليكم بالخير واليُمن والبركات، رمضان كريم 🌙' },
  { id: 'condolence', patterns: [/^(البقاء لله|عظم الله اجرك|عظم الله أجرك|انا لله وانا اليه راجعون|إنا لله وإنا إليه راجعون)$/], reply: 'إنا لله وإنا إليه راجعون، خالص التعازي، وربنا يصبر أهله ويرحم المتوفى.' }
];

const cooldowns = new Map();
const COOLDOWN_MS = 90 * 1000;

export function normalizeSocialMessage(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase('ar')
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[؟?!،,.؛:ـ"'«»()[\]{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findSocialReply(value) {
  const normalized = normalizeSocialMessage(value);
  if (!normalized || normalized.startsWith('.')) return null;
  for (const entry of REPLIES) {
    if (entry.patterns.some(pattern => pattern.test(normalized))) {
      return { category: entry.id, text: entry.reply };
    }
  }
  return null;
}

export async function replyToGreeting(sock, message, text, sender) {
  const match = findSocialReply(text);
  if (!match) return false;
  const chat = message?.key?.remoteJid;
  if (!chat) return false;
  const key = chat + ':' + String(sender || '') + ':' + match.category;
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < COOLDOWN_MS) return true;
  await sock.sendMessage(chat, { text: match.text }, { quoted: message });
  cooldowns.set(key, now);
  if (cooldowns.size > 3000) {
    for (const [entry, at] of cooldowns) if (now - at > COOLDOWN_MS * 4) cooldowns.delete(entry);
    if (cooldowns.size > 3000) cooldowns.clear();
  }
  return true;
}
