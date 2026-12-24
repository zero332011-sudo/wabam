import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const PAGE_SIZE = 25;
const ALLOWED_EXTENSIONS = new Set([
  '.js','.mjs','.cjs','.ts','.jsx','.tsx','.json','.html','.css','.md','.yml','.yaml',
  '.xml','.txt','.sh','.py','.sql','.toml','.conf'
]);
const BLOCKED_SEGMENTS = /^(?:\.git|node_modules|vendor|coverage|dist|build|\.cache|\.next|\.turbo|data|auth|sessions?|creds?|credentials|secrets?|private|uploads?|logs?|backups? )$/i;
const BLOCKED_NAMES = /(?:^|[._-])(?:\.env|env|secret|credential|token|password|private.?key|apikey|api.?key|session|auth|creds?|database|\.sqlite|\.db|backup|dump|log)(?:[._-]|$)/i;

const CODE_ENTRIES = [
  { key: 'شطرنج', title: '♟️ الشطرنج', description: 'واجهة HTML وقواعد لعبة الشطرنج وأمر تشغيلها.', files: ['games-app/public/chess.html', 'whatsapp-bot/games/chess.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'لودو', title: '🎲 لودو', description: 'محرك لودو وواجهة اللعب وكود إدارة اللعبة.', files: ['games-app/public/ludo-engine.js', 'games-app/public/play.html', 'whatsapp-bot/games/ludo.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'اكس او', aliases: ['اكس اوه', 'xo'], title: '⭕ إكس أو', description: 'منطق اللعبة وأوامر تشغيلها.', files: ['whatsapp-bot/games/xo.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'الجاسوس', aliases: ['بكاسا', 'spy'], title: '🕵️ الجاسوس', description: 'التسجيل وتوزيع الأدوار والتصويت.', files: ['whatsapp-bot/games/spy.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'خمن شخصية', aliases: ['خمن', 'لهب', 'احزر شخصية'], title: '🧩 خمن شخصية', description: 'جولات التخمين والتلميحات وقائمة الشخصيات.', files: ['whatsapp-bot/games/guess.js', 'whatsapp-bot/commands/games.js'] },
  { key: 'مبارزة', aliases: ['يوغي', 'duel'], title: '⚔️ المبارزة', description: 'منطق المبارزة وربطها بأوامر الألعاب.', files: ['whatsapp-bot/games/duel.js', 'whatsapp-bot/commands/games.js', 'games-app/public/yugioh.html'] },
  { key: 'الألعاب', aliases: ['الالعاب', 'العاب'], title: '🎮 نظام الألعاب', description: 'قائمة الألعاب وأزرارها وعناصر التحكم وإدارة الجلسات.', files: ['whatsapp-bot/commands/games.js', 'whatsapp-bot/games/controls.js', 'whatsapp-bot/system/gameManager.js', 'games-app/public/play.html'] },
  { key: 'المتجر', aliases: ['مشتريات', 'شراء'], title: '🛒 المتجر والمشتريات', description: 'كتالوج المنتجات والشراء والبيع والممتلكات.', files: ['whatsapp-bot/system/store.js'] },
  { key: 'الاقتصاد', aliases: ['البنك', 'محفظة'], title: '💰 الاقتصاد والبنك', description: 'المحفظة والتحويلات والأرصدة.', files: ['whatsapp-bot/commands/economy.js', 'whatsapp-bot/database/db.js'] },
  { key: 'المجموعات', aliases: ['جروبات', 'مجموعة'], title: '👥 المجموعات', description: 'ميزات المجموعة وسجل المجموعات.', files: ['whatsapp-bot/commands/groupFeatures.js', 'whatsapp-bot/system/groupDirectory.js'] },
  { key: 'الإدارة', aliases: ['ادارة', 'المشرفين'], title: '🛡️ الإدارة والحماية', description: 'أوامر الإدارة والمخالفات والإنذارات.', files: ['whatsapp-bot/commands/admin.js', 'whatsapp-bot/commands/moderation.js', 'whatsapp-bot/system/warnings.js'] },
  { key: 'الأنمي', aliases: ['انمي'], title: '🎌 الأنمي', description: 'أوامر الأنمي ومكتبة المحتوى المشتركة.', files: ['whatsapp-bot/commands/anime.js', 'whatsapp-bot/system/sharedAnimeLibrary.js'] },
  { key: 'التحميلات', aliases: ['تحميل', 'وسائط'], title: '📥 التحميلات والوسائط', description: 'البحث عن الوسائط ومعالجتها وتخزينها.', files: ['whatsapp-bot/system/mediaSearch.js', 'whatsapp-bot/system/media.js', 'whatsapp-bot/system/mediaStorage.js'] },
  { key: 'الملصقات', aliases: ['ملصق'], title: '🖼️ الملصقات', description: 'تحويل الصور والصوت إلى ملصقات ومعالجة الوسائط.', files: ['whatsapp-bot/system/sonMediaCommands.js'] },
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
  return CODE_ENTRIES.find(entry => [entry.key, ...(entry.aliases || [])].some(alias => normalizeCodeKey(alias) === wanted)) || null;
}
function isSafeRelativeFile(relativePath) {
  const normalized = String(relativePath || '').replaceAll('\\', '/');
  const parts = normalized.split('/');
  if (!normalized || normalized.startsWith('/') || parts.some(part => !part || part === '.' || part === '..' || BLOCKED_SEGMENTS.test(part) || BLOCKED_NAMES.test(part))) return false;
  const name = parts.at(-1);
  return ALLOWED_EXTENSIONS.has(path.extname(name).toLowerCase()) && !BLOCKED_NAMES.test(name);
}
async function listSourceFiles(directory = REPO_ROOT, prefix = '') {
  const output = [];
  let entries = [];
  try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return output; }
  entries.sort((a,b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (BLOCKED_SEGMENTS.test(entry.name) || BLOCKED_NAMES.test(entry.name)) continue;
    const relative = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) output.push(...await listSourceFiles(path.join(directory, entry.name), relative));
    else if (entry.isFile() && isSafeRelativeFile(relative)) output.push(relative);
  }
  return output;
}
function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html';
  if (ext === '.json') return 'application/json';
  if (ext === '.css') return 'text/css';
  if (ext === '.md' || ext === '.txt') return 'text/plain';
  if (ext === '.xml') return 'application/xml';
  return 'text/javascript';
}
async function sendSourceFile(sock, jid, message, relativePath) {
  if (!isSafeRelativeFile(relativePath)) return false;
  const absolutePath = path.resolve(REPO_ROOT, relativePath);
  if (!absolutePath.startsWith(REPO_ROOT + path.sep)) return false;
  try {
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile() || stat.size > MAX_SOURCE_BYTES) return false;
    const buffer = await fs.readFile(absolutePath);
    await sock.sendMessage(jid, {
      document: buffer,
      mimetype: mimeFor(relativePath),
      fileName: 'SON-BOT-' + relativePath.replaceAll('/', '__')
    }, { quoted: message });
    return true;
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('SON BOT source export failed:', relativePath, error?.message || error);
    return false;
  }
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
  const files = await listSourceFiles();
  if (!query) {
    const pageFiles = files.slice(0, PAGE_SIZE);
    const lines = ['SON BOT — فهرس ملفات المشروع', 'عدد الملفات البرمجية والوثائق الآمنة: ' + files.length, 'الصفحة 1 من ' + Math.max(1, Math.ceil(files.length / PAGE_SIZE)), ''];
    pageFiles.forEach((file, index) => lines.push((index + 1) + '. ' + file));
    if (files.length > PAGE_SIZE) lines.push('', 'للتنقل: .كود صفحة 2', 'لفتح ملف: .كود ملف 1 أو .كود whatsapp-bot/system/store.js');
    else lines.push('', 'لفتح ملف: .كود ملف 1 أو .كود whatsapp-bot/system/store.js');
    lines.push('', 'ملاحظة: ملفات الأسرار والجلسات وقواعد البيانات الحية والملفات الخاصة مستبعدة لحماية الحسابات والبيانات.');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }
  const pageMatch = query.match(/^صفحة\s+(\d+)$/);
  if (pageMatch) {
    const page = Number(pageMatch[1]);
    const pages = Math.max(1, Math.ceil(files.length / PAGE_SIZE));
    if (!Number.isInteger(page) || page < 1 || page > pages) {
      await sock.sendMessage(jid, { text: '⚠️ رقم الصفحة غير صحيح. عدد الصفحات: ' + pages }, { quoted: message });
      return true;
    }
    const lines = ['SON BOT — ملفات المشروع', 'الصفحة ' + page + ' من ' + pages, ''];
    files.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).forEach((file, index) => lines.push(((page - 1) * PAGE_SIZE + index + 1) + '. ' + file));
    if (page > 1) lines.push('', 'السابق: .كود صفحة ' + (page - 1));
    if (page < pages) lines.push('التالي: .كود صفحة ' + (page + 1));
    lines.push('', 'لفتح ملف: .كود ملف رقم_الملف أو .كود مسار/الملف');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }
  const fileQuery = query.startsWith('ملف ') ? query.slice(4).trim() : query;
  if (/^\d+$/.test(fileQuery)) {
    const index = Number(fileQuery) - 1;
    const relativePath = files[index];
    if (!relativePath) {
      await sock.sendMessage(jid, { text: '⚠️ رقم الملف غير موجود في الفهرس. اكتب .كود لعرض القائمة.' }, { quoted: message });
      return true;
    }
    const sent = await sendSourceFile(sock, jid, message, relativePath);
    await sock.sendMessage(jid, { text: sent ? '✅ تم إرسال الملف: ' + relativePath : '⚠️ تعذر إرسال الملف أو أنه غير متاح.' }, { quoted: message });
    return true;
  }
  const entry = resolveCodeEntry(fileQuery);
  if (entry) {
    let sent = 0;
    for (const relativePath of entry.files) if (await sendSourceFile(sock, jid, message, relativePath)) sent++;
    await sock.sendMessage(jid, { text: sent ? '✅ تم إرسال ' + sent + ' ملف/ملفات لقسم ' + entry.title + '.' : '⚠️ لا توجد ملفات متاحة لهذا القسم.' }, { quoted: message });
    return true;
  }
  const normalizedPath = fileQuery.replaceAll('\\', '/').replace(/^\.\//, '');
  if (files.includes(normalizedPath)) {
    const sent = await sendSourceFile(sock, jid, message, normalizedPath);
    await sock.sendMessage(jid, { text: sent ? '✅ تم إرسال الملف: ' + normalizedPath : '⚠️ تعذر إرسال الملف.' }, { quoted: message });
    return true;
  }
  await sock.sendMessage(jid, { text: '⚠️ لم أجد الملف أو القسم. اكتب .كود لعرض الفهرس أو .كود صفحة 2 للتنقل.' }, { quoted: message });
  return true;
}
