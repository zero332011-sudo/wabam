import { isDeveloper } from '../../utils/permissions.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set([
  '.js','.mjs','.cjs','.ts','.jsx','.tsx','.json','.html','.css','.md','.yml','.yaml',
  '.xml','.txt','.sh','.py','.sql','.toml','.conf'
]);
const BLOCKED_SEGMENTS = /^(?:\.git|node_modules|vendor|coverage|dist|build|\.cache|\.next|\.turbo|data|auth|sessions?|creds?|credentials|secrets?|private|uploads?|logs?|backups?)$/i;
const BLOCKED_NAMES = /(?:^|[._-])(?:\.env|env|secret|credential|token|password|private.?key|apikey|api.?key|session|auth|creds?|database|\.sqlite|\.db|backup|dump|log)(?:[._-]|$)/i;

const CODE_ENTRIES = [
  { key: 'التشغيل', aliases: ['كود التشغيل', 'تشغيل', 'بدء التشغيل'], title: '🚀 كود تشغيل البوت', description: 'ملفات بدء التشغيل وإدارة العمليات وإعداد الحزم.', files: ['package.json','scripts/sync-on-start.js','src/index.js','src/bot.js','src/process-manager.js','whatsapp-bot/package.json','whatsapp-bot/index.js'] },
  {"key":"البوت","aliases":["كود البوت","تشغيل البوت"],"title":"💻 البوت","description":"ملفات تشغيل البوت وربط واتساب","files":["src/index.js","src/bot.js","whatsapp-bot/index.js"]},
  {"key":"الصلاحيات","aliases":["الاذونات","الاذونات الادارية"],"title":"💻 الصلاحيات","description":"تحديد صلاحيات المستخدمين والمطور","files":["whatsapp-bot/utils/permissions.js"]},
  {"key":"الأوامر","aliases":["الاوامر","قائمة الاوامر"],"title":"💻 الأوامر","description":"فهرس الأوامر ومعالج الرسائل والأوامر العامة","files":["whatsapp-bot/commands/main/commandCatalog.js","whatsapp-bot/handlers/messageHandler.js","whatsapp-bot/commands/main/general.js"]},
  {"key":"نظام البوت","aliases":["النظام","نظام"],"title":"💻 نظام البوت","description":"معالجة الرسائل وتشغيل العمليات","files":["whatsapp-bot/handlers/messageHandler.js","src/process-manager.js","whatsapp-bot/index.js"]},
  {"key":"مكتبة التشغيل","aliases":["المكتبه","مكتبه التشغيل","المكتبات","الحزم"],"title":"💻 مكتبة التشغيل","description":"تعريف الحزم وسكربت بدء التشغيل","files":["package.json","whatsapp-bot/package.json","scripts/sync-on-start.js"]},
  {"key":"الواجهات","aliases":["التنسيق","الثيم"],"title":"💻 الواجهات","description":"تنسيق رسائل البوت والواجهات","files":["src/bot-message-theme.js","games-app/server.js"]},
  {"key":"مساعدات","aliases":["الدوال","الادوات"],"title":"💻 مساعدات","description":"دوال مساعدة عامة","files":["whatsapp-bot/utils/helpers.js"]},
  {"key":"البحث والتحميل","aliases":["بحث الوسائط"],"title":"💻 البحث والتحميل","description":"أوامر التحميل والبحث عن الوسائط","files":["whatsapp-bot/commands/downloads/sonDownloadCommands.js","whatsapp-bot/commands/downloads/mediaSearch.js"]},
  {"key":"نظام الأكواد","aliases":["نظام الاكواد"],"title":"💻 نظام الأكواد","description":"فهرس وتصدير ملفات المصدر","files":["whatsapp-bot/commands/developer/sourceCode.js"]},
  { key: 'شطرنج', title: '♟️ الشطرنج', description: 'لوحة الشطرنج وقواعدها وأمر تشغيلها داخل واتساب.', files: ['games-app/public/chess.html', 'whatsapp-bot/games/html/chess.html', 'whatsapp-bot/games/chess.js', 'whatsapp-bot/commands/games/games.js', 'tests/chess-inline-delivery.test.js'] },
  { key: 'لودو', title: '🎲 لودو', description: 'محرك لودو وواجهة اللعب وكود إدارة اللعبة.', files: ['games-app/public/ludo-engine.js', 'games-app/public/play.html', 'whatsapp-bot/games/ludo.js', 'whatsapp-bot/commands/games/games.js'] },
  { key: 'اكس او', aliases: ['اكس اوه', 'xo'], title: '⭕ إكس أو', description: 'منطق اللعبة وأوامر تشغيلها.', files: ['whatsapp-bot/games/xo.js', 'whatsapp-bot/commands/games/games.js'] },
  { key: 'الجاسوس', aliases: ['بكاسا', 'spy'], title: '🕵️ الجاسوس', description: 'التسجيل وتوزيع الأدوار والتصويت.', files: ['whatsapp-bot/games/spy.js', 'whatsapp-bot/commands/games/games.js'] },
  { key: 'خمن شخصية', aliases: ['خمن', 'لهب', 'احزر شخصية'], title: '🧩 خمن شخصية', description: 'جولات التخمين والتلميحات وقائمة الشخصيات.', files: ['whatsapp-bot/games/guess.js', 'whatsapp-bot/commands/games/games.js'] },
  { key: 'مبارزة', aliases: ['duel'], title: '⚔️ المبارزة', description: 'منطق المبارزة وربطها بأوامر الألعاب.', files: ['whatsapp-bot/games/duel.js', 'whatsapp-bot/commands/games/games.js'] },
  { key: 'يوغي', aliases: ['يوجي', 'yugioh', 'يو غي'], title: '🃏 يوغي — لوحة واتساب', description: 'لوحة يوغي المستقلة داخل واتساب وملف تشغيل أمر اللعبة.', files: ['whatsapp-bot/games/html/yugioh-whatsapp.html', 'whatsapp-bot/games/chess.js', 'whatsapp-bot/commands/games/games.js', 'tests/yugioh-whatsapp-inline.test.js'] },
  { key: 'الألعاب', aliases: ['الالعاب', 'العاب'], title: '🎮 نظام الألعاب', description: 'قائمة الألعاب وأزرارها وعناصر التحكم وإدارة الجلسات.', files: ['whatsapp-bot/commands/games/games.js', 'whatsapp-bot/games/controls.js', 'whatsapp-bot/commands/games/gameManager.js', 'whatsapp-bot/games/chess.js', 'whatsapp-bot/games/ludo.js', 'whatsapp-bot/games/xo.js', 'whatsapp-bot/games/duel.js', 'whatsapp-bot/games/html/yugioh-whatsapp.html', 'games-app/public/play.html'] },
  { key: 'المتجر', aliases: ['مشتريات', 'شراء'], title: '🛒 المتجر والمشتريات', description: 'كتالوج المنتجات والشراء والبيع والممتلكات.', files: ['whatsapp-bot/commands/economy/store.js'] },
  { key: 'الاقتصاد', aliases: ['البنك', 'محفظة'], title: '💰 الاقتصاد والبنك', description: 'المحفظة والتحويلات والأرصدة.', files: ['whatsapp-bot/commands/economy/economy.js', 'whatsapp-bot/database/db.js'] },
  { key: 'المجموعات', aliases: ['جروبات', 'مجموعة'], title: '👥 المجموعات', description: 'ميزات المجموعة وسجل المجموعات.', files: ['whatsapp-bot/commands/group/groupFeatures.js', 'whatsapp-bot/commands/group/groupDirectory.js'] },
  { key: 'الإدارة', aliases: ['ادارة', 'المشرفين'], title: '🛡️ الإدارة والحماية', description: 'أوامر الإدارة والمخالفات والإنذارات.', files: ['whatsapp-bot/commands/group/admin.js', 'whatsapp-bot/commands/group/moderation.js', 'whatsapp-bot/commands/security/warnings.js'] },
  { key: 'الأنمي', aliases: ['انمي'], title: '🎌 الأنمي', description: 'أوامر الأنمي ومكتبة المحتوى المشتركة.', files: ['whatsapp-bot/commands/anime/anime.js', 'whatsapp-bot/commands/anime/sharedAnimeLibrary.js'] },
  { key: 'التحميلات', aliases: ['تحميل', 'وسائط'], title: '📥 التحميلات والوسائط', description: 'البحث عن الوسائط ومعالجتها وتخزينها.', files: ['whatsapp-bot/commands/downloads/mediaSearch.js', 'whatsapp-bot/commands/media/media.js', 'whatsapp-bot/commands/media/mediaStorage.js'] },
  { key: 'الملصقات', aliases: ['ملصق', 'حزمة ملصقات', 'استيراد ملصقات'], title: '🖼️ الملصقات وحزم الصور والفيديو', description: 'تحويل الوسائط التي يرفعها المستخدم أو يملك حق استخدامها إلى ملصقات وحزم.', files: ['whatsapp-bot/commands/media/sonMediaCommands.js', 'whatsapp-bot/commands/media/media.js'] },
  { key: 'الفيديوهات', aliases: ['فيديو', 'حزمة فيديوهات'], title: '🎞️ تحويل فيديوهاتك إلى ملصقات متحركة', description: 'تحويل الفيديوهات المملوكة للمستخدم إلى ملصقات متحركة وتجميعها ضمن الحزم.', files: ['whatsapp-bot/commands/media/sonMediaCommands.js', 'whatsapp-bot/commands/media/media.js'] },
  { key: 'الذكاء', aliases: ['ذكاء اصطناعي', 'استرا'], title: '🤖 الذكاء الاصطناعي', description: 'أوامر الذكاء الاصطناعي والبحث الاحتياطي.', files: ['whatsapp-bot/commands/ai/ai.js', 'whatsapp-bot/commands/ai/webSearchFallback.js'] },
  { key: 'الصلاة', aliases: ['صلاة', 'صلاه'], title: '🕌 الصلاة والمواقيت', description: 'حساب المواقيت والتذكير والخدمات الإسلامية.', files: ['whatsapp-bot/commands/prayer/prayer.js', 'whatsapp-bot/commands/islamic/islamic.js'] },
  { key: 'الرتب', aliases: ['رتب', 'خبرة'], title: '⭐ الرتب والخبرة', description: 'أوامر الرتب ونظام التقدم والخبرة.', files: ['whatsapp-bot/commands/ranks/ranks.js', 'whatsapp-bot/commands/ranks/rankProgression.js'] },
  { key: 'المسابقات', aliases: ['مسابقة', 'تحدي'], title: '🏆 المسابقات', description: 'إدارة المسابقات والإجابات والنتائج.', files: ['whatsapp-bot/commands/competitions/competition.js'] },
  { key: 'الزواج', aliases: ['زواج'], title: '💍 الزواج', description: 'نظام الزواج والطلاق داخل البوت.', files: ['whatsapp-bot/commands/profile/marriage.js'] },
  { key: 'النشاط', aliases: ['تقارير', 'تقرير'], title: '📊 النشاط والتقارير', description: 'تجميع نشاط المجموعات وإصدار التقارير.', files: ['whatsapp-bot/commands/stats/activityReport.js'] },
  { key: 'ربط واتساب', aliases: ['تنصيب', 'الربط', 'حسابات'], title: '📱 ربط أرقام واتساب والحسابات', description: 'صفحة الربط، تسجيل الدخول، الحصة اليومية، والتحكم في الأرقام.', files: ['games-app/public/install.html', 'games-app/server.js', 'src/install-account-policy.js', 'src/process-manager.js', 'src/bot.js', 'tests/install-account-policy.test.js'] },
  { key: 'الموقع', aliases: ['son', 'الموقع الالكتروني'], title: '🌐 موقع SON', description: 'خادم الموقع والصفحات الرئيسية وصفحة ربط واتساب.', files: ['games-app/server.js', 'games-app/public/index.html', 'games-app/public/install.html', 'games-app/bot-portal.js'] }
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
  const query = trimmed.slice('.كود'.length).trim();
  const projectAccess = normalizeCodeKey(query) === normalizeCodeKey('المشروع') && isDeveloper(sender);
  if (!isRootCodeDeveloper(sender) && !projectAccess) {
    await sock.sendMessage(jid, { text: '⛔ أمر .كود متاح للمطور الأصلي فقط.' }, { quoted: message });
    return true;
  }
  const files = await listSourceFiles();
  if (normalizeCodeKey(query) === normalizeCodeKey('المشروع')) {
    if (jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: 'استخدم .كود المشروع في الخاص فقط.' }, { quoted: message });
      return true;
    }
    try {
      const archive = await makeProjectZip(await listProjectFiles());
      await sock.sendMessage(jid, { document: archive, mimetype: 'application/zip', fileName: 'SON-BOT-project.zip' }, { quoted: message });
    } catch (error) {
      console.error('Project export failed:', error?.message);
      await sock.sendMessage(jid, { text: 'تعذر إنشاء الأرشيف أو إرساله.' }, { quoted: message });
    }
    return true;
  }

  if (!query || /^صفحة\s+\d+$/.test(query)) {
    const entries = getCodeEntries();
    const lines = ['🗂️ SON BOT — فهرس الأكواد', ...entries.map((entry, index) => (index + 1) + '. ' + entry.title + ' — .كود ' + entry.key), '', '.كود ملفات | .كود المشروع'];
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }
  if (normalizeCodeKey(query) === 'ملفات') {
    const lines = ['📄 فهرس الملفات البرمجية', ...files.map((file, index) => (index + 1) + '. ' + file)];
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
    try {
      const selected = [];
      for (const relativePath of [...new Set(entry.files)]) {
        if (!isSafeRelativeFile(relativePath)) continue;
        const full = path.resolve(REPO_ROOT, relativePath);
        try {
          const real = await fs.realpath(full);
          if (real !== full || !real.startsWith(REPO_ROOT + path.sep)) continue;
          if ((await fs.lstat(full)).isFile()) selected.push(relativePath);
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      }
      if (!selected.length) throw new Error('No available source files');
      const archive = await makeProjectZip(selected);
      await sock.sendMessage(jid, { document: archive, mimetype: 'application/zip', fileName: 'SON-BOT-code-' + entry.key + '.zip' }, { quoted: message });
    } catch (error) {
      console.error('Section export failed:', error?.message);
      await sock.sendMessage(jid, { text: '⚠️ تعذر تجهيز أو إرسال ملف القسم.' }, { quoted: message });
    }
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

/* ZIP (stored entries, no external executable). Only the existing safe source
   allowlist is used; runtime data, credentials and symlinks are excluded. */
async function listProjectFiles(directory = REPO_ROOT, prefix = '') {
  const result = [];
  const entries = await fs.readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.name === '.env.example' && !prefix && entry.isFile()) { result.push(rel); continue; }
    if (BLOCKED_NAMES.test(entry.name) || entry.name === '.git' || entry.name === 'node_modules') continue;
    if (BLOCKED_SEGMENTS.test(entry.name) && rel !== 'data') continue;
    if (rel.startsWith('data/') && rel !== 'data/shared' && !rel.startsWith('data/shared/')) continue;
    if (entry.isDirectory()) result.push(...await listProjectFiles(path.join(directory, entry.name), rel));
    else if (entry.isFile()) result.push(rel);
  }
  return result.sort();
}
async function makeProjectZip(files) {
  const local = [], central = [];
  let offset = 0, total = 0;
  if (files.length > 65535) throw new Error('Too many files');
  for (const relative of files) {
    const full = path.resolve(REPO_ROOT, relative);
    const real = await fs.realpath(full);
    if (!real.startsWith(REPO_ROOT + path.sep) || real !== full) continue;
    const stat = await fs.lstat(full);
    if (!stat.isFile()) continue;
    total += stat.size;
    if (total > 80 * 1024 * 1024) throw new Error('Archive too large');
    const data = await fs.readFile(full), name = Buffer.from(relative);
    let crc = 0xffffffff;
    for (const b of data) {
      crc ^= b;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6);
    h.writeUInt16LE(33, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18);
    h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x800, 8); c.writeUInt16LE(33, 14); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    local.push(h, name, data); central.push(c, name); offset += h.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
