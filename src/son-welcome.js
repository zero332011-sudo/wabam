const safeText = (value, fallback, limit = 120) => String(value ?? fallback).replace(/[\r\n@]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) || fallback;

export function buildSonWelcomeMessage({
  displayName = 'صديقنا',
  date = new Date(),
  uptimeSeconds = process.uptime(),
  commandCount = 0,
  developerName = 'SON TEAM',
  developerContactNumber = '',
  developerContactMessage = 'نتمنى لك تجربة ممتعة مع SON BOT 🌌',
  timeZone = 'Africa/Cairo'
} = {}) {
  let hour = 12;
  try {
    hour = Number(new Intl.DateTimeFormat('en-US', {
      timeZone, hour: '2-digit', hourCycle: 'h23'
    }).format(date));
  } catch {}
  const greeting = hour >= 5 && hour < 12 ? 'صباح الخير ☀️' : hour >= 12 && hour < 18 ? 'مساء النور 🌤️' : 'مساء الخير 🌙';
  const uptime = Math.max(0, Math.floor(Number(uptimeSeconds) || 0));
  const uptimeText = [Math.floor(uptime / 3600), Math.floor((uptime % 3600) / 60), uptime % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  const count = Math.max(0, Math.floor(Number(commandCount) || 0));
  const name = safeText(displayName, 'صديقنا', 40).replace(/^[\s\p{P}\p{M}]+$/u, 'صديقنا');
  const developer = safeText(developerName, 'SON TEAM', 60);
  const contact = safeText(developerContactNumber, '', 40);
  const contactMessage = safeText(developerContactMessage, 'نتمنى لك تجربة ممتعة مع SON BOT 🌌', 180);
  return [
    '🌌━━━━━━━━━━━━━━━━━━━━🌌',
    '       ✨ SON BOT ✨',
    '    ⚡ SMART WHATSAPP ⚡',
    '🌌━━━━━━━━━━━━━━━━━━━━🌌',
    '',
    '『🔮』 أهلاً بك يا ' + name,
    '『✨』 ' + greeting,
    '',
    '⦗ 🏮 ⦘ البادئة ↜ ⟦ . ⟧',
    '⦗ 📜 ⦘ عدد الأوامر ↜ ⟦ ' + count + ' ⟧',
    '⦗ 👑 ⦘ المطور ↜ ⟦ ' + developer + ' ⟧',
    '⦗ ⏱️ ⦘ مدة التشغيل ↜ ⟦ ' + uptimeText + ' ⟧',
    '',
    '╭─〔 🚀 بوابة الأقسام 〕','│ .اوامر — جميع الأقسام','│ .وسائط — مختبر الوسائط','│ .بحث — مركز البحث','╰──────────────',
    '『🛠️』 اكتب .مساعدة لو محتاج تعرف تبدأ إزاي',
    '',
    '『🌟』 SON BOT — أكثر تنظيمًا، وأوسع إمكانيات.',
    '🌌━━━━━━━━━━━━━━━━━━━━🌌',
    ...(contact ? ['📞 المطور: ' + contact] : []),
    contactMessage
  ].join('\n');
}
