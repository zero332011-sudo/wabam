const REACTION_COMMANDS = [
  // Search commands get a search reaction even when the source is an image, video, anime, or web result.
  { pattern: /^\\.(?:بحث|مصادر|اسأل)(?:\\s|$)/u, start: '🔎' },
  { pattern: /^\\.(?:شرح|تلخيص|ترجمة|تصحيح|ذكاء)(?:\\s|$)/u, start: '🤖' },
  { pattern: /^\\.(?:فيديو)(?:\\s|$)/u, start: '🎬' },
  { pattern: /^\\.(?:صورة)(?:\\s|$)/u, start: '🖼️' },
  { pattern: /^\\.(?:صوت)(?:\\s|$)/u, start: '🎵' },
  { pattern: /^\\.(?:تحميل|يوتيوب|تيك توك|انستجرام|فيسبوك|ساوند كلاود|سبوتيفاي)(?:\\s|$)/u, start: '📥' },
  { pattern: /^\\.(?:معلومات الرابط|فحص الرابط)(?:\\s|$)/u, start: '🔗' },
  { pattern: /^\\.(?:شطرنج|الشطرنج|chess|يوغي|يوجي|لودو|اكس او|اكس اوه|الجاسوس|مبارزة|العاب|الألعاب)(?:\\s|$)/iu, start: '🎮' },
  { pattern: /^\\.(?:طرد|كتم|فك كتم|تنزيل مشرف|رفع مشرف|رابط|تنظيف|ترحيب|قفل|فتح|تعديل القوانين|تغير الاسم|منشن|اداره)(?:\\s|$)/u, start: '⚙️' },
  { pattern: /^\\.(?:ملصق|ملصق متحرك|تحويل|قص صورة|ضغط صورة|تدوير صورة|إطار صورة|كتابة صورة|إيموجي)(?:\\s|$)/u, start: '🎨' },
  { pattern: /^\\.(?:بروفايل|بطاقتي|حسابي|رتبتي|معلومات|لقبي)(?:\\s|$)/u, start: '👤' },
  { pattern: /^\\.(?:حاله|حالة|معلومات البوت|احصائيات|إحصائيات)(?:\\s|$)/u, start: '📊' },
  { pattern: /^\\.(?:وقت|تاريخ|مواقيت الصلاة)(?:\\s|$)/u, start: '⏱️' }
];

export function commandReactionEmoji(rawText) {
  const text = String(rawText || '').trim().replace(/\\s+/g, ' ');
  if (!text.startsWith('.')) return '';
  return REACTION_COMMANDS.find(item => item.pattern.test(text))?.start || '';
}

export async function reactToCommand(sock, message, emoji) {
  if (!emoji || !message?.key?.id || !message?.key?.remoteJid) return false;
  try {
    await sock.sendMessage(message.key.remoteJid, {
      react: { text: emoji, key: message.key }
    });
    return true;
  } catch (error) {
    console.warn('[SON BOT] command reaction failed:', error?.message || error);
    return false;
  }
}

export async function runWithCommandReactions(sock, message, rawText, callback) {
  const startEmoji = commandReactionEmoji(rawText);
  if (!startEmoji) return callback();
  await reactToCommand(sock, message, startEmoji);
  try {
    const handled = await callback();
    await reactToCommand(sock, message, handled ? '✅' : '❌');
    return handled;
  } catch (error) {
    await reactToCommand(sock, message, '❌');
    throw error;
  }
}
