import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper, hasRankPermission, isOwner } from '../utils/permissions.js';
import { showMedia, createVideoSticker } from '../system/media.js';
import { mediaSearchCommand } from '../system/mediaSearch.js';
import { getPrayerSchedule } from '../system/prayer.js';
import { sendProfile } from '../system/profile.js';
import { consumeInfoAccess } from '../system/infoAccess.js';
function formatPrayerTime(value) {
  const [h, m] = String(value).slice(0, 5).split(':').map(Number);
  const suffix = h >= 12 ? 'مساءً' : 'صباحًا';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

function cairoDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

const primaryLine = () => process.env.PRIMARY_BOT_NUMBER ? `\\n\\n⭐ الرقم الأساسي لـ WABAM: +${process.env.PRIMARY_BOT_NUMBER}\\n🔗 https://wa.me/${process.env.PRIMARY_BOT_NUMBER}` : '';

const menuFrame = (title, subtitle, sections, botName = 'WABAM') => [
  '🌌═══════════════════════',
  `                       ✨ ${botName} ✨`,
  `      📋 ${title}`,
  `         ${subtitle}`,
  ' ═══════════════════════',
  '',
  ...sections.flatMap((section, index) => [
    `${section.icon} ── ${section.title} ──`,
    ...section.lines.map(line => `┊ ${line}`),
    ...(index < sections.length - 1 ? [''] : [])
  ]),
  '',
  ' ═══════════════════════'
].join('\n');

const commandHub = botName => menuFrame('القائمة الرئيسية', 'القوائم المتاحة', [
  { icon: '📋', title: 'قوائم WABAM', lines: ['📋 .رئيسيه — القائمة الرئيسية وأوامر الأعضاء', '🛡️ .اداره — إدارة المجموعة', '🍥 .انمي — قائمة الأنمي والحلقات', '🎮 .الألعاب — قائمة الألعاب', '🏦 .بنك — البنك والمحفظة'] }
], botName);

const mainMenu = botName => menuFrame('القائمة الرئيسية', 'أوامر الأعضاء', [
  { icon: '👤', title: 'ملفك الشخصي', lines: ['🏷️ .لقب — عرض لقبك أو لقب عضو بالرد/المنشن', '✏️ .لقبي اللقب — تغيير لقبك (أول مرة مجانًا، ثم 50 ج)', '🖼️ .بروفايل — تغيير صورة بروفايلك', '👤 .معلومات — بياناتك أو بيانات عضو بالرد/المنشن، أو ابحث عن رقم في الخاص'] },
  { icon: '🕌', title: 'الصلاة والعبادة', lines: ['🌅 .صلاه — مواقيت الصلاة في سوهاج', '🔔 .تذكير الصلاة تشغيل/إيقاف — تنبيهات الصلاة', '🎧 .سوره اسم السورة — تلاوة السورة | .صوت اسم المقطع — البحث عن صوت من الإنترنت', '🎬 .فيديو وصف الفيديو — البحث وإرسال فيديو', '🖼️ .وسائط صورة وصفها — البحث عن صورة | .وسائط صوت/فيديو وصفه — البحث حسب النوع', '⚡ اختصارات: .ص للصوت | .ف للفيديو | .و للوسائط', '📖 .قرآن — اختيار السورة أو الآيات', '📚 .تفسير قرآن — التفسير الميسر', '🤲 .دعاء — أدعية متنوعة', '📜 .حديث — حديث نبوي موثق'] },
  { icon: '🍥', title: 'الأنمي', lines: ['🍥 .انمي — مكتبة الأنمي والحلقات', '🍥 .سؤال | ✍️ .اجابة — سؤال الأنمي'] },
  { icon: '🛡️', title: 'إدارة المجموعة', lines: ['🛡️ .اداره — قائمة إدارة الجروبات', '🛡️ .تنزيل_مشرف — محاولة تنزيل مشرف بالرد أو المنشن (للرقم الأساسي)', '🔗 .رابط — جلب رابط المجموعة (للرقم الأساسي)', '⭐ .تحديد الأساسي — تحديد الجروب الأساسي (للرقم الأساسي)', '📥 .تحديد الاستقبال — تحديد جروب الاستقبال (للرقم الأساسي)', '📋 .تحقق — فحص الأعضاء وإرسال الاستمارات (للرقم الأساسي)', '🧹 .تنظيف [عدد] — تنظيف رسائل البوت المسجلة (للرقم الأساسي)', '🖼️ .عرض — إعادة إرسال الوسائط المحفوظة', '🎞️ .ملصق — صنع ملصق متحرك من فيديو بالرد عليه', '🏆 .مسابقة [1-10] — تشغيل مسابقة', '🔇 .كتم-@عضو | 🔊 .فك_كتم-@عضو | 🚪 .طرد-@عضو', '🔒 .كتمل الجروب | 🔓 .فك الجروب', '📢 .منشن [1-10] — منشن حقيقي للأعضاء', '📊 .احصائيات — إحصائيات المجموعة'] },
  { icon: '💍', title: 'الترفيه والتواصل', lines: ['💍 .زواج — قرعة زواج ترفيهية', '💔 .طلاق — قرعة طلاق ترفيهية'] },
  { icon: '📈', title: 'التفاعل والإنجازات', lines: ['⭐ .نقاطي — نقاط خبرتك ورسائلك', '🏆 .متصدرين — أفضل 10 أعضاء نشاطًا', '🎖️ .انجازاتي — ملخص إنجازاتك', '👑 .رتب — عرض الرتب الخمسين', '⬆️ .ترقيه — ترقية عضو حسب الصلاحية', '🎁 .مكافأة — استلام 20 ج يوميًا'] },
  { icon: '🤖', title: 'الذكاء الاصطناعي والبحث', lines: ['🤖 .ذكاء — عرض حالة الذكاء الاصطناعي', '🟢 .ذكاء تشغيل | 🔴 .ذكاء إيقاف — التحكم للمطور', '🔎 .بحث سؤالك — إجابة نصية مع المصادر، ويعمل ببحث بديل عند تعطل Gemini'] },
  { icon: '📜', title: 'قوانين المجموعة', lines: ['📜 .قوانين — عرض قوانين المجموعة'] }
], botName);

const gamesMenu = botName => menuFrame('قائمة الألعاب', 'التحديات والترفيه', [
  { icon: '🎮', title: 'الألعاب المتاحة', lines: ['🎯 .خمن — لعبة تخمين شخصية أنمي بلوحة تحكم', '❎ .اكس اوه — لوحة 3×3 وأزرار', '♟️ .شطرنج @عضو — لوحة شطرنج واختيار النقلات', '🎲 .لودو @لاعبين — لوحة النرد والقطع', '🃏 .يوغي @خصم — لوحة أوراق وأزرار المبارزة', '🎭 .بكاسا — لعبة الجاسوس (الكلمة السرية والتصويت)', '🏆 .مسابقة — اختر نوع المسابقة من 10 أنواع', '🛑 .انهاء_مسابقة — إيقاف المسابقة للمشرفين'] },
  { icon: '🎛️', title: 'لوحة التحكم', lines: ['🖱️ كل الألعاب تعرض لوحة مرئية وأزرارًا وقوائم اختيار داخل واتساب.', '⌨️ تظل الأوامر النصية متاحة كطريقة بديلة عند عدم ظهور الأزرار.'] },
  { icon: '🏆', title: 'الجوائز', lines: ['🏆 جائزة الفوز في كل لعبة: 20 ج', '❤️ القلوب خاصة بلعبة التخمين فقط'] },
  { icon: '✋', title: 'المشاركة والتحكم', lines: ['🚪 .انسحب — الخروج من لعبة التخمين أو إكس أو', '🛑 .انهاء — إنهاء اللعبة'] }
], botName);

export async function generalCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];
  const db = getDB();
  const botName = db.botName || config.name;

  if (['.اوامر', '.الأوامر', '.الاوامر'].includes(trimmed)) {
    await sock.sendMessage(jid, { text: commandHub(botName) });
    return true;
  }
  if (['.رئيسية', '.رئيسيه'].includes(trimmed)) {
    await sock.sendMessage(jid, { text: mainMenu(botName) });
    return true;
  }
  if (trimmed === '.الألعاب' || trimmed === '.الالعاب') {
    await sock.sendMessage(jid, { text: gamesMenu(botName) });
    return true;
  }
  if (trimmed === '.بنك') {
    const user = getUser(sender);
    const infinite = isDeveloper(sender);
    await sock.sendMessage(jid, {
      text: menuFrame('البنك والمحفظة', 'إدارة أموالك', [
        { icon: '🏦', title: 'الخدمات البنكية', lines: ['🏦 .بنك — عرض البنك وقائمة الخدمات', '💵 .محفظه — عرض رصيد المحفظة', '💸 .تحويل مبلغ-@شخص — تحويل الأموال'] },
        { icon: '💰', title: 'رصيدك الحالي', lines: [`🏦 البنك: ${infinite ? '∞' : user.bank} ج`, `💵 المحفظة: ${infinite ? '∞' : user.wallet} ج`, `💎 الإجمالي: ${infinite ? '∞' : Number(user.bank || 0) + Number(user.wallet || 0)} ج`] }
      ], botName)
    });
    return true;
  }


  if (trimmed === '.اداره' || trimmed === '.إدارة') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ قائمة إدارة WABAM للمطور فقط.' });
      return true;
    }
    await sock.sendMessage(jid, { text: menuFrame('إدارة الجروبات', 'أوامر الإدارة بدون إدارة المطورين', [
      { icon: '🛡️', title: 'إدارة المجموعة', lines: ['🔇 .كتم-@عضو | 🔊 .فك_كتم-@عضو | 🚪 .طرد-@عضو', '🔒 .كتمل الجروب | 🔓 .فك الجروب', '📢 .منشن [1-10] — منشن جميع الأعضاء الحقيقيين', '📊 .احصائيات — إحصائيات المجموعة', '👑 .ترقيه 45-49 — ترقية عضو حسب الصلاحية', '📜 .قوانين — عرض القوانين', '👤 .معلومات — بيانات عضو بالرد/المنشن، أو ابحث عن رقم في الخاص مع الصورة والبيانات', '👋 .ترحيب تشغيل/إيقاف — التحكم في الترحيب', '🔗 .رابط — رابط دعوة المجموعة', '🛡️ .تنزيل_مشرف — محاولة تنزيل مشرف (للرقم الأساسي)', '⭐ .تحديد الأساسي — تعيين الجروب الأساسي', '📥 .تحديد الاستقبال — تعيين جروب الاستقبال', '📋 .تحقق — فحص الأعضاء والألقاب', '🧹 .تنظيف [عدد] — حذف رسائل البوت المسجلة'] },
      { icon: '📜', title: 'القوانين والمحتوى', lines: ['✏️ .تعديل القوانين قانون 1 | قانون 2 — تعديل القوانين', '♻️ .تعديل القوانين افتراضي — استعادة القوانين', '🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة', '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀', '🚫 .ممنوعات — عرض الكلمات والرموز الممنوعة'] },
      { icon: '⚙️', title: 'أدوات WABAM', lines: ['✏️ .تغير اسم الاسم الجديد — تغيير اسم البوت', '📦 .الباقه [أرقام] — دعوة أشخاص للباقة', '📦 .اختار باقه — دعوة أعضاء من المجموعة', '🖼️ .عرض — إعادة إرسال الوسائط المحفوظة', '🎞️ .ملصق — صنع ملصق من فيديو بالرد عليه', '🍥 .سؤال | ✍️ .اجابة — سؤال الأنمي', '🏆 .مسابقة [1-10] — تشغيل مسابقة', '🛠️ .تنصيب — ربط رقم ثانوي'] }
    ], botName) });
    return true;
  }

  if (trimmed === '.المطور') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ هذه القائمة للمطورين فقط.' });
      return true;
    }
    await sock.sendMessage(jid, { text: menuFrame('لوحة المطور', 'أوامر الإدارة والتحكم', [
      { icon: '👑', title: 'إدارة المطورين', lines: ['👨‍💻 .اضافه مطور @عضو — إضافة مطور جديد'] },
      { icon: '📜', title: 'القوانين والمحتوى', lines: ['✏️ .تعديل القوانين قانون 1 | قانون 2 — تعديل قوانين الجروب', '♻️ .قوانين افتراضي — استرجاع القوانين الافتراضية', '🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة', '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀', '🚫 .ممنوعات — عرض الكلمات والرموز الممنوعة'] },
      { icon: '🛡️', title: 'إدارة المجموعة', lines: ['🔇 .كتم-@عضو | 🔊 .فك كتم-@عضو | 🚪 .طرد-@عضو', '🔒 .كتمل الجروب | 🔓 .فك الجروب', '📢 .منشن [1-10] — منشن جماعي للأعضاء', '📊 .احصائيات — إحصائيات المجموعة والنشاط', '👑 .ترقيه 48 — ترقية عضو بالرد عليه إلى رتبة من 45 إلى 49', '📜 .قوانين — عرض قوانين المجموعة', '👤 .معلومات — بيانات عضو بالرد/المنشن، أو ابحث عن رقم في الخاص مع الصورة والبيانات', '👋 .ترحيب تشغيل/إيقاف — التحكم في الترحيب', '🔗 .رابط — رابط دعوة المجموعة', '🛡️ .تنزيل_مشرف — محاولة تنزيل صلاحية مشرف (حسب صلاحيات واتساب)', '🧭 .تحديد الأساسي — تعيين الجروب الأساسي', '👋 .تحديد الاستقبال — تعيين جروب الاستقبال', '📋 .تحقق — طلب تسجيل الألقاب من الأعضاء غير المسجلين', '🧹 .تنظيف [عدد] — تنظيف رسائل البوت'] },
      { icon: '⚙️', title: 'إعدادات البوت', lines: ['✏️ .تغير اسم الاسم الجديد — تغيير اسم البوت', '📦 .الباقه [أرقام] — دعوة أشخاص محددين لباقة طاعة الله المجانية', '📦 .اختار باقه — دعوة عدد عشوائي من أعضاء المجموعة', '🖼️ .عرض — إعادة إرسال الوسائط المحفوظة', '🎞️ .ملصق — صنع ملصق متحرك من فيديو بالرد عليه', '🍥 .سؤال | ✍️ .اجابة — لعبة سؤال الأنمي', '🏆 .مسابقة [1-10] — تشغيل مسابقة من النوع المختار', '🛠️ .تنصيب — ربط رقم ثانوي بكلمة سر من تيليجرام'] }
    ], botName) });
    return true;
  }

  if (trimmed === '.صلاه' || trimmed === '.مواقيت الصلاة') {
    try {
      const schedule = await getPrayerSchedule();
      const t = schedule.timings;
      await sock.sendMessage(jid, {
        text: [
          '🌅 مواقيت الصلاة — ' + config.prayerCityLabel,
          '📅 التاريخ: ' + schedule.date,
          '🌄 الفجر: ' + formatPrayerTime(t.Fajr),
          '☀️ الظهر: ' + formatPrayerTime(t.Dhuhr),
          '🌤️ العصر: ' + formatPrayerTime(t.Asr),
          '🌇 المغرب: ' + formatPrayerTime(t.Maghrib),
          '🌙 العشاء: ' + formatPrayerTime(t.Isha)
        ].join('\n')
      });
    } catch {
      await sock.sendMessage(jid, { text: '❌ تعذر جلب مواقيت الصلاة الآن. حاول مرة أخرى لاحقًا.' });
    }
    return true;
  }

  if (cmd === '.حاله') {
    await sock.sendMessage(jid, { text: '🟢 البوت يعمل\n⏱️ مدة التشغيل: ' + Math.floor(process.uptime()) + ' ثانية' });
    return true;
  }
  if (await mediaSearchCommand(sock, m, text)) return true;

  if (cmd === '.عرض') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر عرض الوسائط للمطورين فقط.' });
      return true;
    }
    return showMedia(sock, m);
  }

  if (cmd === '.ملصق') {
    return createVideoSticker(sock, m);
  }



  if (cmd === '.احصائيات') {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '📊 الإحصائيات متاحة داخل المجموعات فقط.' });
      return true;
    }
    const stats = db.messageStats?.[jid] || { total: 0, members: {}, daily: {} };
    const today = stats.daily?.[cairoDateKey()] || { total: 0, members: {} };
    const top = Object.entries(stats.members || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const lines = top.length ? top.map(([id, count], index) => `${['🥇','🥈','🥉'][index]} @${id.split('@')[0]} — ${count} رسالة`).join('\n') : 'لا توجد بيانات نشاط اليوم بعد.';
    const date = new Date().toLocaleDateString('ar-EG', { timeZone: config.timezone });
    await sock.sendMessage(jid, { text: `📊 إحصائيات النشاط\n📅 التاريخ: ${date}\n💬 إجمالي رسائل المجموعة: ${stats.total || 0}\n📨 رسائل اليوم: ${today.total || 0}\n🏆 أكثر 3 أعضاء إرسالًا للرسائل إجمالًا:\n${lines}`, mentions: top.map(([id]) => id) });
    return true;
  }

  if (cmd === '.معلومات') {
    if (jid.endsWith('@g.us')) {
      const target = getTargetJid(m);
      if (!target) {
        await sock.sendMessage(jid, { text: '👤 استخدم .معلومات بالرد على رسالة العضو أو مع منشن له.' }, { quoted: m });
        return true;
      }
      await sendProfile(sock, m, target);
      return true;
    }

    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) {
      await sock.sendMessage(jid, { text: '📩 استخدم أمر .معلومات في الخاص مع رقم الهاتف المطلوب.' }, { quoted: m });
      return true;
    }

    const rawInput = trimmed.slice('.معلومات'.length).trim();
    const westernInput = rawInput.replace(/[٠-٩۰-۹]/g, digit => {
      const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
      return String(arabic >= 0 ? arabic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
    });
    const isPhoneJid = /@(s\.whatsapp\.net|c\.us)$/i.test(westernInput);
    const isLid = /@lid$/i.test(westernInput);
    let number = westernInput
      .replace(/^(?:https?:\/\/)?(?:www\.)?wa\.me\//i, '')
      .replace(/@(s\.whatsapp\.net|c\.us)$/i, '')
      .replace(/[\s().-]/g, '')
      .replace(/[^+\d]/g, '');
    number = number.replace(/^\+/, '');
    if (number.startsWith('00')) number = number.slice(2);
    else if (number.startsWith('0')) number = '20' + number.slice(1);
    else if (number.length === 10 && number.startsWith('1')) number = '20' + number;

    if (isLid || !/^\d{8,15}$/.test(number) || (!rawInput && !isPhoneJid)) {
      await sock.sendMessage(jid, {
        text: '⚠️ اكتب رقم الهاتف بصيغة دولية أو محلية مصرية، أو أرسل رابط wa.me.\nأمثلة:\n.معلومات +2010xxxxxxxx\n.معلومات 010xxxxxxxx\n.معلومات 0044xxxxxxxxxx'
      }, { quoted: m });
      return true;
    }

    if (!isDeveloper(sender) && !consumeInfoAccess(sender)) {
      await sock.sendMessage(jid, { text: '🔒 أمر المعلومات في الخاص يحتاج كود استخدام لمرة واحدة.\n👨‍💻 تواصل مع المطور للحصول على كود خاص بك.' }, { quoted: m });
      return true;
    }

    if (typeof sock.onWhatsApp !== 'function') {
      await sock.sendMessage(jid, { text: '❌ فحص أرقام واتساب غير متاح حاليًا.' }, { quoted: m });
      return true;
    }

    try {
      const matches = await sock.onWhatsApp(number);
      const account = Array.isArray(matches) ? matches.find(item => item?.exists && item?.jid) : null;
      if (!account) {
        await sock.sendMessage(jid, { text: '❌ الرقم +' + number + ' لا يظهر كحساب واتساب متاح.' }, { quoted: m });
        return true;
      }

      const target = account.jid;
      const targetNumber = String(target).split('@')[0].split(':')[0].replace(/\D/g, '') || number;
      let resolvedWhatsAppId = account.lid || '';
      if (!resolvedWhatsAppId) {
        try { resolvedWhatsAppId = await sock.signalRepository?.lidMapping?.getLIDForPN?.(target) || ''; } catch {}
      }

      const users = Object.entries(db.users || {});
      const savedEntry = users.find(([key]) =>
        key.split('@')[0].split(':')[0].replace(/\D/g, '') === targetNumber
      ) || users.find(([key]) => key === resolvedWhatsAppId);
      const savedUser = savedEntry?.[1];
      const developer = isDeveloper(target) || isDeveloper(resolvedWhatsAppId);

      let picture = null;
      for (const candidate of [...new Set([target, resolvedWhatsAppId].filter(Boolean))]) {
        try {
          picture = await sock.profilePictureUrl(candidate, 'image');
          if (picture) break;
        } catch {}
      }

      const lines = [
        '🔎 ═══ معلومات واتساب ═══',
        '📱 الرقم: +' + targetNumber,
        '🟢 حساب واتساب: موجود',
        '🖼️ صورة الحساب: ' + (picture ? 'متاحة' : 'غير متاحة بسبب إعدادات الخصوصية أو عدم توفرها'),
        '🆔 معرف واتساب: ' + (savedUser?.whatsappId || resolvedWhatsAppId || 'غير متاح'),
        '👑 الصفة: ' + (developer ? 'المطور 👑' : 'عضو')
      ];
      if (account.name) lines.push('👤 الاسم الظاهر: ' + String(account.name).slice(0, 80));
      if (savedUser) {
        lines.push(
          '━━━━━━━━━━━━━━',
          '🌌 بطاقة WABAM',
          '🏷️ اللقب: ' + (savedUser.nickname || 'عضو'),
          '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[Number(savedUser.rank)] || 'غير محددة')),
          '⭐ نقاط الخبرة: ' + Number(savedUser.xp || 0)
        );
      } else {
        lines.push('ℹ️ لا توجد بطاقة عضوية محفوظة لهذا الرقم في WABAM.');
      }

      const response = lines.join('\n');
      if (picture) await sock.sendMessage(jid, { image: { url: picture }, caption: response }, { quoted: m });
      else await sock.sendMessage(jid, { text: response }, { quoted: m });
    } catch (error) {
      console.error('Private number information:', error?.stack || error?.message || error);
      await sock.sendMessage(jid, { text: '❌ تعذر جلب معلومات الرقم الآن. تأكد من الرقم وحاول لاحقًا.' }, { quoted: m });
    }
    return true;
  }
  if ((cmd === '.تفعيل' || cmd === '.ايقاف') && trimmed.includes('الصلاة')) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ للمطورين فقط.' });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '🕌 الأمر داخل المجموعة فقط.' });
      return true;
    }
    const group = getDB();
    group.groups[jid] ||= {};
    group.groups[jid].prayerEnabled = cmd === '.تفعيل';
    saveDB(group);
    await sock.sendMessage(jid, { text: cmd === '.تفعيل' ? '🕌 تم تفعيل تنبيهات الصلاة للمجموعة.' : '🔕 تم إيقاف تنبيهات الصلاة.' });
    return true;
  }
  return false;
}
