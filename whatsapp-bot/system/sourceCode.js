import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

const CODE_ENTRIES = [
  { key: 'شطرنج', title: '♟️ الشطرنج', description: 'واجهة HTML وقواعد لعبة الشطرنج وأمر تشغيلها.', files: ['games-app/public/chess.html', 'whatsapp-bot/games/chess.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'لودو', title: '🎲 لودو', description: 'محرك لودو وواجهة اللعب وكود إدارة اللعبة.', files: ['games-app/public/ludo-engine.js', 'games-app/public/play.html', 'whatsapp-bot/games/ludo.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'اكس او', aliases: ['اكس اوه', 'xo'], title: '⭕ إكس أو', description: 'منطق اللعبة وأوامر تشغيلها.', files: ['whatsapp-bot/games/xo.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'الجاسوس', aliases: ['بكاسا', 'spy'], title: '🕵️ الجاسوس', description: 'التسجيل وتوزيع الأدوار والتصويت.', files: ['whatsapp-bot/games/spy.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'خمن شخصية', aliases: ['خمن', 'لهب', 'احزر شخصية'], title: '🧩 خمن شخصية', description: 'جولات التخمين والتلميحات وقائمة الشخصيات.', files: ['whatsapp-bot/games/guess.js', 'whatsapp-bot/anime/guessAliases.json', 'whatsapp-bot/commands/games.js'] },
  { key: 'مبارزة', aliases: ['يوغي', 'duel'], title: '⚔️ المبارزة', description: 'منطق المبارزة وربطها بأوامر الألعاب.', files: ['whatsapp-bot/games/duel.js', 'whatsapp-bot/commands/games.js', 'games-app/public/yugioh.html'] },
  { key: 'الألعاب', aliases: ['الالعاب', 'العاب'], title: '🎮 نظام الألعاب', description: 'قائمة الألعاب وأزرارها وعناصر التحكم وإدارة الجلسات.', files: ['whatsapp-bot/commands/games.js', 'whatsapp-bot/games/controls.js', 'whatsapp-bot/system/gameManager.js', 'games-app/public/play.html'] },
  { key: 'المتجر', aliases: ['مشتريات', 'شراء'], title: '🛒 المتجر والمشتريات', description: 'كتالوج المنتجات والشراء والبيع والممتلكات.', files: ['whatsapp-bot/system/store.js'] },
  { key: 'الاقتصاد', aliases: ['البنك', 'محفظة'], title: '💰 الاقتصاد والبنك', description: 'المحفظة والتحويلات والأرصدة.', files: ['whatsapp-bot/commands/economy.js', 'whatsapp-bot/database/db.js'] },
  { key: 'المجموعات', aliases: ['جروبات', 'مجموعة'], title: '👥 المجموعات', description: 'ميزات المجموعة وسجل المجموعات.', files: ['whatsapp-bot/commands/groupFeatures.js', 'whatsapp-bot/system/groupDirectory.js'] },
  { key: 'الإدارة', aliases: ['ادارة', 'المشرفين'], title: '🛡️ الإدارة والحماية', description: 'أوامر الإدارة والمخالفات والإنذارات.', files: ['whatsapp-bot/commands/admin.js', 'whatsapp-bot/commands/moderation.js', 'whatsapp-bot/system/warnings.js'] },
  { key: 'الأنمي', aliases: ['انمي'], title: '🎌 الأنمي', description: 'أوامر الأنمي ومكتبة المحتوى المشتركة.', files: ['whatsapp-bot/commands/anime.js', 'whatsapp-bot/system/sharedAnimeLibrary.js', 'whatsapp-bot/anime/animeData.js'] },
  { key: 'التحميلات', aliases: ['تحميل', 'وسائط'], title: '📥 التحميلات والوسائط', description: 'البحث عن الوسائط ومعالجتها وتخزينها.', files: ['whatsapp-bot/system/mediaSearch.js', 'whatsapp-bot/system/media.js', 'whatsapp-bot/system/mediaStorage.js'] },
  { key: 'الملصقات', aliases: ['ملصق'], title: '🖼️ الملصقات', description: 'تحويل الصور والصوت إلى ملصقات ومعالجة الوسائط.', files: ['whatsapp-bot/system/media.js'] },
  { key: 'الذكاء', aliases: ['ذكاء اصطناعي', 'استرا'], title: '🤖 الذكاء الاصطناعي', description: 'أوامر الذكاء الاصطناعي والبحث الاحتياطي.', files: ['whatsapp-bot/system/ai.js', 'whatsapp-bot/system/webSearchFallback.js'] },
  { key: 'الصلاة', aliases: ['صلاة', 'صلاه'], title: '🕌 الصلاة والمواقيت', description: 'حساب المواقيت والتذكير والخدمات الإسلامية.', files: ['whatsapp-bot/system/prayer.js', 'whatsapp-bot/system/islamic.js'] },
  { key: 'الرتب', aliases: ['رتب', 'خبرة'], title: '⭐ الرتب والخبرة', description: 'أوامر الرتب ونظام التقدم والخبرة.', files: ['whatsapp-bot/commands/ranks.js', 'whatsapp-bot/system/rankProgression.js'] },
  { key: 'المسابقات', aliases: ['مسابقة', 'تحدي'], title: '🏆 المسابقات', description: 'إدارة المسابقات والإجابات والنتائج.', files: ['whatsapp-bot/system/competition.js'] },
  { key: 'الزواج', aliases: ['زواج'], title: '💍 الزواج', description: 'نظام الزواج والطلاق داخل البوت.', files: ['whatsapp-bot/system/marriage.js'] },
  { key: 'النشاط', aliases: ['تقارير', 'تقرير'], title: '📊 النشاط والتقارير', description: 'تجميع نشاط المجموعات وإصدار التقارير.', files: ['whatsapp-bot/system/activityReport.js'] }
];

export function normalizeCodeKey(value) {
  return String(value || '').trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه')
    .replace(/[ـًٌٍَُِّْ]/g, '').replace(/\s+/g, ' ');
}

export function normalizeDeveloperNumber(value) {
  let number = String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0')) number = '20' + number.slice(1);
  return number;
}

export function isRootCodeDeveloper(sender, configured = process.env.DEVELOPER_NUMBER) {
  const expected = normalizeDeveloperNumber(configured);
  return Boolean(expected) && normalizeDeveloperNumber(sender) === expected;
}

export function getCodeEntries() {
  return CODE_ENTRIES.map(({ key, title, description, files }) => ({ key, title, description, files: [...files] }));
}

export function resolveCodeEntry(query) {
  const wanted = normalizeCodeKey(query);
  if (!wanted) return null;
  return CODE_ENTRIES.find(entry =>
    [entry.key, ...(entry.aliases || [])].some(alias => normalizeCodeKey(alias) === wanted)
  ) || null;
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html';
  if (ext === '.json') return 'application/json';
  if (ext === '.css') return 'text/css';
  return 'text/javascript';
}

export async function sourceCodeCommand(sock, message, text, sender) {
  const jid = message.key.remoteJid;
  const trimmed = String(text || '').trim();
  if (!/^\.كود(?:\s|$)/.test(trimmed)) return false;

  if (!isRootCodeDeveloper(sender)) {
    await sock.sendMessage(jid, { text: '⛔ أمر .كود متاح للمطور الأصلي فقط.' }, { quoted: message });
    return true;
  }

  const query = trimmed.slice('.كود'.length).trim();
  if (!query) {
    const lines = ['👑 SON BOT — فهرس ملفات الأوامر', '', 'اكتب الأمر مع اسم القسم لإرسال ملفاته كمستندات:'];
    for (const entry of CODE_ENTRIES) lines.push('', entry.title, '└ ' + entry.description, '   .كود ' + entry.key);
    lines.push('', '🔒 الملفات الحساسة وملفات الأسرار وقواعد البيانات الحية غير متاحة للتصدير.');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }

  const entry = resolveCodeEntry(query);
  if (!entry) {
    await sock.sendMessage(jid, {
      text: '⚠️ لم أجد قسمًا بهذا الاسم. اكتب .كود لعرض الأقسام المتاحة.'
    }, { quoted: message });
    return true;
  }

  let sent = 0;
  for (const relativePath of entry.files) {
    const absolutePath = path.resolve(REPO_ROOT, relativePath);
    if (!absolutePath.startsWith(REPO_ROOT + path.sep)) continue;
    try {
      const stat = await fs.stat(absolutePath);
      if (!stat.isFile() || stat.size > MAX_SOURCE_BYTES) continue;
      const buffer = await fs.readFile(absolutePath);
      const fileName = 'SON-BOT-' + relativePath.replaceAll('/', '__');
      await sock.sendMessage(jid, {
        document: buffer,
        mimetype: mimeFor(relativePath),
        fileName
      }, { quoted: message });
      sent++;
    } catch (error) {
      if (error?.code !== 'ENOENT') console.error('SON BOT source export failed:', relativePath, error?.message || error);
    }
  }

  await sock.sendMessage(jid, {
    text: sent
      ? '✅ تم إرسال ' + sent + ' ملف/ملفات لقسم ' + entry.title + '.'
      : '⚠️ لم أتمكن من العثور على ملفات متاحة لهذا القسم في نسخة التشغيل الحالية.'
  }, { quoted: message });
  return true;
}
