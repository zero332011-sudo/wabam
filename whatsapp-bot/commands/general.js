import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper, hasRankPermission, isOwner } from '../utils/permissions.js';
import { showMedia, createVideoSticker, extractAudioFromVideo } from '../system/media.js';
import { mediaSearchCommand } from '../system/mediaSearch.js';
import { getPrayerSchedule } from '../system/prayer.js';
import { sendProfile } from '../system/profile.js';
import { consumeInfoAccess } from '../system/infoAccess.js';
import { getUserTimeZone } from '../system/worldTime.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';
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

const primaryLine = () => process.env.PRIMARY_BOT_NUMBER ? `\\n\\n⭐ الرقم الأساسي لـ SON Malek: +${process.env.PRIMARY_BOT_NUMBER}\\n🔗 https://wa.me/${process.env.PRIMARY_BOT_NUMBER}` : '';

const menuFrame = (title, subtitle, sections, botName = 'SON Malek') => [
  `🌀 ${botName} | ${title}`,
  subtitle ? `└ ${subtitle}` : '',
  '',
  ...sections.flatMap((section, index) => [
    `${section.icon} ${section.title}`,
    ...section.lines.map(line => `• ${line}`),
    ...(index < sections.length - 1 ? [''] : [])
  ]),
  '',
  '— SON Malek —'
].filter(Boolean).join('\n');

const commandHub = botName => menuFrame('القائمة الرئيسية', 'القوائم المتاحة', [
  { icon: '📋', title: 'قوائم SON Malek', lines: ['📋 .رئيسيه — القائمة الرئيسية وأوامر الأعضاء', '🛡️ .اداره — إدارة المجموعة', '🍥 .انمي — قائمة الأنمي والحلقات', '🎮 .الألعاب — قائمة الألعاب', '🌐 .رابط الموقع — فتح موقع SON Malek', '🏦 .بنك — البنك والمحفظة'] }
], botName);

const mainMenu = (botName, privateChat = false) => menuFrame('القائمة الرئيسية', 'أوامر الأعضاء', [
  { icon: '👤', title: 'ملفك الشخصي', lines: ['🏷️ .لقب — عرض لقبك أو لقب عضو بالرد/المنشن', '✏️ .لقبي اللقب — تسجيل لقبك في نفس الرسالة (أول مرة مجانًا، ثم 50 ج)', '👤 .بروفايل — عرض ملفك الشخصي أو ملف عضو بالرد/المنشن', '🖼️ .تعديل بروفايل — تغيير صورتك الشخصية', '🌍 .توقيت — اختيار توقيتك المحلي', '🌍 .توقيت_الجروب — ضبط توقيت المجموعة للمشرفين', '🕒 .وقتي — عرض ساعتك المحلية', '🛒 .متجر — متجر الممتلكات | .ممتلكاتي — مقتنياتك', '👤 .معلومات — بياناتك أو بيانات عضو بالرد/المنشن، أو ابحث عن رقم في الخاص'] },
  { icon: '📖', title: 'القرآن الكريم', lines: ['📖 .قرآن — اختيار التلاوة الصوتية أو النص القرآني'] },
  { icon: '🍥', title: 'الأنمي', lines: ['🍥 .انمي — مكتبة الأنمي والحلقات', '🌐 https://son.fadehost.app/anime.html', '🍥 .سؤال | ✍️ .اجابة — سؤال الأنمي'] },
  { icon: '💍', title: 'الترفيه والتواصل', lines: ['💍 .زواج — قرعة زواج ترفيهية', '💔 .طلاق — قرعة طلاق ترفيهية'] },
  { icon: '📈', title: 'التفاعل والإنجازات', lines: ['⭐ .نقاطي — نقاط خبرتك ورسائلك', '🏆 .متصدرين — أفضل 10 أعضاء نشاطًا', '🎖️ .انجازاتي — ملخص إنجازاتك', '👑 .رتب — عرض الرتب الخمسين', '⬆️ .ترقيه — ترقية عضو حسب الصلاحية', '🎁 .مكافأة — استلام 20 ج يوميًا'] },
  { icon: '🎞️', title: 'الوسائط', lines: ['🖼️ .ملصق — رد على صورة أو فيديو أو صوت لإنشاء ملصق؛ للفيديو اختر المقطع مثل .ملصق 10-16 (بحد أقصى 6 ثوانٍ)', '🎧 .استخراج_صوت — رد على فيديو لإرسال صوته كملف صوتي'] },
  { icon: '🤖', title: 'الذكاء الاصطناعي والبحث', lines: ['🤖 .ذكاء — عرض حالة الذكاء الاصطناعي', '🟢 .ذكاء تشغيل | 🔴 .ذكاء إيقاف — التحكم للمطور أو مشرف الجروب', '💬 عند التشغيل اكتب «بوت» قبل السؤال ليجيب الذكاء الاصطناعي', '🔎 .بحث سؤالك — إجابة نصية مع المصادر، ويعمل ببحث بديل عند تعطل Gemini'] },
  { icon: '📜', title: 'قوانين المجموعة', lines: ['📜 .القوانين — عرض القوانين، والتعديل للمطور أو مشرف الجروب بصيغة .القوانين قانون 1 | قانون 2'] },
  ...(privateChat ? [{ icon: '📩', title: 'خدمات الخاص', lines: ['🛠️ .تنصيب — طلب ربط رقم واتساب جديد'] }] : [])
], botName);

