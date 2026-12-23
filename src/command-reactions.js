const REACTION_COMMANDS = [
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
  { pattern: /^\\.(?:وقت|تاريخ|مواقيت الصلاة)(?:\\s|$)/u, start: '⏱️' },
  { pattern: /^\\.(?:توقيت|وقتي|مواقيت الصلاة|صلاه|صلاة)(?:\\s|$)/u, start: '⏱️' },
  { pattern: /^\\.(?:قرآن|قران|سورة|سوره|آية|ايه|حديث|أذكار|اذكار|دعاء)(?:\\s|$)/u, start: '📖' },
  { pattern: /^\\.(?:انمي|أنمي|حلقات|مواسم|بحث انمي|معلومات انمي)(?:\\s|$)/u, start: '🎞️' },
  { pattern: /^\\.(?:وسائط|و)(?:\\s|$)/u, start: '🔎' },
  { pattern: /^\\.(?:تنصيب|تنصيب رقم|ارقام البوت|حالة الرقم|مزامنة الأرقام)(?:\\s|$)/u, start: '📱' }
];

export function commandReactionEmoji(rawText) {
  const text = String(rawText || '').trim().replace(/\\s+/g, ' ');
  if (!text.startsWith('.')) return '';
  return REACTION_COMMANDS.find(item => item.pattern.test(text))?.start || '';
}

export async function reactToCommand(sock, message, emoji) {
  if (!message?.key?.id || !message?.key?.remoteJid) return false;
  try {
    await sock.sendMessage(message.key.remoteJid, {
      react: { text: emoji || '', key: message.key }
    });
    return true;
  } catch (error) {
    console.warn('[SON BOT] command reaction failed:', error?.message || error);
    return false;
  }
}

const COMMAND_FAILED = Symbol('sonCommandFailed');

export function markCommandFailure(message) {
  if (message && typeof message === 'object') message[COMMAND_FAILED] = true;
}

export async function runWithCommandReactions(sock, message, rawText, callback) {
  const startEmoji = commandReactionEmoji(rawText);
  if (!startEmoji) return callback();
  await reactToCommand(sock, message, startEmoji);
  if (message && typeof message === 'object') delete message[COMMAND_FAILED];
  try {
    const handled = await callback();
    const failed = Boolean(message?.[COMMAND_FAILED]);
    if (message && typeof message === 'object') delete message[COMMAND_FAILED];
    await reactToCommand(sock, message, handled && !failed ? '✅' : '❌');
    return handled;
  } catch (error) {
    if (message && typeof message === 'object') delete message[COMMAND_FAILED];
    await reactToCommand(sock, message, '❌');
    throw error;
  }
}
