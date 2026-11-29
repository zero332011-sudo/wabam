import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper, hasRankPermission, isOwner } from '../utils/permissions.js';
import { showMedia } from '../system/media.js';
import { getPrayerSchedule } from '../system/prayer.js';
import fs from 'node:fs/promises';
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

const menuFrame = (title, subtitle, sections) => [
  '🌌═══════════════════════',
  '                       ✨ WABAM ✨',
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

const commandHub = () => menuFrame('القائمة الرئيسية', 'القوائم المتاحة', [
  { icon: '📋', title: 'قوائم WABAM', lines: ['👤 .رئيسيه — أوامر الأعضاء', '🎮 .الألعاب — قائمة الألعاب', '🏦 .بنك — البنك والمحفظة'] }
]);

const mainMenu = () => menuFrame('القائمة الرئيسية', 'أوامر الأعضاء', [
  { icon: '👤', title: 'بطاقتك', lines: ['👤 .معلومات — بطاقة العضو', '🏷️ .لقبي — تغيير لقبك (أول مرة مجانًا، ثم 50 ج)'] },
  { icon: '💍', title: 'الترفيه', lines: ['💍 .زواج — اختيار عضوين', '💔 .طلاق — اختيار عضوين', '📊 .احصائيات — إحصائيات الجروب'] },
  { icon: '🕌', title: 'الصلاة', lines: ['🌅 .صلاه — مواقيت سوهاج'] },
  { icon: '🍥', title: 'الأنمي', lines: ['🍥 .انمي — مكتبة الأنمي'] },
  { icon: '🏅', title: 'الرتب', lines: ['🏅 .ترقيه — ترقية عضو برقم الرتبة من 1 إلى 50\n┊ 📜 .الرتب — عرض الرتب الخمسين'] }
]);

const gamesMenu = () => menuFrame('قائمة الألعاب', 'التحديات والترفيه', [
  { icon: '🎮', title: 'الألعاب المتاحة', lines: ['🎯 .خمن — تخمين شخصية أنمي خلال 30 ثانية', '❎ .xo — لعبة إكس أو بين عضوين', '🕵️ .الجاسوس — لعبة اكتشاف الجاسوس (تسجيل دقيقة + 5 دقائق تصويت)'] },
  { icon: '🏆', title: 'الجوائز', lines: ['🏆 جائزة الفوز في كل لعبة: 20 ج', '❤️ القلوب خاصة بلعبة التخمين فقط'] },
  { icon: '✋', title: 'طريقة المشاركة', lines: ['✋ أرسل «تم» أو استخدم المنشن/الرد', '🕵️ في الجاسوس: .تصويت رقم ثم .كلمه رقم'] }
]);

export async function generalCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.participant || jid;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];
  const db = getDB();
  const botName = db.botName || config.name;

  if (['.اوامر', '.الأوامر', '.الاوامر'].includes(trimmed)) {
    await sock.sendMessage(jid, { text: commandHub(botName) });
    return true;
  }
  if (['.رئيسية', '.رئيسيه'].includes(trimmed)) {
    await sock.sendMessage(jid, { text: mainMenu() });
    return true;
  }
  if (trimmed === '.الألعاب' || trimmed === '.الالعاب') {
    await sock.sendMessage(jid, { text: gamesMenu() });
    return true;
  }
  if (trimmed === '.بنك') {
    const user = getUser(sender);
    const infinite = isDeveloper(sender);
    await sock.sendMessage(jid, {
      text: menuFrame('البنك والمحفظة', 'إدارة أموالك', [
        { icon: '🏦', title: 'الخدمات البنكية', lines: ['🏦 .بنك — عرض البنك وقائمة الخدمات', '💵 .محفظه — عرض رصيد المحفظة', '💸 .تحويل مبلغ-@شخص — تحويل الأموال'] },
        { icon: '💰', title: 'رصيدك الحالي', lines: [`🏦 البنك: ${infinite ? '∞' : user.bank} ج`, `💵 المحفظة: ${infinite ? '∞' : user.wallet} ج`, `💎 الإجمالي: ${infinite ? '∞' : Number(user.bank || 0) + Number(user.wallet || 0)} ج`] }
      ])
    });
    return true;
  }

  if (trimmed === '.المطور') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ هذه القائمة للمطورين فقط.' });
      return true;
    }
    await sock.sendMessage(jid, { text: menuFrame('لوحة المطور', 'أوامر الإدارة والتحكم', [
      { icon: '👑', title: 'إدارة المطورين', lines: ['👨‍💻 .اضافه مطور @عضو'] },
      { icon: '🧩', title: 'إدارة المحتوى', lines: ['🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة', '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀', '🏷️ .اضافه ملصق | .حذف ملصق (بالرد على الملصق)', '🎴 .ملصق — إرسال الملصقات التي جُمعت من قنوات واتساب'] },
      { icon: '🛡️', title: 'إدارة المجموعة', lines: ['🔇 .كتم-@عضو | 🔊 .فك كتم-@عضو | 🚪 .طرد-@عضو', '🔒 .كتمل الجروب | 🔓 .فك الجروب', '📢 .منشن 1-10 @عضو — تكرار الإشارة داخل المجموعة'] },
      { icon: '⚙️', title: 'إعدادات البوت', lines: ['🖼️ .عرض — إعادة إرسال الوسائط المحفوظة', '✏️ .اسم الاسم الجديد — تغيير اسم البوت'] }
    ]) });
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
  if (cmd === '.ملصق') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر الملصقات للمطورين فقط.' });
      return true;
    }
    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) {
      await sock.sendMessage(jid, { text: '📩 استخدم .ملصق في الخاص مع البوت حتى تصلك الملصقات.' });
      return true;
    }
    const stickers = [...(db.stickerArchive || [])].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    if (!stickers.length) {
      await sock.sendMessage(jid, { text: '🎴 لم تُحفظ ملصقات من قنوات واتساب بعد. أضف رقم البوت إلى قناة الملصقات، وسيحفظ الملصقات الجديدة التي يستطيع استقبالها.' });
      return true;
    }
    await sock.sendMessage(jid, { text: '🎴 جارٍ إرسال ' + stickers.length + ' ملصق محفوظ من قنوات واتساب...' });
    let sent = 0, failed = 0;
    for (const item of stickers) {
      try {
        const sticker = await fs.readFile(item.filePath);
        await sock.sendMessage(jid, { sticker });
        sent++;
      } catch (error) {
        failed++;
        console.error('Send archived sticker:', item.messageId, error?.message || error);
      }
    }
    await sock.sendMessage(jid, { text: '✅ انتهى إرسال الملصقات.\n🎴 تم الإرسال: ' + sent + '\n⚠️ تعذر إرسال: ' + failed });
    return true;
  }
  if (cmd === '.عرض') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر عرض الوسائط للمطورين فقط.' });
      return true;
    }
    return showMedia(sock, m);
  }

  if (cmd === '.منشن' || cmd === '.منشنن') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر المنشن للمطورين فقط.' });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '📢 استخدم الأمر داخل المجموعة فقط.' });
      return true;
    }
    const args = trimmed.split(/\s+/);
    const count = args[1] && /^\d+$/.test(args[1]) ? Number(args[1]) : 1;
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      await sock.sendMessage(jid, { text: '⚠️ الحد المسموح من 1 إلى 10 إشارات في الرسالة الواحدة.' });
      return true;
    }
    let target = getTargetJid(m);
    if (!target && args[2] && /^\+?\d{8,15}$/.test(args[2])) target = args[2].replace(/\D/g, '') + '@s.whatsapp.net';
    if (!target) {
      await sock.sendMessage(jid, { text: '📌 اعمل منشن للعضو أو رد على رسالته.\nمثال: .منشن 5 @عضو' });
      return true;
    }
    const mention = '@' + target.split('@')[0].split(':')[0];
    await sock.sendMessage(jid, { text: '📢 تنبيه للمجموعة\n' + Array(count).fill(mention).join(' '), mentions: Array(count).fill(target) });
    return true;
  }

  if (cmd === '.احصائيات') {
    if (!hasRankPermission(sender)) {
      await sock.sendMessage(jid, { text: '⛔ صلاحية الإحصائيات للرتب من 43 إلى 50 والمطورين فقط.' });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '📊 الإحصائيات متاحة داخل المجموعات فقط.' });
      return true;
    }
    const stats = db.messageStats?.[jid] || { total: 0, members: {}, daily: {} };
    const today = stats.daily?.[cairoDateKey()] || { total: 0, members: {} };
    const top = Object.entries(today.members || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const lines = top.length ? top.map(([id, count], index) => `${['🥇','🥈','🥉'][index]} @${id.split('@')[0]} — ${count} رسالة`).join('\n') : 'لا توجد بيانات نشاط اليوم بعد.';
    const date = new Date().toLocaleDateString('ar-EG', { timeZone: config.timezone });
    await sock.sendMessage(jid, { text: `📊 إحصائيات النشاط\n📅 التاريخ: ${date}\n💬 إجمالي رسائل المجموعة: ${stats.total || 0}\n📨 رسائل اليوم: ${today.total || 0}\n🏆 أكثر 3 أعضاء نشاطًا اليوم:\n${lines}`, mentions: top.map(([id]) => id) });
    return true;
  }

  if (cmd === '.معلومات') {
    const target = getTargetJid(m) || m.key.participantPn || m.key.participantAlt || sender;
    const user = getUser(target);
    const developer = isDeveloper(target);
    if (developer) { user.rank = 50; db.users[target] = user; saveDB(db); }
    const rank = developer ? 'الإمبراطور 👑' : (ranks[Number(user.rank)] || 'غير محددة');
    const caption = `👤 بطاقة العضو\n━━━━━━━━━━━━━━\n🏷️ اللقب: ${user.nickname}\n📱 الرقم/المعرف: ${target.split('@')[0]}\n👑 الرتبة: ${rank} (${developer ? 50 : user.rank}/50)\n⭐ XP: ${user.xp || 0}\n━━━━━━━━━━━━━━\n🏦 البنك: ${developer ? '∞' : user.bank} ج\n💵 المحفظة: ${developer ? '∞' : user.wallet} ج`;
    await sock.sendMessage(jid, { text: caption, mentions: [target] });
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