const gamesMenu = botName => menuFrame('الألعاب', 'ألعاب تفاعلية داخل محادثة واتساب', [
  { icon: '🎮', title: 'ألعاب المجموعة', lines: ['❎ .اكس اوه @الخصم — إكس أو', '♟️ .شطرنج @الخصم — شطرنج تفاعلي', '🎲 .لودو @لاعب — لودو حتى 4 لاعبين', '🕵️ .بكاسا — لعبة الجاسوس والتصويت', '🃏 .يوغي @الخصم — مبارزة بطاقات', '🧩 .خمن @لاعب — تحدي تخمين الأنمي'] },
  { icon: '🎛️', title: 'اختصارات التحكم', lines: ['📋 .الألعاب — فتح لوحة الألعاب التفاعلية', '🌐 https://son.fadehost.app/games.html', '🛑 .انهاء — إنهاء اللعبة التي بدأتها', '🚪 .انسحب — الانسحاب من اللعبة إذا كانت تدعم ذلك'] },
  { icon: 'ℹ️', title: 'طريقة اللعب', lines: ['الألعاب التفاعلية تعمل من رسائل وأزرار واتساب، ولا تحتاج إلى تنزيل ملف أو فتح رابط.', 'الألعاب التي تحتاج خصمًا تبدأ بذكره في الأمر.'] }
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
    await sock.sendMessage(jid, { text: mainMenu(botName, !jid.endsWith('@g.us')) });
    return true;
  }
  if (['.الألعاب', '.الالعاب', '.العاب', '.غرف', '.الغرف'].includes(trimmed)) {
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
    await sock.sendMessage(jid, { text: menuFrame('إدارة الجروبات', 'أوامر إدارة المجموعة', [
      { icon: '🛡️', title: 'إدارة الأعضاء', lines: [
        '🛡️ .اداره — عرض قائمة إدارة الجروبات',
        '🔇 .كتم-@عضو — كتم عضو',
        '🔊 .فك_كتم-@عضو — فك الكتم',
        '🚪 .طرد-@عضو — إزالة عضو',
        '📢 .منشن [1-10] — منشن حقيقي للأعضاء',
        '🏆 .مسابقة [1-10] — تشغيل مسابقة'
      ] },
      { icon: '⚙️', title: 'إعدادات المجموعة', lines: [
        '🔒 .كتمل الجروب — قفل المجموعة',
        '🔓 .فك الجروب — فتح المجموعة',
        '📊 .احصائيات — إحصائيات المجموعة',
        '🔗 .رابط — جلب رابط المجموعة',
        '⭐ .تحديد الأساسي — تحديد الجروب الأساسي',
        '📥 .تحديد الاستقبال — تحديد جروب الاستقبال',
        '📋 .تحقق — طلب تسجيل ألقاب الأعضاء غير المسجلين في الاستقبال'
      ] },
      { icon: '🧰', title: 'أدوات البوت', lines: [
        '🛡️ .مشرف — ترقية عضو لمشرف بالمنشن أو الرد', '⬇️ .الغاء مشرف — إرجاع المشرف لعضو عادي', '📝 .تعديل الوصف — عرض الوصف الحالي أو تغييره', '🛡️ .تنزيل_مشرف — محاولة تنزيل مشرف بالرد أو المنشن',
        '🧹 .تنظيف — تنظيف ملفات الاستضافة المؤقتة (يُستخدم في الخاص)',
        '🖼️ .عرض — إعادة إرسال الوسائط المحفوظة',
        '🎞️ .ملصق — رد على صورة أو فيديو أو ملصق أو صوت؛ للفيديو .ملصق 10-16 يحدد الثواني، والصوت يرسل منفصلًا',
        '🎧 .استخراج_صوت — رد على فيديو لاستخراج الصوت منه'
      ] },
      { icon: '🌐', title: 'معلومات وخدمات المجموعة', lines: [
        '🌐 .رابط الموقع — رابط موقع SON Malek', '🌍 .دول — عدد المستخدمين حسب الدولة',
        '📇 .معلومات المطور — عرض بيانات المطور', '📢 .نشر النص — نشر داخل الجروب للمشرف، أو النشر الموسع للمطور'
      ] },
      { icon: '📜', title: 'القوانين والمحتوى', lines: [
        '🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة', '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀'
      ] }
    ], botName) });
    return true;
  }

  if (trimmed === '.المطور') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ هذه القائمة للمطور أو لمشرفي الجروب فقط.' });
      return true;
    }
    await sock.sendMessage(jid, { text: menuFrame('لوحة المطور', 'أوامر المطور فقط', [
      { icon: '👑', title: 'إدارة المطور', lines: [
        '👨‍💻 .اضافه مطور @عضو — إضافة مطور مع تأكيد (للمطور المعتمد فقط)',
        '📞 .تغير الرقم الرقم | رسالة — تغيير رقم التواصل ورسالة المطور',
        '👥 .جروبات — عرض جروبات رقم البوت الحالي وروابطها',
        '✏️ .تغير الاسم الاسم — تغيير اسم هذه النسخة (الاسم القديم .اسم البوت ما زال يعمل)',
        '✏️ .تعديل بيانات الاسم | السن — تعديل بيانات المطور (الأمر القديم ما زال يعمل)',
      ] },
      { icon: '📜', title: 'القوانين والمحتوى', lines: [
        '🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة',
        '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀'
      ] }
    ], botName) });
    return true;
  }

  if (trimmed === '.صلاه' || trimmed === '.مواقيت الصلاة') {
    try {
      const location = getUserTimeZone(getUser(sender));
      const schedule = await getPrayerSchedule(location.prayerCity, location.country);
      const t = schedule.timings;
      await sock.sendMessage(jid, {
        text: [
          '🌅 مواقيت الصلاة — ' + location.city,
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
    await sendProfile(sock, m, getTargetJid(m) || (jid.endsWith('@g.us') ? m.key.participant || sender : sender));
    await sock.sendMessage(jid, { text: '🟢 SON Malek يعمل\n⏱️ مدة التشغيل: ' + Math.floor(process.uptime()) + ' ثانية' }, { quoted: m });
    return true;
  }
  if (await mediaSearchCommand(sock, m, text)) return true;

  if (cmd === '.عرض') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ أمر عرض الوسائط للمطورين فقط.' });
      return true;
    }
    return showMedia(sock, m);
  }

  if (cmd === '.استخراج_صوت' || cmd === '.صوت_الفيديو' || trimmed.startsWith('.استخراج صوت')) {
    return extractAudioFromVideo(sock, m);
  }

  if (cmd === '.ملصق' || trimmed.startsWith('.اضافه ملصق')) {
    return createVideoSticker(sock, m, trimmed);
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
          '🌀 بطاقة SON Malek',
          '🏷️ اللقب: ' + (savedUser.nickname || 'عضو'),
          '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[Number(savedUser.rank)] || 'غير محددة')),
          '⭐ نقاط الخبرة: ' + Number(savedUser.xp || 0)
        );
      } else {
        lines.push('ℹ️ لا توجد بطاقة عضوية محفوظة لهذا الرقم في SON Malek.');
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
    if (!(await canUseDeveloperTools(sock, m, sender))) {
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
