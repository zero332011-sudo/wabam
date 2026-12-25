const REPLIES = [
  { id: 'egypt-back', patterns: [/^(انا وصلت|وصلت يا بوت|انا جيت|جيت يا بوت)$/], reply: 'حمد لله على السلامة، نورت الدنيا 😄' },
  { id: 'egypt-sorry', patterns: [/^(حقك عليا يا بوت|معلش يا معلم|معلش يا كبير)$/], reply: 'ولا يهمك يا معلم، كله تمام 👌' },
  { id: 'egypt-bored', patterns: [/^(انا زهقان|زهقان اوي|الدنيا ممله)$/], reply: 'طب ما تجرب تشوف الألعاب من .رئيسيه وتختار حاجة تعجبك؟ 🎮' },
  { id: 'egypt-question', patterns: [/^(عندي سؤال يا بوت|ممكن اسالك|اسالك سؤال)$/], reply: 'اتفضل، اسأل اللي عندك 😄' },
  { id: 'egypt-laugh', patterns: [/^(هههه|ههههه|هههههه|هههههههه|ضحكتني اوي)$/], reply: 'يا سيدي ضحكتك بالدنيا 😄' },
  { id: 'egypt-ready', patterns: [/^(انا جاهز|يلا بينا|يلا بينا يا بوت|يلا نبدأ)$/], reply: 'يلا بينا، قول عايز نعمل إيه 👌' },
  { id: 'egypt-missing', patterns: [/^(فينك يا بوت|انت فين يا بوت|يا بوت فينك)$/], reply: 'موجود أهو، تحت أمرك 😄' },
  { id: 'egypt-thanks', patterns: [/^(تسلم يا بوت|شكرا يا بوت|متشكر يا بوت|ربنا يخليك يا بوت)$/], reply: 'العفو يا معلم، ده واجبي 🌟' },
  { id: 'egypt-study-done', patterns: [/^(خلصت مذاكره|خلصت مذاكرة|خلصت المذاكره|خلصت المذاكرة|خلصت الامتحان)$/], reply: 'عاش، خدلك راحة شوية بعد المجهود ده 👏' },
  { id: 'egypt-fun', patterns: [/^(ضحكتني|انت مضحك|حلوه دي|يا نهار ابيض|يا سلام|يا سلام عليك)$/], reply: 'يا سيدي ده إنت اللي زي العسل 😄' },
  { id: 'egypt-study', patterns: [/^(ادعيلي|ادعيلي انجح|ادعولي|ادعيلي يا بوت)$/], reply: 'ربنا يوفقك ويسهّل عليك وتفرح باللي بتتمناه 🤲' },
  { id: 'egypt-exam', patterns: [/^(عندي امتحان|عندي امتحان بكره|عندي امتحان بكرة|الامتحان بكره|الامتحان بكرة)$/], reply: 'ربنا يوفقك في الامتحان، خدها واحدة واحدة 💪' },
  { id: 'egypt-luck', patterns: [/^(حظ سعيد|بالتوفيق يا بوت|ربنا يسهل|يا رب|يارب)$/], reply: 'آمين يا رب، ربنا يسهّلها علينا وعليك 🤲' },
  { id: 'egypt-mood', patterns: [/^(زي العسل|انا تمام|كله تمام|تمام التمام|فل الفل|انا زي الفل)$/], reply: 'يا سلام، دايمًا كده يا رب 😄' },
  { id: 'egypt-bye', patterns: [/^(انا ماشي|انا هنام|هروح انام|تصبحوا على خير|اشوفكم بكره|اشوفك بكره)$/], reply: 'مع السلامة، ليلة هادية عليك 🌙' },
  { id: 'egypt-help', patterns: [/^(محتاج مساعده|ممكن تساعدني|محتاج مساعده يا بوت|ساعدني يا بوت)$/], reply: 'قول محتاج إيه، ولو عايز تشوف الأوامر اكتب .رئيسيه 👌' },
  { id: 'egypt-present', patterns: [/^(يا بوت|يا بوت انت هنا|انت هنا|موجود يا بوت|موجود)$/], reply: 'أيوه، قول اللي عندك 😄' },
  { id: 'egypt-cheer', patterns: [/^(يا معلم يا معلم|الله عليك|الله عليكي|يا سلام عليك يا بوت|عاش اوي|عاش اوي يا بوت)$/], reply: 'تسلم يا كبير، ده من ذوقك 🌟' },
  { id: 'egypt-apology', patterns: [/^(معلش يا بوت|اسف يا بوت|حقك عليا يا بوت)$/], reply: 'ولا يهمك خالص، حصل خير 🤍' },
  { id: 'egypt-hello', patterns: [/^(يا مساء الفل|يا صباح الفل|صباح العسل|صباحك فل|مسا الفل|مسا الخير)$/], reply: 'يا فلّك، يومك يبقى زي العسل إن شاء الله 🌼' },
  { id: 'egypt-check', patterns: [/^(الدنيا ايه|الدنيا معاك ايه|ايه الاخبار|ايه الدنيا|عامل الدنيا ايه|الدنيا ماشية ازاي)$/], reply: 'الدنيا ماشية الحمد لله، إنت عامل إيه؟ 😄' },
  { id: 'egypt-praise', patterns: [/^(عاش|عاش يا بوت|جدع|يا معلم|يا كبير|انت جامد|جامد|كفو|برافو|فل اوي)$/], reply: 'ده من ذوقك يا معلم، تسلم والله 😄' },
  { id: 'egypt-ok', patterns: [/^(اشطا|قشطة|زي الفل|فل|تمام يا بوت|ماشي|حاضر|اوكي|اوكيه)$/], reply: 'زي الفل، تحت أمرك 👌' },
  { id: 'egypt-return', patterns: [/^(نورت|منور|منوره|نورتنا)$/], reply: 'ده نورك يا معلم 🌟' },
  { id: 'egypt-food', patterns: [/^(بالهنا والشفا|بالهنا والشفاء|صحتين)$/], reply: 'على قلبك يا رب 🤍' },
  { id: 'egypt-wait', patterns: [/^(استنى|استني|دقيقه|دقيقة|لحظه|لحظة)$/], reply: 'براحتك، مفيش استعجال 👌' },
  { id: 'egypt-returning', patterns: [/^(انا رجعت|رجعت|رجعنا|اهلا تاني)$/], reply: 'حمد لله على السلامة، نورت تاني 😄' },
  { id: 'salam', patterns: [/^(السلام عليكم|سلام عليكم|السلام عليكم ورحمه الله وبركاته|السلام عليكم ورحمة الله وبركاته|سلامو عليكم)$/], reply: 'وعليكم السلام ورحمة الله وبركاته 🌿' },
  { id: 'morning', patterns: [/^(صباح الخير|صباح النور|صباح الفل|صباح الورد)( يا .+)?$/], reply: "صباح الفل عليك ☀️ يا رب يومك يبقى حلو!" },
  { id: 'evening', patterns: [/^(مساء الخير|مساء النور|مساء الفل|مساء الورد)( يا .+)?$/], reply: "مساء الفل والياسمين 🌙" },
  { id: 'welcome', patterns: [/^(اهلا بيك|اهلا بيكي|مرحبا|اهلا|اهلا وسهلا|اهلين|هلا|يا هلا|ازيك|ازيكم|كيفك|كيف حالك|كيف الحال)( يا .+)?$/], reply: "أهلًا بيك، نورت! أخبارك إيه؟ 😊" },
  { id: 'thanks', patterns: [/^(شكرا|شكرا جدا|متشكر|متشكره|تسلم|تسلمي|تسلم ايدك|مشكور|مشكوره|جزاك الله خيرا|جزاك الله خير|بارك الله فيك|ربنا يكرمك|الله يكرمك)$/], reply: "العفو، ولا يهمك! 🤍" },
  { id: 'youre-welcome', patterns: [/^(العفو|عفوا|العفو يا فندم|ولا يهمك|لا شكر على واجب)$/], reply: "تسلم، ربنا يخليك 🌷" },
  { id: 'apology', patterns: [/^(اسف|اسفه|انا اسف|انا اسفه|حقك عليا|حقك علي|معلش|سامحني|سامحيني)$/], reply: "ولا يهمك، حصل خير 🤍" },
  { id: 'how-are-you', patterns: [/^(عامل ايه يا بوت|اخبارك ايه يا بوت|عامل ايه|عامله ايه|عاملين ايه|اخبارك ايه|اخبارك|كيف امورك|كيفك عامل ايه)$/], reply: "الحمد لله تمام! إنت أخبارك إيه؟ 😊" },
  { id: 'fine', patterns: [/^(الحمد لله|الحمدلله|تمام الحمد لله|بخير الحمد لله|كويس الحمد لله|تمام)$/], reply: "دايمًا يا رب 🤲" },
  { id: 'goodnight', patterns: [/^(تصبح على خير|تصبحي على خير|ليله سعيده|ليلة سعيدة|احلام سعيده|أحلام سعيدة)$/], reply: "وإنت من أهله، تصبح على خير 🌙" },
  { id: 'goodbye', patterns: [/^(مع السلامه|مع السلامة|في امان الله|اشوفك على خير|الى اللقاء|سلام|باي|باى)$/], reply: "مع السلامة، ربنا يحفظك 👋" },
  { id: 'friday', patterns: [/^(جمعه مباركه|جمعة مباركة|جمعة طيبة)$/], reply: "جمعة مباركة علينا وعليك 🌿" },
  { id: 'dua', patterns: [/^(امين|آمين|اللهم امين|اللهم آمين)$/], reply: "آمين يا رب، وإياك 🤲" },
  { id: 'blessing', patterns: [/^(بارك الله فيك|ربنا يبارك فيك|الله يبارك فيك)$/], reply: "وفيك يا رب، ربنا يكرمك 🌿" },
  { id: 'congratulations', patterns: [/^(مبروك|الف مبروك|ألف مبروك|مبروك عليك|مبروك ليك)$/], reply: "الله يبارك فيك، تسلم! 🎉" },
  { id: 'encouragement', patterns: [/^(بالتوفيق|ربنا يوفقك|الله يوفقك|شد حيلك|ربنا معاك|الله معك)$/], reply: "آمين يا رب، وإياك ⭐" },
  { id: 'eid', patterns: [/^(عيد مبارك|كل سنه وانت طيب|كل سنة وانت طيب|كل عام وانتم بخير|كل عام وانت بخير)$/], reply: "وإنت طيب وبخير يا رب 🎉" },
  { id: 'ramadan', patterns: [/^(رمضان كريم|رمضان مبارك|كل سنه وانت طيب رمضان)$/], reply: "علينا وعليك يا رب، رمضان كريم 🌙" },
  { id: 'condolence', patterns: [/^(البقاء لله|عظم الله اجرك|عظم الله أجرك|انا لله وانا اليه راجعون|إنا لله وإنا إليه راجعون)$/], reply: "إنا لله وإنا إليه راجعون، ربنا يرحمه ويصبر أهله." }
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
  if (String(value || '').trimStart().startsWith('.')) return null;
  const normalized = normalizeSocialMessage(value);
  if (!normalized || normalized.startsWith('.')) return null;
  for (const entry of REPLIES) {
    if (entry.patterns.some(pattern => new RegExp(pattern.source.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي'), pattern.flags).test(normalized))) {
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
