import { Bot, InlineKeyboard } from 'grammy';
import { handleTelegramGroupMessage, handleTelegramGroupNewMembers } from './telegram-groups.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { configureWhatsApp, getStatus, getLogs, getPrimaryNumber, getWhatsAppInstanceDetails, listWhatsAppInstances, setPrimaryWhatsApp, setWhatsAppInstanceEngine, setPairingNotifier, setLinkedNotifier, resendPairingCode, startWhatsApp, startWhatsAppNumber, stopWhatsAppNumber, restartWhatsAppNumber, normalizeInternationalNumber, sendTelegramChessFile, stopWhatsApp, restartWhatsApp, unlinkWhatsApp, resetAllWhatsAppSessions, clearLogs } from './process-manager.js';
import { commandPreviewGroups, hiddenOtherPreview } from '../games-app/command-previews.js';
import { getTelegramAnimeEntries as mapTelegramAnimeEntries } from './anime-library.js';
import { formatTelegramMessage, readBotMessageTheme } from './bot-message-theme.js';

const bot = new Bot(config.token);
let fadeHostDeployInProgress = false;
let fadeHostDeployPromptAt = 0;

function frameMessage(value) {
  return formatTelegramMessage(value, readBotMessageTheme(config.dataDir));
}

bot.hears(/^\/?\.?ايموجي(?:@\w+)?$/u, async ctx => {
  // Telegram's sendDice method renders its built-in animated emoji.
  const animated = ['🎲', '🎯', '🏀', '⚽', '🎳'];
  const emoji = animated[Math.floor(Math.random() * animated.length)];
  await ctx.replyWithDice(emoji);
});

bot.use(async (ctx, next) => {
  const originalReply = ctx.reply.bind(ctx);
  ctx.reply = async (text, other, ...rest) => {
    const framed = typeof text === 'string' ? frameMessage(text) : text;
    return originalReply(framed, other, ...rest);
  };
  await next();
});

configureWhatsApp(config);
const waitingForNumber = new Set();
const publicInstallWaitingForNumber = new Map();
const publicInstallPairingChats = new Map();
const publicInstallCooldowns = new Map();
const publishSelections = new Map();
const pendingInput = new Map();
const libraryFile = path.resolve(config.dataDir, 'shared', 'anime-library.json');
const whatsappDbFile = () => {
  const primaryNumber = String(getPrimaryNumber() || '').replace(/\D/g, '');
  return primaryNumber
    ? path.resolve(config.dataDir, 'whatsapp', 'instances', primaryNumber, 'database', 'data.json')
    : null;
};
const telegramSettingsFile = path.resolve(config.dataDir, 'shared', 'telegram-settings.json');
const infoAccessFile = path.resolve(config.dataDir, 'shared', 'info-access.json');
const installCodesFile = path.resolve(config.dataDir, 'shared', 'install-codes.json');
function readInstallCodes() {
  try {
    const value = JSON.parse(fs.readFileSync(installCodesFile, 'utf8'));
    return value && typeof value === 'object' && value.codes ? value : { codes: {} };
  } catch { return { codes: {} }; }
}
function writeInstallCodes(value) {
  fs.mkdirSync(path.dirname(installCodesFile), { recursive: true });
  const temp = installCodesFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, installCodesFile);
}
function readInfoAccess() {
  try { const value = JSON.parse(fs.readFileSync(infoAccessFile, 'utf8')); return { codes: value?.codes || {}, users: value?.users || {} }; }
  catch { return { codes: {}, users: {} }; }
}
function writeInfoAccess(value) {
  fs.mkdirSync(path.dirname(infoAccessFile), { recursive: true });
  const temp = infoAccessFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, infoAccessFile);
}

function readTelegramSettings() {
  try {
    const value = JSON.parse(fs.readFileSync(telegramSettingsFile, 'utf8'));
    return {
      verificationEnabled: Boolean(value?.verificationEnabled),
      requiredLinks: Array.isArray(value?.requiredLinks) ? value.requiredLinks.filter(item => item && typeof item.url === 'string' && typeof item.title === 'string') : [],
      publishChannels: Array.isArray(value?.publishChannels) ? value.publishChannels.filter(item => item && item.id && ['channel', 'group', 'supergroup'].includes(item.type)) : [],
      animePassword: typeof value?.animePassword === 'string' ? value.animePassword : ''
    };
  } catch { return { verificationEnabled: false, requiredLinks: [], publishChannels: [], animePassword: '' }; }
}
function writeTelegramSettings(value) {
  fs.mkdirSync(path.dirname(telegramSettingsFile), { recursive: true });
  const temp = telegramSettingsFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, telegramSettingsFile);
}

const libraryBackupFile = libraryFile + '.bak';
function readLibrary() {
  const readValid = file => {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('صيغة ملف مكتبة الأنمي غير صحيحة.');
    return value;
  };
  if (fs.existsSync(libraryFile)) {
    try { return readValid(libraryFile); }
    catch (primaryError) {
      if (fs.existsSync(libraryBackupFile)) {
        try {
          const backup = readValid(libraryBackupFile);
          fs.copyFileSync(libraryBackupFile, libraryFile);
          console.error('تم استرجاع مكتبة الأنمي من النسخة الاحتياطية:', primaryError.message);
          return backup;
        } catch (backupError) {
          throw new Error('تعذر قراءة مكتبة الأنمي والنسخة الاحتياطية؛ أوقفت الحفظ لحماية الحلقات: ' + backupError.message);
        }
      }
      throw new Error('ملف مكتبة الأنمي تالف ولا توجد نسخة احتياطية. أوقفت الحفظ حتى لا تضيع الحلقات: ' + primaryError.message);
    }
  }
  if (fs.existsSync(libraryBackupFile)) {
    const backup = readValid(libraryBackupFile);
    fs.copyFileSync(libraryBackupFile, libraryFile);
    console.error('تم استرجاع مكتبة الأنمي من النسخة الاحتياطية بعد فقد الملف الأساسي.');
    return backup;
  }
  return {};
}
function writeLibrary(value) {
  fs.mkdirSync(path.dirname(libraryFile), { recursive: true });
  if (fs.existsSync(libraryFile)) {
    // Keep the last known-good library before replacing the active JSON file.
    JSON.parse(fs.readFileSync(libraryFile, 'utf8'));
    fs.copyFileSync(libraryFile, libraryBackupFile);
  }
  const temp = libraryFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, libraryFile);
}
function entries(obj) { return Object.entries(obj || {}); }
function getTelegramAnimeEntries() {
  return mapTelegramAnimeEntries(readLibrary());
}
function readWhatsAppDb() {
  const file = whatsappDbFile();
  if (!file) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return null; }
}
function writeWhatsAppDb(value) {
  const file = whatsappDbFile();
  if (!file) throw new Error('اربط رقم واتساب أساسيًا قبل تعديل إعداداته.');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}
function currentWeekKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const p = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const start = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)));
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 1) % 7));
  return start.toISOString().slice(0, 10);
}
async function showWeeklyStats(ctx) {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  const db = readWhatsAppDb();
  if (!db?.messageStats) return ctx.reply('📊 لا توجد قاعدة بيانات إحصائيات واتساب متاحة حاليًا.');
  const week = currentWeekKey();
  const rows = Object.entries(db.messageStats).map(([id, stats]) => {
    const bucket = stats?.weekly?.[week] || { total: 0, members: {} };
    const top = Object.entries(bucket.members || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const label = db.groups?.[id]?.subject || db.groups?.[id]?.name || id.split('@')[0];
    return { label, total: Number(bucket.total || 0), top };
  }).sort((a, b) => b.total - a.total);
  if (!rows.length) return ctx.reply('📊 لا توجد مجموعات مسجلة في الإحصائيات بعد.');
  const message = ['📊 إحصائيات WABAM الأسبوعية', '🗓️ بداية الأسبوع: ' + week, '🏘️ جميع الجروبات المسجلة', '',
    ...rows.map((g, i) => {
      const medal = ['🥇', '🥈', '🥉'][i] || '▫️';
      const members = g.top.length ? g.top.map((x, n) => '   ' + (n + 1) + ') ' + x[0].split('@')[0] + ' — ' + x[1]).join('\n') : '   لا يوجد نشاط مسجل';
      return medal + ' ' + g.label + '\n   💬 الرسائل: ' + g.total + '\n' + members;
    })
  ].join('\n');
  for (let i = 0; i < message.length; i += 3500) await ctx.reply(message.slice(i, i + 3500));
}
function getEpisodes(section) {
  if (Array.isArray(section)) return section;
  return Array.isArray(section?.episodes) ? section.episodes : [];
}
function normalizeSection(section) {
  if (Array.isArray(section)) return { image: null, episodes: section };
  return { ...(section || {}), image: section?.image || null, episodes: getEpisodes(section) };
}
function extractTelegramMedia(message) {
  if (message?.photo?.length) {
    const photo = message.photo[message.photo.length - 1];
    return { type: 'photo', fileId: photo.file_id, fileUniqueId: photo.file_unique_id };
  }
  for (const type of ['video', 'document', 'audio', 'animation', 'voice']) {
    const item = message?.[type];
    if (item?.file_id) return { type, fileId: item.file_id, fileUniqueId: item.file_unique_id, mimeType: item.mime_type || '', fileName: item.file_name || '' };
  }
  return null;
}
function normalizeEpisodeDigits(value) {
  return String(value || '').replace(/[٠-٩۰-۹]/g, digit => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}
function detectEpisodeNumber(fileName, caption = '') {
  // Prefer the uploaded file's own name. A caption or earlier instruction
  // must not override a filename that is simply "1".
  const detectFromSource = value => {
    const source = normalizeEpisodeDigits(String(value || '').trim());
    if (!source) return null;

    // Numeric filenames are valid episode numbers: 1.mp4 -> episode 1.
    const baseName = path.basename(source).replace(/\.[a-z0-9]{2,5}$/i, '').trim();
    if (/^\d{1,5}$/.test(baseName)) return String(Number(baseName));

    const patterns = [
      /(?:^|[^a-z0-9])s\d{1,3}\s*[-_. ]*e(?:p)?\s*0*(\d{1,5})(?=$|[^0-9])/i,
      /(?:episode|ep|الحلقة|الحلقه|حلقة)\s*[-_. #]*0*(\d{1,5})(?=$|[^0-9])/i
    ];
    for (const pattern of patterns) {
      const match = source.match(pattern);
      if (match) return String(Number(match[1]));
    }
    const numbers = [...source.matchAll(/(?:^|[^0-9])(\d{1,5})(?=$|[^0-9])/g)]
      .map(match => Number(match[1]))
      .filter(number => number > 0 && ![480, 576, 720, 1080, 1440, 2160, 2020, 2021, 2022, 2023, 2024, 2025, 2026].includes(number));
    return numbers.length ? String(numbers[numbers.length - 1]) : null;
  };

  // Filename wins; caption is only a fallback when the filename has no number.
  return detectFromSource(fileName) || detectFromSource(caption);
}
async function sendTelegramMedia(ctx, media, caption) {
  if (!media?.fileId) throw new Error('ملف الوسائط غير موجود.');
  if (media.type === 'photo') return ctx.replyWithPhoto(media.fileId, { caption });
  if (media.type === 'video') return ctx.replyWithVideo(media.fileId, { caption });
  if (media.type === 'animation') return ctx.replyWithAnimation(media.fileId, { caption });
  if (media.type === 'voice') return ctx.replyWithVoice(media.fileId, { caption });
  if (media.type === 'audio') return ctx.replyWithAudio(media.fileId, { caption });
  return ctx.replyWithDocument(media.fileId, { caption });
}
const ownerOnly = ctx => ctx.from?.id === config.ownerId;

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const fadeHostDeployStateFile = path.resolve(config.dataDir, 'shared', 'fadehost-deploy-state.json');

function readFadeHostDeployState() {
  try {
    const state = JSON.parse(fs.readFileSync(fadeHostDeployStateFile, 'utf8'));
    return { cooldownUntil: Math.max(0, Number(state?.cooldownUntil) || 0) };
  } catch {
    return { cooldownUntil: 0 };
  }
}

function writeFadeHostDeployState(state) {
  fs.mkdirSync(path.dirname(fadeHostDeployStateFile), { recursive: true });
  const temp = fadeHostDeployStateFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, fadeHostDeployStateFile);
}

function getFadeHostCooldownMs() {
  return Math.max(0, readFadeHostDeployState().cooldownUntil - Date.now());
}

function formatWaitTime(ms) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes ? (minutes + ' دقيقة' + (remainder ? ' و' + remainder + ' ثانية' : '')) : seconds + ' ثانية';
}

export async function triggerFadeHostDeploy() {
  if (fadeHostDeployInProgress) throw new Error('يوجد تحديث للاستضافة قيد التنفيذ بالفعل.');
  fadeHostDeployInProgress = true;
  try {
    return await requestFadeHostDeploy();
  } finally {
    fadeHostDeployInProgress = false;
  }
}

function requestFadeHostDeploy(onRateLimit = async () => {}) {
  const token = String(process.env.FADEHOST_TOKEN || '').trim();
  const appId = String(process.env.FADEHOST_APP_ID || '').trim();
  if (!token) throw new Error('أضف FADEHOST_TOKEN في Environment Variables.');
  if (!appId) throw new Error('أضف FADEHOST_APP_ID باسم التطبيق أو معرّفه من FadeHost.');
  if (!/^[A-Za-z0-9_-]{2,100}$/.test(appId)) throw new Error('قيمة FADEHOST_APP_ID غير صحيحة.');

  const cooldownMs = getFadeHostCooldownMs();
  if (cooldownMs > 0) {
    throw new Error('FadeHost طلب الانتظار بسبب حدّ الطلبات. جرّب مرة أخرى بعد ' + formatWaitTime(cooldownMs) + '.');
  }

  const runOnce = () => new Promise((resolve, reject) => {
    const child = spawn('npx', ['--yes', 'fadehost', 'apps', 'deploy', appId, '--json'], {
      env: { ...process.env, FADEHOST_TOKEN: token },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });
    let stdout = '', stderr = '';
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', chunk => { stdout = (stdout + chunk).slice(-2000); });
    child.stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-3000); });
    child.once('error', error => reject(new Error('تعذر تشغيل أداة FadeHost: ' + error.message)));
    child.once('close', code => {
      if (code === 0) resolve(stdout.trim() || true);
      else reject(new Error((stderr.trim() || stdout.trim() || 'انتهى أمر النشر برمز ' + code).slice(-1200)));
    });
  });

  return (async () => {
    let lastError;
    let sawRateLimit = false;
    const retryDelays = [30_000, 60_000, 120_000];

    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const result = await runOnce();
        writeFadeHostDeployState({ cooldownUntil: 0 });
        return result;
      } catch (error) {
        lastError = error;
        const message = String(error?.message || error);
        const limited = /slow down|rate.?limit|too many|429|throttl|asked for a pause/i.test(message);
        if (!limited) break;

        sawRateLimit = true;
        if (attempt >= retryDelays.length) break;

        const waitMs = retryDelays[attempt];
        console.warn(`FadeHost rate limit; retry ${attempt + 1}/3 after ${waitMs}ms:`, message);
        await onRateLimit({ attempt: attempt + 1, total: retryDelays.length, waitMs });
        await wait(waitMs);
      }
    }

    if (sawRateLimit) {
      const cooldownUntil = Date.now() + 5 * 60_000;
      writeFadeHostDeployState({ cooldownUntil });
      throw new Error('FadeHost ما زال يرفض الطلبات بسبب حدّ الاستخدام. أوقفت المحاولات لحماية التطبيق؛ جرّب بعد 5 دقائق.');
    }

    throw lastError || new Error('تعذر بدء النشر على FadeHost.');
  })();
}
function linksAdminKeyboard(settings = readTelegramSettings()) {
  return new InlineKeyboard()
    .text(settings.verificationEnabled ? '🟢 إيقاف التحقق' : '🔴 تشغيل التحقق', 'links:toggle').row()
    .text('➕ إضافة رابط اشتراك', 'links:add').row()
    .text('📋 عرض الروابط', 'links:list').row()
    .text('🗑️ حذف رابط', 'links:delete').row()
    .text('↩️ إدارة الأنمي', 'admin:anime');
}
function subscriptionKeyboard(settings) {
  const kb = new InlineKeyboard();
  for (const link of settings.requiredLinks) kb.url('🔗 ' + link.title.slice(0, 48), link.url).row();
  kb.text('🔄 التحقق من الاشتراك', 'sub:verify');
  return kb;
}
async function checkRequiredSubscriptions(userId) {
  const settings = readTelegramSettings();
  if (!settings.verificationEnabled) return { ok: true, settings };
  for (const link of settings.requiredLinks) {
    if (!link.chatId) return { ok: false, unavailable: true, link, settings };
    try {
      const member = await bot.api.getChatMember(link.chatId, userId);
      const joined = ['creator', 'administrator', 'member'].includes(member.status) || (member.status === 'restricted' && member.is_member === true);
      if (!joined) return { ok: false, link, settings };
    } catch (error) {
      console.error('Telegram membership check failed:', link.title, error?.description || error?.message || error);
      return { ok: false, unavailable: true, link, settings };
    }
  }
  return { ok: true, settings };
}
async function showSubscriptionGate(ctx, result) {
  const settings = result?.settings || readTelegramSettings();
  let message = '🔒 لازم تشترك في القنوات أو المجموعات المطلوبة قبل استخدام مكتبة الأنمي.';
  if (!settings.requiredLinks.length) message += '\nلا توجد روابط اشتراك مضافة حاليًا. تواصل مع إدارة البوت.';
  if (result?.unavailable) message += '\n\n⚠️ تعذر التحقق من الاشتراك في «' + (result.link?.title || 'أحد الروابط') + '». تأكد أن البوت مشرف في القناة أو المجموعة وأن معرّفها صحيح.';
  await ctx.reply(message, { reply_markup: subscriptionKeyboard(settings) });
}
const mainKeyboard = (isOwner = false) => {
  const kb = new InlineKeyboard()
    .text('🖥️ الأنمي', 'library:home').text('🎮 الألعاب', 'games:home').row()
;
  if (isOwner) kb.row().text('📱 إدارة واتساب', 'admin:whatsapp');
  return kb;
};
const whatsappKeyboard = () => new InlineKeyboard()
  .text('✏️ تغيير الاسم', 'admin:rename-bot').text('➕ ربط رقم', 'wa:pair').row()
  .text('🔐 كود المعلومات', 'admin:info-codes').row()
  .text('📱 الأرقام المرتبطة', 'wa:list').text('🔓 إلغاء ربط', 'wa:unlink').row()
  .text('🧩 محرك واتساب', 'wa:engine').row()
  .text('⭐ اختيار الأساسي', 'wa:primary:choose').row()
  .text('📊 الحالة', 'wa:status').text('📜 السجلات', 'wa:logs').row()
  .text('▶️ تشغيل الكل', 'wa:start').text('⏹ إيقاف الكل', 'wa:stop').row()
  .text('🔄 إعادة تشغيل الكل', 'wa:restart').row()
  .text('🧹 مسح كل الجلسات', 'wa:reset').row()
  .text('↩️ لوحة الإدارة', 'admin:home');
const adminKeyboard = () => new InlineKeyboard()
  .text('🔑 كلمة سر التنصيب', 'admin:install-codes').text('🔐 كود معلومات', 'admin:info-codes').row()
  .text('🖥️ كلمة سر الأنمي', 'admin:anime-password').text('📱 الأرقام المرتبطة', 'wa:list').row()
  .text('➕ ربط رقم', 'wa:pair').text('🔓 إلغاء ربط رقم', 'wa:unlink').row()
  .text('✏️ تغير اسم', 'admin:rename-bot').text('⭐ اختيار الأساسي', 'wa:primary:choose').row()
  .text('▶️ تشغيل الكل', 'wa:start').text('⏹ إيقاف الكل', 'wa:stop').row()
  .text('🔄 إعادة تشغيل الكل', 'wa:restart').row()
  .text('📊 الحالة', 'wa:status').text('📜 السجلات', 'wa:logs').row()
  .text('🧹 مسح السجلات', 'wa:clear-logs').row()
  .text('↩️ رجوع', 'home');
function commandPreviewCategoriesKeyboard() {
  const kb = new InlineKeyboard();
  for (const group of commandPreviewGroups) kb.text(group.category, 'preview:group:' + group.id + ':0').row();
  kb.text(hiddenOtherPreview.label, 'preview:other').row();
  kb.text('↩️ لوحة الإدارة', 'admin:home');
  return kb;
}
function commandPreviewGroupKeyboard(group, page = 0) {
  const kb = new InlineKeyboard(), pageSize = 10, start = page * pageSize;
  group.commands.slice(start, start + pageSize).forEach((item, offset) => kb.text((item.label || 'معاينة').slice(0, 48), 'preview:item:' + group.id + ':' + (start + offset)).row());
  const pages = Math.ceil(group.commands.length / pageSize);
  if (pages > 1) {
    if (page > 0) kb.text('⬅️ السابق', 'preview:group:' + group.id + ':' + (page - 1));
    if (page + 1 < pages) kb.text('التالي ➡️', 'preview:group:' + group.id + ':' + (page + 1));
    kb.row();
  }
  kb.text('↩️ الفئات', 'admin:command-previews');
  return kb;
}
const whatsappNumbersKeyboard = (items, prefix = 'wa:primary:set:') => {
  const kb = new InlineKeyboard();
  for (const item of items) kb.text((item.primary ? '⭐ ' : '📱 ') + '+' + item.number + (item.running ? ' 🟢' : ' ⚪'), prefix + item.number).row();
  kb.text('↩️ إدارة واتساب', 'admin:whatsapp');
  return kb;
};
const whatsappInstanceControlsKeyboard = items => {
  const kb = new InlineKeyboard();
  for (const item of items.slice(0, 20)) {
    kb.text('▶️ تشغيل +' + item.number, 'wa:instance:start:' + item.number)
      .text('⏹ إيقاف', 'wa:instance:stop:' + item.number)
      .text('🔄 إعادة', 'wa:instance:restart:' + item.number).row()
      .text('🔓 إلغاء ربط الرقم +' + item.number, 'wa:unlink:select:' + item.number).row();
  }
  kb.text('↩️ إدارة واتساب', 'admin:whatsapp');
  return kb;
};
const animeAdminKeyboard = () => new InlineKeyboard()
  .text('➕ إضافة أنمي', 'anime:add').row()
  .text('📁 إضافة قسم', 'anime:section').row()
  .text('🖼️ ضبط صور الأنمي والأقسام', 'anime:section:image').row()
  .text('🎬 إضافة حلقة', 'anime:episode').row()
  .text('📢 نشر حلقة', 'publish:anime').row()
  .text('📡 وجهات النشر', 'publish:channels').row()
  .text('🔗 الروابط والتحقق من الاشتراك', 'admin:links').row()
  .text('📱 إدارة واتساب', 'admin:whatsapp').row()
  .text('🗑️ حذف أنمي', 'anime:delete').row()
  .text('↩️ القائمة الرئيسية', 'home');
function animePicker(prefix) {
  const anime = getTelegramAnimeEntries();
  const kb = new InlineKeyboard();
  anime.forEach(([name], i) => kb.text('🖥️ ' + name, prefix + i).row());
  kb.text('↩️ إدارة الأنمي', 'admin:anime');
  return { anime, keyboard: kb };
}
const ownerDeny = async ctx => {
  if (ctx.callbackQuery) {
    try { await ctx.answerCallbackQuery({ text: 'هذه الوظيفة للمالك فقط.' }); } catch {}
  }
  await ctx.reply('⛔ هذه الوظيفة للمالك فقط.');
};
async function showHome(ctx) {
  await ctx.reply('🖥️ مرحبًا بك في مكتبة الأنمي!\nاختر الأنمي لمشاهدة الأقسام والحلقات:', { reply_markup: mainKeyboard(ownerOnly(ctx)) });
}
async function showAdmin(ctx) {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.reply('🛠️ لوحة الإدارة — اختر القسم المطلوب:', { reply_markup: adminKeyboard() });
}
async function showLibrary(ctx) {
  const anime = getTelegramAnimeEntries();
  if (!anime.length) return ctx.reply('🖥️ مكتبة الأنمي فارغة حاليًا.');
  const kb = new InlineKeyboard();
  anime.forEach(([name], i) => kb.text('🖥️ ' + name, 'lib:a:' + i).row());
  kb.text('↩️ الرئيسية', 'home').row();
  await ctx.reply('🖥️ مكتبة الأنمي\nاختر الأنمي:', { reply_markup: kb });
}
async function showAnime(ctx, animeIndex) {
  const anime = getTelegramAnimeEntries()[animeIndex];
  if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
  const sections = entries(anime[1].sections);
  if (!sections.length) return ctx.reply('📁 لا توجد أقسام مضافة لهذا الأنمي.');
  const kb = new InlineKeyboard();
  sections.forEach(([name], i) => kb.text('📁 ' + name, 'lib:s:' + animeIndex + ':' + i).row());
  kb.text('↩️ مكتبة الأنمي', 'library:home');
  const caption = frameMessage('🖥️ ' + anime[0] + '\nاختر القسم:');
  if (anime[1].image?.fileId) return ctx.replyWithPhoto(anime[1].image.fileId, { caption, reply_markup: kb });
  if (anime[1].image?.url) return ctx.replyWithPhoto(anime[1].image.url, { caption, reply_markup: kb });
  return ctx.reply(caption, { reply_markup: kb });
}
async function showSection(ctx, animeIndex, sectionIndex) {
  const anime = getTelegramAnimeEntries()[animeIndex];
  const section = anime && entries(anime[1].sections)[sectionIndex];
  if (!section) return ctx.reply('❌ القسم غير موجود.');
  const data = normalizeSection(section[1]);
  if (!data.episodes.length) return ctx.reply('🎬 لا توجد حلقات في هذا القسم.');
  const kb = new InlineKeyboard();
  data.episodes.forEach((episode, i) => kb.text('▶️ الحلقة ' + episode.number, 'lib:e:' + animeIndex + ':' + sectionIndex + ':' + i).row());
  kb.text('↩️ الأقسام', 'lib:a:' + animeIndex);
  const caption = frameMessage('📺 ' + anime[0] + ' — ' + section[0] + '\nاختر رقم الحلقة:');
  if (data.image?.fileId) return ctx.replyWithPhoto(data.image.fileId, { caption, reply_markup: kb });
  if (data.image?.url) return ctx.replyWithPhoto(data.image.url, { caption, reply_markup: kb });
  return ctx.reply(caption, { reply_markup: kb });
}
async function sendEpisode(ctx, animeIndex, sectionIndex, episodeIndex) {
  const anime = getTelegramAnimeEntries()[animeIndex];
  const section = anime && entries(anime[1].sections)[sectionIndex];
  const data = section && normalizeSection(section[1]);
  const episode = data && data.episodes[episodeIndex];
  if (!episode) return ctx.reply('❌ الحلقة غير متاحة.');
  const caption = frameMessage('🖥️ ' + anime[0] + ' — ' + section[0] + '\n🎬 الحلقة ' + episode.number);
  const isUrl = value => /^https?:\/\//i.test(String(value || ''));
  const languages = episode.languages && typeof episode.languages === 'object'
    ? episode.languages
    : { original: { url: episode.url, qualities: episode.qualities || {} } };
  const keyboard = new InlineKeyboard();
  let links = 0;
  for (const [key, label] of [['original','🌍 الأصلية'],['dubbed','🎙️ الدبلجة'],['english','🇬🇧 الإنجليزية'],['arabic','🇪🇬 العربية القديمة']]) {
    const version = languages[key];
    if (!version) continue;
    if (isUrl(version.url)) {
      keyboard.url(label, String(version.url)).row();
      links++;
    }
    for (const [quality, url] of Object.entries(version.qualities || {})) {
      if (!isUrl(url)) continue;
      keyboard.url(label + ' — ' + quality, String(url)).row();
      links++;
    }
  }
  const legacyUrl = isUrl(episode.url) ? String(episode.url) : '';
  if (!links && legacyUrl) {
    keyboard.url('▶️ فتح الحلقة', legacyUrl);
    links++;
  }
  if (episode.media?.fileId) {
    try { await sendTelegramMedia(ctx, episode.media, caption); }
    catch (error) { console.error('Stored Telegram episode media failed:', error?.description || error?.message || error); }
  }
  if (links) return ctx.reply(caption + '\n\nاختر النسخة أو الجودة المطلوبة من الأزرار:', { reply_markup: keyboard });
  if (!episode.media?.fileId) return ctx.reply('⚠️ الحلقة لا تحتوي على ملف وسائط أو رابط بديل.');
}
async function requestInput(ctx, type, prompt) {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  pendingInput.set(ctx.from.id, { step: type });
  await ctx.reply(prompt + '\n\nأرسل البيانات في رسالة واحدة. اكتب /cancel للإلغاء.');
}

async function sendEpisodeToDestination(chatId, episode, caption) {
  if (episode.media?.fileId) {
    const media = episode.media, opts = { caption };
    if (media.type === 'photo') return bot.api.sendPhoto(chatId, media.fileId, opts);
    if (media.type === 'video') return bot.api.sendVideo(chatId, media.fileId, opts);
    if (media.type === 'animation') return bot.api.sendAnimation(chatId, media.fileId, opts);
    if (media.type === 'audio') return bot.api.sendAudio(chatId, media.fileId, opts);
    if (media.type === 'voice') return bot.api.sendVoice(chatId, media.fileId, opts);
    return bot.api.sendDocument(chatId, media.fileId, opts);
  }
  const isUrl = value => /^https?:\/\//i.test(String(value || ''));
  const languages = episode.languages && typeof episode.languages === 'object'
    ? episode.languages
    : { original: { url: episode.url, qualities: episode.qualities || {} } };
  const keyboard = new InlineKeyboard();
  let links = 0;
  for (const [key, label] of [['original','🌍 الأصلية'],['dubbed','🎙️ الدبلجة'],['english','🇬🇧 الإنجليزية'],['arabic','🇪🇬 العربية القديمة']]) {
    const version = languages[key];
    if (!version) continue;
    if (isUrl(version.url)) { keyboard.url(label, String(version.url)).row(); links++; }
    for (const [quality, url] of Object.entries(version.qualities || {})) {
      if (!isUrl(url)) continue;
      keyboard.url(label + ' — ' + quality, String(url)).row();
      links++;
    }
  }
  if (!links && isUrl(episode.url)) { keyboard.url('▶️ فتح الحلقة', String(episode.url)); links++; }
  if (links) return bot.api.sendMessage(chatId, caption + '\nاختر النسخة أو الجودة:', { reply_markup: keyboard });
  throw new Error('الحلقة ليس لها ملف أو رابط');
}
async function publishEpisodesToChannels(ctx, anime, section, episodes) {
  const destinations = readTelegramSettings().publishChannels || [];
  if (!destinations.length) return ctx.reply('⚠️ لا توجد وجهات مسجلة للنشر. أضف البوت إلى قناة أو مجموعة أولًا.');
  let success = 0;
  const failures = [];
  for (const destination of destinations) {
    for (const episode of episodes) {
      const caption = frameMessage('🖥️ ' + anime + '\n📁 ' + section + '\n🎬 الحلقة ' + episode.number + '\n🌀 WABAM');
      try {
        await sendEpisodeToDestination(destination.id, episode, caption);
        success++;
      } catch (error) {
        failures.push('• ' + (destination.title || destination.username || destination.id) + ' — الحلقة ' + episode.number + ': ' + (error?.description || error?.message || 'تعذر الإرسال'));
      }
    }
  }
  const total = destinations.length * episodes.length;
  const report = ['📢 نتيجة نشر الحلقات', '🖥️ ' + anime, '📁 ' + section, '🎬 الحلقات: ' + episodes.map(item => item.number).join('، '), '', '✅ تم الإرسال: ' + success + ' من ' + total + ' عملية نشر', '📡 عدد الوجهات: ' + destinations.length];
  if (failures.length) report.push('', '⚠️ تعذر النشر في:', ...failures.slice(0, 25));
  return ctx.reply(report.join('\n'), { reply_markup: animeAdminKeyboard() });
}
async function publishEpisodeToChannels(ctx, anime, section, episode) {
  return publishEpisodesToChannels(ctx, anime, section, [episode]);
}

function publishAnimePicker(prefix) {
  const items = getTelegramAnimeEntries();
  const kb = new InlineKeyboard();
  items.forEach(([name], i) => kb.text('🖥️ ' + name, prefix + i).row());
  kb.text('↩️ إدارة الأنمي', 'admin:anime');
  return { items, keyboard: kb };
}

function renderPublishEpisodePicker(animeIndex, sectionIndex, selected = new Set()) {
  const anime = entries(readLibrary())[animeIndex];
  const section = anime && entries(anime[1].sections || {})[sectionIndex];
  if (!anime || !section) return null;
  const episodes = normalizeSection(section[1]).episodes;
  const kb = new InlineKeyboard();
  episodes.forEach((episode, index) => {
    kb.text((selected.has(index) ? '☑️ ' : '⬜ ') + 'الحلقة ' + episode.number,
      'publish:episode:toggle:' + animeIndex + ':' + sectionIndex + ':' + index).row();
  });
  kb.text('📢 نشر المحدد (' + selected.size + ')', 'publish:episodes:send:' + animeIndex + ':' + sectionIndex).row();
  kb.text('↩️ الأقسام', 'publish:anime:' + animeIndex);
  return { anime, section, episodes, keyboard: kb };
}

async function showAnimeAdmin(ctx) {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  const sent = await ctx.reply('🖥️ إدارة مكتبة الأنمي\nكل أنمي وقسم له صورة، ويمكن حفظ الحلقة كملف أو كرابط مباشر.', { reply_markup: animeAdminKeyboard() });
}
async function handleAdminInput(ctx, value) {
  const state = pendingInput.get(ctx.from.id);
  if (!state) return false;
  if (value === '/cancel') {
    pendingInput.delete(ctx.from.id);
    await ctx.reply('↩️ تم إلغاء العملية.');
    return true;
  }
  if (state.step === 'bot-name') {
    const name = value.trim().slice(0, 40);
    if (name.length < 2) return ctx.reply('⚠️ اكتب اسمًا من حرفين على الأقل.');
    const db = readWhatsAppDb() || {};
    db.botName = name;
    writeWhatsAppDb(db);
    pendingInput.delete(ctx.from.id);
    let telegramRenamed = false;
    try { await bot.api.setMyName({ name }); telegramRenamed = true; } catch (error) {
      console.warn('Telegram bot display name update:', error?.description || error?.message || error);
    }
    return ctx.reply('✅ تم حفظ اسم WABAM الجديد: ' + name + (telegramRenamed ? '\n✅ وتم تحديث اسم بوت تليجرام أيضًا.' : '\nℹ️ تم تحديث اسم WABAM في واتساب، وتعذر تحديث اسم تليجرام من الواجهة الحالية.'));
  }
  if (state.step === 'anime-password') {
    const password = value.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9]{4,32}$/.test(password)) return ctx.reply('⚠️ كلمة السر يجب أن تكون من 4 إلى 32 حرفًا أو رقمًا إنجليزيًا.');
    const settings = readTelegramSettings();
    settings.animePassword = password;
    writeTelegramSettings(settings);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تم حفظ كلمة سر إضافة الأنمي. استخدمها مع الأمر .انمي ن في واتساب.', { reply_markup: adminKeyboard() });
  }

  if (state.step === 'install-code' || state.step === 'info-code') {
    const code = value.replace(/\s+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{4,16}$/.test(code)) {
      return ctx.reply('⚠️ الكود لازم يكون من 4 إلى 16 حرفًا أو رقمًا إنجليزيًا، بدون مسافات أو رموز.');
    }
    if (state.step === 'install-code') {
      const store = readInstallCodes();
      store.codes = { [code]: { createdAt: Date.now(), usedBy: null, usedAt: null } };
      writeInstallCodes(store);
      pendingInput.delete(ctx.from.id);
      return ctx.reply('✅ تم حفظ كلمة سر .تنصيب التي اخترتها.\n🔑 كلمة السر:\n<pre><code>' + code + '</code></pre>\n📌 تلغي كلمة السر السابقة وتُستخدم مرة واحدة فقط.', { parse_mode: 'HTML', reply_markup: whatsappKeyboard() });
    }
    const store = readInfoAccess();
    store.codes = { [code]: { createdAt: Date.now(), usedBy: null } };
    writeInfoAccess(store);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تم حفظ كود .معلومات الذي اخترته.\n🔐 الكود: ' + code + '\n📌 يلغي الكود السابق ويمنح شخصًا واحدًا استخدامًا واحدًا لأمر .معلومات.', { reply_markup: whatsappKeyboard() });
  }

  const library = readLibrary();
  const fields = value.split('|').map(x => x.trim());
  if (state.step === 'publish-add-channel') {
    const raw = fields[0] || '';
    const linkedUsername = raw.match(/(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]{5,})/i)?.[1];
    const value = linkedUsername || raw;
    const chatRef = /^-?\d+$/.test(value) ? value : (/^[A-Za-z0-9_]{5,}$/.test(value.replace(/^@/, '')) ? '@' + value.replace(/^@/, '') : '');
    if (!chatRef) return ctx.reply('❌ أرسل @username أو رابط قناة/مجموعة عامة، أو Chat ID للوجهة الخاصة.');
    try {
      const chat = await bot.api.getChat(chatRef);
      if (!['channel', 'group', 'supergroup'].includes(chat.type)) return ctx.reply('❌ الوجهة لازم تكون قناة أو مجموعة تليجرام.');
      const me = await bot.api.getMe();
      const member = await bot.api.getChatMember(chat.id, me.id);
      const isChannel = chat.type === 'channel';
      const canSend = isChannel
        ? ['administrator', 'creator'].includes(member.status) && member.can_post_messages !== false
        : !['left', 'kicked'].includes(member.status) && member.can_send_messages !== false;
      if (!canSend) return ctx.reply(isChannel
        ? '⚠️ البوت ليس مشرفًا في القناة أو لا يملك صلاحية النشر.'
        : '⚠️ البوت ليس عضوًا في المجموعة أو لا يملك صلاحية إرسال الرسائل.');
      const settings = readTelegramSettings();
      settings.publishChannels ||= [];
      settings.publishChannels = settings.publishChannels.filter(item => String(item.id) !== String(chat.id));
      settings.publishChannels.push({ id: chat.id, type: chat.type, title: chat.title || chat.username || String(chat.id), username: chat.username || '' });
      writeTelegramSettings(settings);
      pendingInput.delete(ctx.from.id);
      return ctx.reply('✅ تمت إضافة وجهة النشر (' + (isChannel ? 'قناة' : 'مجموعة') + '): ' + (chat.title || chat.username || chat.id), { reply_markup: publishChannelsKeyboard(settings) });
    } catch (error) {
      return ctx.reply('❌ تعذر إضافة الوجهة: ' + (error?.description || error?.message || 'تأكد من الرابط وأن البوت موجود في الوجهة.'));
    }
  }
  if (state.step === 'link-add') {
    const [title, rawUrl, rawChatId] = fields;
    if (!title || !rawUrl) return ctx.reply('❌ الصيغة: اسم الرابط | رابط تليجرام | @username أو Chat ID');
    let parsed;
    try { parsed = new URL(rawUrl); } catch { return ctx.reply('❌ الرابط غير صحيح. أرسل رابطًا يبدأ بـ https:// أو http://'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) return ctx.reply('❌ نوع الرابط غير مدعوم.');
    let chatId = rawChatId || '';
    if (!chatId && parsed.hostname.toLowerCase() === 't.me') {
      const match = parsed.pathname.match(/^\/([A-Za-z0-9_]{5,})\/?$/);
      if (match) chatId = '@' + match[1];
    }
    if (!chatId || !(/^@[A-Za-z0-9_]{5,}$/.test(chatId) || /^-100\d+$/.test(chatId))) {
      return ctx.reply('⚠️ أرسل مع الرابط معرّف القناة أو المجموعة أيضًا.\nالصيغة: اسم الرابط | https://t.me/username | @username\nللرابط الخاص: اسم الرابط | رابط الدعوة | -1001234567890\nويجب أن يكون البوت مشرفًا في القناة أو المجموعة.');
    }
    const settings = readTelegramSettings();
    settings.requiredLinks.push({ title: title.slice(0, 60), url: parsed.toString(), chatId });
    writeTelegramSettings(settings);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تمت إضافة رابط الاشتراك: ' + title + '\nسيظهر للمستخدمين، وسيُفحص اشتراكهم فيه عند تفعيل التحقق.', { reply_markup: linksAdminKeyboard(settings) });
  }
  if (state.step === 'episode-upload') {
    const urlMatch = value.match(/https?:\/\/[^\s]+/i);
    if (!urlMatch) return ctx.reply('🎬 أرسل ملف الحلقة، أو أرسل رابطها بهذه الصيغة:\nالحلقة 4 | https://example.com/episode');
    const episodeNo = detectEpisodeNumber(value);
    if (!episodeNo) return ctx.reply('⚠️ اكتب رقم الحلقة مع الرابط، مثل:\nالحلقة 4 | https://example.com/episode');
    let episodeUrl;
    try { episodeUrl = new URL(urlMatch[0].replace(/[),.]+$/, '')).toString(); } catch { return ctx.reply('❌ رابط الحلقة غير صحيح.'); }
    const anime = library[state.animeName];
    const section = anime && normalizeSection(anime.sections?.[state.sectionName]);
    if (!section) return ctx.reply('❌ القسم لم يعد موجودًا.');
    const index = section.episodes.findIndex(item => String(item.number) === String(episodeNo));
    const previous = index >= 0 ? section.episodes[index] : {};
    const episode = { ...previous, number: episodeNo, url: episodeUrl };
    if (index >= 0) section.episodes[index] = episode;
    else section.episodes.push(episode);
    section.episodes.sort((a, b) => Number(a.number) - Number(b.number));
    anime.sections[state.sectionName] = section;
    writeLibrary(library);
    state.uploadedCount = Number(state.uploadedCount || 0) + 1;
    pendingInput.set(ctx.from.id, state);
    return ctx.reply('✅ تم حفظ رابط الحلقة ' + episodeNo + '.\n📦 إجمالي الدفعة: ' + state.uploadedCount + '\nأرسل المزيد أو /done لإنهاء الإضافة.');
  }
  if (state.step === 'anime-name') {
    const name = value.trim();
    if (!name || name.length > 80) return ctx.reply('❌ اكتب اسم أنمي صحيحًا لا يتجاوز 80 حرفًا.');
    pendingInput.set(ctx.from.id, { step: 'anime-photo', name });
    return ctx.reply('🖼️ صورة الأنمي اختيارية. ابعتها الآن أو اضغط تخطي.', {
      reply_markup: new InlineKeyboard().text('⏭️ تخطي الصورة', 'anime:skip-photo')
    });
  }
  if (state.step === 'section-name') {
    const sectionName = value.trim();
    if (!sectionName || sectionName.length > 80) return ctx.reply('❌ اكتب اسم قسم صحيحًا لا يتجاوز 80 حرفًا.');
    const anime = library[state.animeName];
    if (!anime) return ctx.reply('❌ الأنمي لم يعد موجودًا.');
    anime.sections ||= {};
    // Create the section without touching any episodes already stored under that name.
    anime.sections[sectionName] = normalizeSection(anime.sections[sectionName]);
    writeLibrary(library);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تمت إضافة القسم: ' + sectionName + '\n🖼️ لإضافة صورته استخدم زر «إضافة صورة قسم» المنفصل.', { reply_markup: animeAdminKeyboard() });
  }

  if (state.step === 'section-details') {
    const [animeName, sectionName] = fields;
    if (!animeName || !sectionName || !library[animeName]) return ctx.reply('❌ الصيغة: اسم الأنمي | اسم القسم، وتأكد أن الأنمي موجود.');
    pendingInput.set(ctx.from.id, { step: 'section-photo', animeName, sectionName });
    return ctx.reply('🖼️ ابعت صورة القسم الآن.');
  }
  if (state.step === 'episode-details') {
    const [animeName, sectionName, episodeNo] = fields;
    const section = library[animeName]?.sections?.[sectionName];
    if (!section || !episodeNo) return ctx.reply('❌ الصيغة: اسم الأنمي | اسم القسم | رقم الحلقة، وتأكد من وجود القسم.');
    pendingInput.set(ctx.from.id, { step: 'episode-media', animeName, sectionName, episodeNo });
    return ctx.reply('🎬 ابعت ملف الحلقة الآن: فيديو أو صورة أو صوت أو مستند.');
  }
  if (state.step === 'delete') {
    const name = value.trim();
    if (!library[name]) return ctx.reply('❌ الأنمي غير موجود.');
    delete library[name];
    writeLibrary(library);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('🗑️ تم حذف الأنمي وأقسامه وحلقاته.', { reply_markup: animeAdminKeyboard() });
  }
  return false;
}
async function handleAdminMedia(ctx) {
  const state = pendingInput.get(ctx.from.id);
  if (!state) return false;
  const media = extractTelegramMedia(ctx.message);
  if (!media) return ctx.reply('⚠️ ابعت صورة أو فيديو أو ملف وسائط مدعوم.');
  const library = readLibrary();
  if (state.step === 'anime-photo') {
    library[state.name] ||= { sections: {} };
    library[state.name].image = media;
    library[state.name].sections ||= {};
    writeLibrary(library);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تمت إضافة الأنمي وصورته: ' + state.name, { reply_markup: animeAdminKeyboard() });
  }
  if (state.step === 'anime-image-only') {
    if (media.type !== 'photo') return ctx.reply('⚠️ أرسل صورة فقط للأنمي.');
    const anime = library[state.animeName];
    if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
    anime.image = media;
    anime.sections ||= {};
    writeLibrary(library);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تمت إضافة صورة الأنمي نفسه: ' + state.animeName + '\n📁 الأقسام والحلقات لم تتغير.', { reply_markup: animeAdminKeyboard() });
  }
  if (state.step === 'section-photo' || state.step === 'section-image-only') {
    if (state.step === 'section-image-only' && media.type !== 'photo') return ctx.reply('⚠️ أرسل صورة فقط لهذا القسم.');
    const anime = library[state.animeName];
    if (!anime) return ctx.reply('❌ الأنمي لم يعد موجودًا.');
    anime.sections ||= {};
    const section = normalizeSection(anime.sections[state.sectionName]);
    section.image = media;
    anime.sections[state.sectionName] = section;
    writeLibrary(library);
    pendingInput.delete(ctx.from.id);
    return ctx.reply('✅ تمت إضافة صورة القسم: ' + state.sectionName + '\n📁 الحلقات الموجودة لم تتغير.', { reply_markup: animeAdminKeyboard() });
  }
  if (state.step === 'episode-upload' || state.step === 'episode-media') {
    const episodeNo = state.episodeNo || detectEpisodeNumber(media.fileName, ctx.message?.caption || '');
    if (!episodeNo) return ctx.reply('⚠️ لم أستطع تحديد رقم الحلقة من اسم الملف. أعد تسميته مثل Episode 12 أو اكتب الرقم في وصف الملف.');
    const anime = library[state.animeName];
    const section = anime && normalizeSection(anime.sections?.[state.sectionName]);
    if (!section) return ctx.reply('❌ القسم لم يعد موجودًا.');
    const index = section.episodes.findIndex(item => String(item.number) === String(episodeNo));
    const previous = index >= 0 ? section.episodes[index] : {};
    const episode = { ...previous, number: episodeNo, media };
    if (index >= 0) section.episodes[index] = episode;
    else section.episodes.push(episode);
    section.episodes.sort((a, b) => Number(a.number) - Number(b.number));
    anime.sections[state.sectionName] = section;
    writeLibrary(library);
    state.uploadedCount = Number(state.uploadedCount || 0) + 1;
    pendingInput.set(ctx.from.id, state);
    return ctx.reply('✅ تم حفظ الحلقة ' + episodeNo + ' تلقائيًا.\n🖥️ ' + state.animeName + '\n📁 ' + state.sectionName + '\n📦 إجمالي الدفعة: ' + state.uploadedCount + '\nأرسل الحلقة التالية أو /done لإنهاء الإضافة.');
  }


  return false;
}

const pairingResendAt = new Map();
setLinkedNotifier(async (chatId, number) => {
  linkedInstallChoices.set(String(chatId), { number, expiresAt: Date.now() + 10 * 60_000 });
  await bot.api.sendMessage(chatId, frameMessage('✅ تم ربط واتساب بنجاح: +' + number + '\nاختر النظام:'), {
    reply_markup: new InlineKeyboard().text('🐧 لينكس', 'install:os:linux').text('🪟 ويندوز', 'install:os:windows')
  });
});

setPairingNotifier(async (chatId, code, number) => {
  const key = String(chatId);
  const publicExpiry = Number(publicInstallPairingChats.get(key) || 0);
  const isPublicInstall = publicExpiry > Date.now();
  if (key !== String(config.ownerId) && !isPublicInstall) {
    console.error('Blocked pairing-code delivery to an unapproved Telegram chat.');
    return;
  }
  await bot.api.sendMessage(chatId, frameMessage('🔐 رمز ربط الرقم +' + number + ':\n\n' + code + '\n\nافتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← الربط باستخدام رقم الهاتف. أدخل الرمز كما هو. لا تشاركه مع أحد.'), {
    reply_markup: (() => { const kb = new InlineKeyboard().add({ text: '📋 نسخ الكود', copy_text: { text: String(code) } }); if (!isPublicInstall) kb.row().text('🔄 إعادة إرسال رمز الربط', 'wa:pair:resend:' + number); return kb; })()
  });
  if (isPublicInstall) publicInstallPairingChats.delete(key);
});

bot.callbackQuery(/^wa:pair:resend:(\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  if (ctx.chat?.type !== 'private') return ctx.answerCallbackQuery({ text: 'رمز الربط متاح في المحادثة الخاصة فقط.', show_alert: true });
  const number = ctx.match[1];
  const now = Date.now();
  const last = pairingResendAt.get(number) || 0;
  if (now - last < 15000) {
    await ctx.answerCallbackQuery({ text: 'انتظر قليلًا قبل طلب رمز جديد.', show_alert: true });
    return;
  }
  await ctx.answerCallbackQuery({ text: 'جارٍ طلب رمز ربط جديد...' });
  pairingResendAt.set(number, now);
  try {
    await resendPairingCode(number, config);
    await ctx.reply('🔄 أعدت تشغيل طلب الربط للرقم +' + number + '. سيصل الرمز الجديد هنا خلال لحظات.');
  } catch (error) {
    pairingResendAt.delete(number);
    await ctx.reply('❌ تعذر طلب رمز جديد: ' + (error?.message || error));
  }
});

bot.use(async (ctx, next) => {
  if (!ctx.from || ownerOnly(ctx)) return next();
  if (['.تنصيب', '/install'].includes(String(ctx.message?.text || '').trim()) || publicInstallWaitingForNumber.has(ctx.from.id)) return next();
  const settings = readTelegramSettings();
  if (!settings.verificationEnabled) return next();
  if (ctx.callbackQuery?.data === 'sub:verify') return next();
  const result = await checkRequiredSubscriptions(ctx.from.id);
  if (result.ok) return next();
  if (ctx.callbackQuery) {
    try { await ctx.answerCallbackQuery({ text: 'اشترك في الروابط المطلوبة ثم اضغط تحقق.' }); } catch {}
  }
  await showSubscriptionGate(ctx, result);
});

bot.hears(/^(?:\.تنصيب|\/install)$/u, async ctx => {
  if (!ctx.from) return;
  if (ctx.chat?.type !== 'private') {
    return ctx.reply('📩 افتح المحادثة الخاصة مع البوت واكتب .تنصيب لإكمال ربط رقمك بأمان.');
  }
  const now = Date.now();
  for (const [userId, pending] of publicInstallWaitingForNumber) if (pending.expiresAt <= now) publicInstallWaitingForNumber.delete(userId);
  for (const [chatId, expiry] of publicInstallPairingChats) if (expiry <= now) publicInstallPairingChats.delete(chatId);
  if (publicInstallCooldowns.size > 2000) publicInstallCooldowns.clear();
  const last = publicInstallCooldowns.get(ctx.from.id) || 0;
  if (now - last < 60_000) return ctx.reply('⏳ انتظر دقيقة قبل بدء طلب تنصيب جديد.');
  if (publicInstallWaitingForNumber.size >= 20 && !publicInstallWaitingForNumber.has(ctx.from.id)) {
    return ctx.reply('⚠️ يوجد عدد كبير من طلبات التنصيب حاليًا. حاول لاحقًا.');
  }
  publicInstallCooldowns.set(ctx.from.id, now);
  publicInstallWaitingForNumber.delete(ctx.from.id);
  publicInstallWaitingForNumber.set(ctx.from.id, { chatId: ctx.chat.id, expiresAt: now + 5 * 60_000 });
  await ctx.reply('📱 أرسل رقم واتساب مع مفتاح الدولة، أرقام فقط.\nمثال: 201234567890\n/cancel للإلغاء.');
});
const linkedInstallChoices = new Map();
bot.callbackQuery(/^install:os:(linux|windows)$/, async ctx => {
  if (!ctx.from || ctx.chat?.type !== 'private') return ctx.answerCallbackQuery();
  const choice = linkedInstallChoices.get(String(ctx.chat.id));
  if (!choice || choice.expiresAt < Date.now()) return ctx.answerCallbackQuery({ text: 'انتهت مهلة الاختيار. ابدأ من جديد.', show_alert: true });
  await ctx.answerCallbackQuery();
  choice.os = ctx.match[1];
  const kb = new InlineKeyboard().text('📱 استخدام الرقم المربوط', 'install:number:linked').row().text('➕ استخدام رقم آخر', 'install:number:other');
  if (ownerOnly(ctx)) kb.row().text('👑 تعيين رقم البوت الأساسي', 'install:number:primary');
  await ctx.reply('🖥️ النظام المختار: ' + (choice.os === 'linux' ? 'لينكس' : 'ويندوز') + '\nاختر الرقم:', { reply_markup: kb });
});
bot.callbackQuery(/^install:number:(linked|other|primary)$/, async ctx => {
  if (!ctx.from || ctx.chat?.type !== 'private') return ctx.answerCallbackQuery();
  const key = String(ctx.chat.id), choice = linkedInstallChoices.get(key);
  if (!choice || !choice.os || choice.expiresAt < Date.now()) return ctx.answerCallbackQuery({ text: 'انتهت مهلة الاختيار.', show_alert: true });
  const action = ctx.match[1];
  if (action === 'primary' && !ownerOnly(ctx)) return ctx.answerCallbackQuery({ text: 'للمالك فقط.', show_alert: true });
  await ctx.answerCallbackQuery();
  if (action === 'other') {
    linkedInstallChoices.delete(key);
    publicInstallWaitingForNumber.set(ctx.from.id, { chatId: ctx.chat.id, expiresAt: Date.now() + 5 * 60_000 });
    return ctx.reply('📱 أرسل الرقم الآخر مع مفتاح الدولة.');
  }
  if (action === 'primary') await setPrimaryWhatsApp(choice.number, config);
  linkedInstallChoices.delete(key);
  await ctx.reply('✅ تم اختيار الرقم +' + choice.number + '. اختيار النظام تفضيل للتنصيب، وليس تغييرًا لنظام الخادم.');
});
bot.command(['start', 'help'], showHome);
bot.command('admin', showAdmin);
bot.command('cancel', async ctx => {
  pendingInput.delete(ctx.from.id);
  waitingForNumber.delete(ctx.from.id);
  publicInstallWaitingForNumber.delete(ctx.from.id);
  publishSelections.delete(ctx.from.id);
  await ctx.reply('تم إلغاء العملية.');
});
bot.command('done', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  const state = pendingInput.get(ctx.from.id);
  if (state?.step !== 'episode-upload') return ctx.reply('لا توجد دفعة حلقات مفتوحة حاليًا.');
  pendingInput.delete(ctx.from.id);
  await ctx.reply('✅ انتهت إضافة الحلقات.\n🖥️ ' + state.animeName + '\n📁 ' + state.sectionName + '\n🎬 عدد الحلقات المحفوظة: ' + Number(state.uploadedCount || 0), { reply_markup: animeAdminKeyboard() });
});

bot.callbackQuery('home', async ctx => { await ctx.answerCallbackQuery(); await showHome(ctx); });
bot.callbackQuery('emoji:dice', async ctx => {
  await ctx.answerCallbackQuery();
  const animated = ['🎲', '🎯', '🏀', '⚽', '🎳'];
  await ctx.replyWithDice(animated[Math.floor(Math.random() * animated.length)]);
});
bot.callbackQuery('games:home', async ctx => {
  await ctx.answerCallbackQuery();
  const keyboard = new InlineKeyboard()
    .text('♟️ الشطرنج', 'games:chess').text('⭕ إكس أو', 'games:xo').row()
    .text('🕵️ الجاسوس', 'games:spy').text('🧩 جمن', 'games:guess').row()
    .text('🎲 لودو', 'games:ludo').text('⚔️ المبارزة', 'games:duel').row()
    .text('↩️ رجوع', 'home');
  await ctx.reply('🎮 ألعاب SON Bot\nاختر اللعبة لتبدأ داخل Telegram:', { reply_markup: keyboard });
});
bot.callbackQuery(/^games:(xo|guess|spy|ludo|duel|chess)$/, async ctx => {
  await ctx.answerCallbackQuery();
  if (ctx.chat?.type !== 'private') return ctx.reply('افتح محادثة البوت الخاصة ثم شغّل اللعبة من هناك.');
  if (!config.gamesAppUrl || !config.gamesAppUrl.startsWith('https://')) {
    return ctx.reply('⚠️ رابط ألعاب تيليجرام غير مضبوط. أضف متغير GAMES_APP_URL برابط HTTPS الخاص بتطبيق الألعاب في FadeHost.');
  }
  const game = ctx.match[1];
  const names = { chess: 'الشطرنج', xo: 'إكس أو', guess: 'خمن شخصية', spy: 'الجاسوس', ludo: 'لودو', duel: 'المبارزة' };
  const page = game === 'chess' ? '/chess.html' : '/play.html?game=' + game;
  const url = config.gamesAppUrl.replace(/\/+$/, '') + page;
  await ctx.reply('🎮 ' + names[game] + ' — WABAM\nافتح اللعبة داخل Telegram. ويمكنك استخدام أمر اللعبة في WhatsApp لاستلام ملف قابل للتنزيل بدل الرابط.', {
    reply_markup: new InlineKeyboard().webApp('▶️ فتح اللعبة', url).row().text('↩️ ألعاب WABAM', 'games:home')
  });
});
bot.on('message:web_app_data', async ctx => {
  if (!ownerOnly(ctx)) return ctx.reply('⛔ إرسال ملف اللعبة إلى واتساب للمطور الأساسي فقط.');
  let payload;
  try { payload = JSON.parse(ctx.message?.web_app_data?.data || '{}'); }
  catch { return ctx.reply('⚠️ بيانات اللعبة غير صالحة. افتح اللعبة مرة أخرى وحاول مجددًا.'); }
  if (payload.action !== 'send_chess_file') return;
  try {
    await ctx.reply('📤 جاري إرسال زر تجربة Telegram Mini App للشطرنج إلى الجروب الأساسي...');
    const result = await sendTelegramChessFile(config);
    await ctx.reply('✅ تم إرسال زر تجربة الشطرنج إلى الجروب الأساسي.' + (result?.groupName ? '\n🏘️ الجروب: ' + result.groupName : '') + '\nافتح واتساب واضغط «فتح لعبة الشطرنج». ستفتح اللعبة في المتصفح كنسخة مستقلة على الجهاز.');
  } catch (error) {
    await ctx.reply('❌ تعذر إرسال ملف الشطرنج: ' + (error?.message || error));
  }
});
bot.callbackQuery('library:home', async ctx => { await ctx.answerCallbackQuery(); await showLibrary(ctx); });
bot.callbackQuery(/^lib:a:(\d+)$/, async ctx => { await ctx.answerCallbackQuery(); await showAnime(ctx, Number(ctx.match[1])); });
bot.callbackQuery(/^lib:s:(\d+):(\d+)$/, async ctx => { await ctx.answerCallbackQuery(); await showSection(ctx, Number(ctx.match[1]), Number(ctx.match[2])); });
bot.callbackQuery(/^lib:e:(\d+):(\d+):(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery();
  try { await sendEpisode(ctx, Number(ctx.match[1]), Number(ctx.match[2]), Number(ctx.match[3])); }
  catch (error) { await ctx.reply('❌ تعذر إرسال الحلقة: ' + (error?.message || 'خطأ غير معروف')); }
});

bot.callbackQuery('admin:home', async ctx => { await ctx.answerCallbackQuery(); await showAdmin(ctx); });
bot.callbackQuery('admin:anime', async ctx => { await ctx.answerCallbackQuery(); await showAnimeAdmin(ctx); });
bot.callbackQuery('admin:command-previews', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  await ctx.reply('🧾 معاينات أوامر WABAM\nهذه عروض ثابتة فقط؛ لا يُرسل أي أمر إلى واتساب ولا تُجرى تغييرات. اختر الفئة:', { reply_markup: commandPreviewCategoriesKeyboard() });
});
bot.callbackQuery(/^preview:group:([a-z-]+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const group = commandPreviewGroups.find(item => item.id === ctx.match[1]);
  if (!group) return ctx.reply('❌ الفئة غير موجودة.');
  const pageSize = 10, pages = Math.ceil(group.commands.length / pageSize), page = Math.min(Number(ctx.match[2]), Math.max(0, pages - 1));
  await ctx.editMessageText('🧾 ' + group.category + '\nاختر الأمر الذي تريد معاينته؛ لن يتم تشغيله:', { reply_markup: commandPreviewGroupKeyboard(group, page) });
});
bot.callbackQuery(/^preview:item:([a-z-]+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const group = commandPreviewGroups.find(item => item.id === ctx.match[1]), index = Number(ctx.match[2]), item = group?.commands[index];
  if (!item) return ctx.reply('❌ المعاينة غير موجودة.');
  const kind = item.previewable ? 'معاينة رد توضيحية' : 'الرد يعتمد على سياق أو بيانات حيّة';
  const text = ['🧾 ' + item.label, 'الأمر: ' + item.command, '', item.preview || 'لا تتوفر معاينة ثابتة.', '', item.note || '', '', 'للمعاينة فقط — لم يُرسل أمر إلى واتساب ولم تتغير أي بيانات.'].join('\n').slice(0, 3900);
  await ctx.editMessageText(text, { reply_markup: commandPreviewGroupKeyboard(group, Math.floor(index / 10)) });
});
bot.callbackQuery('preview:other', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(hiddenOtherPreview.preview, { reply_markup: new InlineKeyboard().text('↩️ الفئات', 'admin:command-previews') });
});

bot.callbackQuery('publish:anime', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const picker = publishAnimePicker('publish:anime:');
  if (!picker.items.length) return ctx.reply('🖥️ المكتبة فارغة. أضف أنمي أولًا.');
  await ctx.reply('📢 اختر الأنمي الذي تريد نشر حلقة منه:', { reply_markup: picker.keyboard });
});
bot.callbackQuery(/^publish:anime:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
  const sections = entries(anime[1].sections || {});
  if (!sections.length) return ctx.reply('📁 لا توجد أقسام لهذا الأنمي.');
  const kb = new InlineKeyboard();
  sections.forEach(([name], i) => kb.text('📁 ' + name, 'publish:section:' + ctx.match[1] + ':' + i).row());
  kb.text('↩️ اختيار الأنمي', 'publish:anime');
  await ctx.reply('📁 اختر القسم:', { reply_markup: kb });
});
bot.callbackQuery(/^publish:section:(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const animeIndex = Number(ctx.match[1]), sectionIndex = Number(ctx.match[2]);
  const picker = renderPublishEpisodePicker(animeIndex, sectionIndex);
  if (!picker) return ctx.reply('❌ القسم غير موجود.');
  if (!picker.episodes.length) return ctx.reply('🎬 لا توجد حلقات في هذا القسم.');
  publishSelections.set(ctx.from.id, { animeIndex, sectionIndex, selected: new Set() });
  await ctx.reply('🎬 اختر حلقة أو أكثر بالضغط عليها، ثم اضغط «نشر المحدد».', { reply_markup: picker.keyboard });
});
bot.callbackQuery(/^publish:episode:toggle:(\d+):(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  const animeIndex = Number(ctx.match[1]), sectionIndex = Number(ctx.match[2]), episodeIndex = Number(ctx.match[3]);
  const state = publishSelections.get(ctx.from.id);
  if (!state || state.animeIndex !== animeIndex || state.sectionIndex !== sectionIndex) {
    return ctx.answerCallbackQuery({ text: 'افتح اختيار الحلقات من جديد.' });
  }
  const picker = renderPublishEpisodePicker(animeIndex, sectionIndex, state.selected);
  if (!picker?.episodes[episodeIndex]) return ctx.answerCallbackQuery({ text: 'الحلقة غير موجودة.' });
  if (state.selected.has(episodeIndex)) state.selected.delete(episodeIndex);
  else state.selected.add(episodeIndex);
  publishSelections.set(ctx.from.id, state);
  await ctx.answerCallbackQuery();
  const updated = renderPublishEpisodePicker(animeIndex, sectionIndex, state.selected);
  await ctx.reply('🎬 تم تحديد ' + state.selected.size + ' حلقة. اختر المزيد أو اضغط «نشر المحدد».', { reply_markup: updated.keyboard });
});
bot.callbackQuery(/^publish:episodes:send:(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  const state = publishSelections.get(ctx.from.id);
  const animeIndex = Number(ctx.match[1]), sectionIndex = Number(ctx.match[2]);
  if (!state || state.animeIndex !== animeIndex || state.sectionIndex !== sectionIndex || !state.selected.size) {
    return ctx.answerCallbackQuery({ text: 'حدد حلقة واحدة على الأقل.' });
  }
  await ctx.answerCallbackQuery({ text: 'جارٍ نشر الحلقات المحددة...' });
  const anime = entries(readLibrary())[animeIndex];
  const section = anime && entries(anime[1].sections || {})[sectionIndex];
  if (!anime || !section) return ctx.reply('❌ الأنمي أو القسم غير موجود.');
  const episodes = normalizeSection(section[1]).episodes;
  const selected = [...state.selected].sort((a, b) => a - b).map(index => episodes[index]).filter(Boolean);
  publishSelections.delete(ctx.from.id);
  if (!selected.length) return ctx.reply('❌ لم يتم العثور على الحلقات المحددة.');
  await publishEpisodesToChannels(ctx, anime[0], section[0], selected);
});
bot.callbackQuery(/^publish:episode:(\d+):(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery({ text: 'جارٍ تجهيز النشر...' });
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  const section = anime && entries(anime[1].sections || {})[Number(ctx.match[2])];
  const data = section && normalizeSection(section[1]);
  const episode = data?.episodes[Number(ctx.match[3])];
  if (!anime || !section || !episode) return ctx.reply('❌ الحلقة غير موجودة.');
  const settings = readTelegramSettings();
  if (!(settings.publishChannels || []).length) return ctx.reply('⚠️ لا توجد قنوات مسجلة. أضف البوت مشرفًا أو أضف قناة من زر قنوات النشر.', { reply_markup: publishChannelsKeyboard(settings) });
  await publishEpisodeToChannels(ctx, anime[0], section[0], episode);
});
function publishChannelsKeyboard(settings = readTelegramSettings()) {
  return new InlineKeyboard()
    .text('➕ إضافة قناة أو مجموعة', 'publish:channel:add').row()
    .text('📋 عرض وجهات النشر', 'publish:channel:list').row()
    .text('↩️ إدارة الأنمي', 'admin:anime');
}
bot.callbackQuery('publish:channels', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  await ctx.reply('📡 وجهات نشر الحلقات\nالقنوات والمجموعات المسجلة: ' + (settings.publishChannels || []).length + '\n\nالقناة: يجب أن يكون البوت مشرفًا بصلاحية النشر. المجموعة: يجب أن يكون البوت عضوًا ويُسمح له بإرسال الرسائل والوسائط.', { reply_markup: publishChannelsKeyboard(settings) });
});
bot.callbackQuery('publish:channel:add', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'publish-add-channel' });
  await ctx.reply('➕ أرسل @username أو رابط قناة/مجموعة عامة، أو Chat ID للوجهة الخاصة.\nأضف البوت إلى المجموعة واسمح له بإرسال الرسائل، أو اجعله مشرفًا في القناة بصلاحية النشر.');
});
bot.callbackQuery('publish:channel:list', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const channels = readTelegramSettings().publishChannels || [];
  if (!channels.length) return ctx.reply('📡 لا توجد وجهات نشر مسجلة حتى الآن.', { reply_markup: publishChannelsKeyboard() });
  await ctx.reply('📡 وجهات النشر:\n\n' + channels.map((c, i) => (i + 1) + '. ' + (c.title || c.username || c.id) + '\n' + (c.type === 'channel' ? '📢 قناة' : '👥 مجموعة') + '\n' + (c.username ? '@' + c.username : 'خاصة') + '\n🆔 ' + c.id).join('\n\n'), { reply_markup: publishChannelsKeyboard() });
});

bot.callbackQuery('admin:links', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  await ctx.reply('🔗 إدارة روابط الاشتراك\nالحالة: ' + (settings.verificationEnabled ? '🟢 التحقق مفعّل' : '🔴 التحقق متوقف') + '\nعدد الروابط: ' + settings.requiredLinks.length, { reply_markup: linksAdminKeyboard(settings) });
});
bot.callbackQuery('links:toggle', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  if (!settings.verificationEnabled && !settings.requiredLinks.length) return ctx.reply('⚠️ أضف رابط اشتراك واحدًا على الأقل قبل تشغيل التحقق.', { reply_markup: linksAdminKeyboard(settings) });
  if (!settings.verificationEnabled && settings.requiredLinks.some(link => !link.chatId)) return ctx.reply('⚠️ يوجد رابط بدون معرّف قناة/مجموعة. عدّله أو احذفه قبل تشغيل التحقق.', { reply_markup: linksAdminKeyboard(settings) });
  settings.verificationEnabled = !settings.verificationEnabled;
  writeTelegramSettings(settings);
  await ctx.reply(settings.verificationEnabled ? '🟢 تم تشغيل التحقق من الاشتراك.' : '🔴 تم إيقاف التحقق. الروابط محفوظة ولن تُحذف.', { reply_markup: linksAdminKeyboard(settings) });
});
bot.callbackQuery('links:add', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'link-add' });
  await ctx.reply('➕ أرسل الرابط بهذا الشكل:\nاسم الرابط | رابط تليجرام | @username أو Chat ID\nمثال: قناة الأنمي | https://t.me/mychannel | @mychannel\nللرابط الخاص أرسل معرّف المجموعة الذي يبدأ بـ -100. يجب أن يكون البوت مشرفًا ليقدر يتحقق من الاشتراك.');
});
bot.callbackQuery('links:list', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  if (!settings.requiredLinks.length) return ctx.reply('📋 لا توجد روابط مضافة حاليًا.', { reply_markup: linksAdminKeyboard(settings) });
  const kb = new InlineKeyboard();
  settings.requiredLinks.forEach(link => kb.url('🔗 ' + link.title.slice(0, 48), link.url).row());
  kb.text('↩️ إدارة الروابط', 'admin:links');
  await ctx.reply('📋 روابط الاشتراك المضافة:\n\n' + settings.requiredLinks.map((link, index) => (index + 1) + '. ' + link.title + '\n' + link.url + '\nمعرّف التحقق: ' + link.chatId).join('\n\n'), { reply_markup: kb });
});
bot.callbackQuery('links:delete', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  if (!settings.requiredLinks.length) return ctx.reply('لا توجد روابط لحذفها.', { reply_markup: linksAdminKeyboard(settings) });
  const kb = new InlineKeyboard();
  settings.requiredLinks.forEach((link, index) => kb.text('🗑️ ' + link.title.slice(0, 48), 'links:delete:' + index).row());
  kb.text('↩️ إدارة الروابط', 'admin:links');
  await ctx.reply('اختر الرابط الذي تريد حذفه:', { reply_markup: kb });
});
bot.callbackQuery(/^links:delete:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const settings = readTelegramSettings();
  const index = Number(ctx.match[1]);
  if (!settings.requiredLinks[index]) return ctx.reply('❌ الرابط غير موجود.');
  const [removed] = settings.requiredLinks.splice(index, 1);
  writeTelegramSettings(settings);
  await ctx.reply('🗑️ تم حذف الرابط: ' + removed.title, { reply_markup: linksAdminKeyboard(settings) });
});
bot.callbackQuery('sub:verify', async ctx => {
  const result = await checkRequiredSubscriptions(ctx.from.id);
  await ctx.answerCallbackQuery({ text: result.ok ? '✅ تم التحقق من اشتراكك.' : '❌ لم يكتمل الاشتراك بعد.' });
  if (result.ok) return showHome(ctx);
  return showSubscriptionGate(ctx, result);
});
bot.callbackQuery('admin:anime-password', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'anime-password' });
  await ctx.reply('🖥️ اكتب كلمة سر .انمي ن بنفسك. من 4 إلى 32 حرفًا أو رقمًا إنجليزيًا. هذه الكلمة تسمح بإضافة بيانات الأنمي من واتساب. أرسل /cancel للإلغاء.');
});
bot.callbackQuery('wa:clear-logs', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  clearLogs();
  await ctx.answerCallbackQuery({ text: 'تم مسح السجلات.' });
  await ctx.reply('🧹 تم مسح سجلات التشغيل لجميع أرقام واتساب.', { reply_markup: adminKeyboard() });
});
bot.callbackQuery('admin:install-codes', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'install-code' });
  await ctx.reply('🔑 اكتب بنفسك كلمة سر .تنصيب الجديدة.\n\n• من 4 إلى 16 حرفًا أو رقمًا إنجليزيًا.\n• تغييرها يلغي كلمة السر السابقة فورًا.\n• تُستخدم مرة واحدة فقط.\n\nأرسل الكلمة الجديدة الآن أو /cancel للإلغاء.');
});
bot.callbackQuery('admin:info-codes', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'info-code' });
  await ctx.reply('🔐 اكتب بنفسك كود .معلومات الجديد.\n\n• من 4 إلى 16 حرفًا أو رقمًا إنجليزيًا.\n• تغيير الكود يلغي الكود السابق فورًا.\n• صالح لشخص واحد واستخدام .معلومات مرة واحدة.\n\nأرسل الكود الجديد الآن أو /cancel للإلغاء.');
});
bot.callbackQuery('admin:rename-bot', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  pendingInput.set(ctx.from.id, { step: 'bot-name' });
  await ctx.reply('✏️ أرسل الاسم الجديد الذي تريد أن يظهر في قوائم WABAM. أرسل /cancel للإلغاء.');
});
bot.callbackQuery('admin:whatsapp', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  await ctx.reply('📱 إدارة خدمة الواتساب — الربط والتحكم من هنا فقط:', { reply_markup: whatsappKeyboard() });
});
bot.callbackQuery('admin:weekly', async ctx => { await ctx.answerCallbackQuery(); await showWeeklyStats(ctx); });
bot.callbackQuery('anime:add', async ctx => { await ctx.answerCallbackQuery(); await requestInput(ctx, 'anime-name', '➕ اكتب اسم الأنمي الجديد.'); });
bot.callbackQuery('anime:section', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const picker = animePicker('anime:section:pick:');
  if (!picker.anime.length) return ctx.reply('لا توجد أنميات بعد. أضف أنمي أولًا.', { reply_markup: picker.keyboard });
  await ctx.reply('📁 اختر الأنمي الذي تريد إضافة القسم بداخله:', { reply_markup: picker.keyboard });
});
bot.callbackQuery(/^anime:section:pick:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const item = entries(readLibrary())[Number(ctx.match[1])];
  if (!item) return ctx.reply('❌ الأنمي غير موجود.');
  pendingInput.set(ctx.from.id, { step: 'section-name', animeName: item[0] });
  await ctx.reply('📁 اكتب اسم القسم الجديد داخل: ' + item[0]);
});
bot.callbackQuery('anime:section:image', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const picker = animePicker('anime:section:image:anime:');
  if (!picker.anime.length) return ctx.reply('لا توجد أنميات بعد. أضف أنمي أولًا.', { reply_markup: picker.keyboard });
  await ctx.reply('🖼️ اختر الأنمي لضبط صورته أو صور أحد أقسامه:', { reply_markup: picker.keyboard });
});
bot.callbackQuery(/^anime:section:image:anime:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
  const kb = new InlineKeyboard()
    .text('🖥️ إضافة أو تغيير صورة الأنمي نفسه', 'anime:section:image:cover:' + ctx.match[1]).row();
  const sections = entries(anime[1].sections);
  sections.forEach(([name], i) => kb.text('📁 صورة قسم: ' + name, 'anime:section:image:pick:' + ctx.match[1] + ':' + i).row());
  kb.text('↩️ إدارة الأنمي', 'admin:anime');
  await ctx.reply('🖼️ اختر مكان الصورة. اختيار القسم اختياري؛ يمكنك وضع صورة للأنمي نفسه دون اختيار أي قسم.', { reply_markup: kb });
});
bot.callbackQuery(/^anime:section:image:cover:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
  pendingInput.set(ctx.from.id, { step: 'anime-image-only', animeName: anime[0] });
  await ctx.reply('🖥️ أرسل صورة الأنمي نفسه: ' + anime[0] + '\nلن تحتاج إلى اختيار قسم، ولن تتأثر الأقسام أو الحلقات.');
});
bot.callbackQuery(/^anime:section:image:pick:(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  const section = anime && entries(anime[1].sections)[Number(ctx.match[2])];
  if (!section) return ctx.reply('❌ القسم غير موجود.');
  pendingInput.set(ctx.from.id, { step: 'section-image-only', animeName: anime[0], sectionName: section[0] });
  await ctx.reply('🖼️ أرسل صورة القسم: ' + section[0] + '\nلن يتم تغيير أو حذف أي حلقة موجودة.');
});
bot.callbackQuery('anime:episode', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const picker = animePicker('anime:episode:anime:');
  if (!picker.anime.length) return ctx.reply('لا توجد أنميات بعد. أضف أنمي وقسمًا أولًا.', { reply_markup: picker.keyboard });
  await ctx.reply('🎬 اختر الأنمي:', { reply_markup: picker.keyboard });
});
bot.callbackQuery(/^anime:episode:anime:(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  if (!anime) return ctx.reply('❌ الأنمي غير موجود.');
  const sections = entries(anime[1].sections);
  if (!sections.length) return ctx.reply('📁 هذا الأنمي ليس لديه أقسام بعد.');
  const kb = new InlineKeyboard();
  sections.forEach(([name], i) => kb.text('📁 ' + name, 'anime:episode:section:' + ctx.match[1] + ':' + i).row());
  kb.text('↩️ إدارة الأنمي', 'admin:anime');
  await ctx.reply('📁 اختر القسم:', { reply_markup: kb });
});
bot.callbackQuery(/^anime:episode:section:(\d+):(\d+)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const anime = entries(readLibrary())[Number(ctx.match[1])];
  const section = anime && entries(anime[1].sections)[Number(ctx.match[2])];
  if (!section) return ctx.reply('❌ القسم غير موجود.');
  pendingInput.set(ctx.from.id, { step: 'episode-upload', animeName: anime[0], sectionName: section[0] });
  await ctx.reply('🎬 ابعت كل الحلقات التي تريد إضافتها إلى ' + anime[0] + ' — ' + section[0] + '، واحدة وراء الأخرى أو كألبوم.\nسأستخرج رقم كل حلقة من اسم الملف تلقائيًا. ويمكنك إرسال رابط حلقة بهذه الصيغة: الحلقة 4 | https://example.com/episode\nبعد الانتهاء أرسل /done.');
});
bot.callbackQuery('anime:skip-photo', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const state = pendingInput.get(ctx.from.id);
  if (state?.step !== 'anime-photo') return ctx.reply('لا توجد صورة مطلوبة حاليًا.');
  const library = readLibrary();
  library[state.name] ||= { sections: {} };
  library[state.name].sections ||= {};
  writeLibrary(library);
  pendingInput.delete(ctx.from.id);
  await ctx.reply('✅ تمت إضافة الأنمي بدون صورة: ' + state.name, { reply_markup: animeAdminKeyboard() });
});
bot.callbackQuery('anime:skip-section-photo', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const state = pendingInput.get(ctx.from.id);
  if (state?.step !== 'section-photo') return ctx.reply('لا توجد صورة مطلوبة حاليًا.');
  const library = readLibrary();
  const anime = library[state.animeName];
  if (!anime) return ctx.reply('❌ الأنمي لم يعد موجودًا.');
  anime.sections ||= {};
  const section = normalizeSection(anime.sections[state.sectionName]);
  section.image = null;
  anime.sections[state.sectionName] = section;
  writeLibrary(library);
  pendingInput.delete(ctx.from.id);
  await ctx.reply('✅ تمت إضافة القسم بدون صورة: ' + state.sectionName, { reply_markup: animeAdminKeyboard() });
});

bot.callbackQuery('anime:delete', async ctx => { await ctx.answerCallbackQuery(); await requestInput(ctx, 'delete', '🗑️ أرسل اسم الأنمي المراد حذفه.'); });

bot.callbackQuery('wa:list', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const items = listWhatsAppInstances(config);
  const primary = getPrimaryNumber(config);
  const lines = items.map(x => (x.primary ? '⭐ الأساسي' : '📱 توجيهي') + ' — +' + x.number + ' — ' + (x.running ? '🟢 يعمل' : '⚪ متوقف'));
  await ctx.reply('📱 الأرقام المرتبطة\n\n' + (lines.join('\n') || 'لا توجد أرقام مرتبطة بعد.') + (primary ? '\n\n⭐ الرقم الأساسي الحالي: +' + primary : '') + '\n\nاختر إجراءً لكل رقم من الأزرار التالية:', { reply_markup: whatsappInstanceControlsKeyboard(items) });
});
bot.callbackQuery('wa:engine', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const items = listWhatsAppInstances(config);
  if (!items.length) return ctx.reply('لا توجد أرقام واتساب مرتبطة لاختيار المحرك.', { reply_markup: whatsappKeyboard() });
  const kb = new InlineKeyboard();
  for (const item of items) {
    const current = getWhatsAppInstanceDetails(item.number, config).engine;
    const label = current === 'rabbitxmd' ? 'RabbitXmd' : 'Baileys';
    kb.text((item.primary ? '⭐ ' : '📱 ') + '+' + item.number + ' — ' + label, 'wa:engine:number:' + item.number).row();
  }
  kb.text('↩️ إدارة واتساب', 'admin:whatsapp');
  await ctx.reply('🧩 اختر رقم واتساب لتغيير محرك التشغيل الخاص به:', { reply_markup: kb });
});
bot.callbackQuery(/^wa:engine:number:(\\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  try {
    const item = getWhatsAppInstanceDetails(ctx.match[1], config);
    const current = item.engine === 'rabbitxmd' ? 'RabbitXmd' : 'Baileys';
    const kb = new InlineKeyboard()
      .text(item.engine === 'baileys' ? '🟢 Baileys الحالي' : 'Baileys', 'wa:engine:set:' + item.number + ':baileys')
      .row()
      .text(item.engine === 'rabbitxmd' ? '🟢 RabbitXmd الحالي' : 'RabbitXmd', 'wa:engine:set:' + item.number + ':rabbitxmd')
      .row()
      .text('↩️ اختيار رقم آخر', 'wa:engine');
    await ctx.reply('📱 الرقم: +' + item.number + '\\n🧩 المحرك الحالي: ' + current +
      '\\n\\nكل محرك يحتفظ بجلسة مستقلة. أول انتقال إلى RabbitXmd قد يحتاج ربطًا جديدًا، ولن تُحذف جلسة Baileys.', { reply_markup: kb });
  } catch (error) {
    await ctx.reply('❌ ' + (error?.message || error), { reply_markup: whatsappKeyboard() });
  }
});
bot.callbackQuery(/^wa:engine:set:(\\d{7,15}):(baileys|rabbitxmd)$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const number = ctx.match[1], selected = ctx.match[2];
  try {
    const before = getWhatsAppInstanceDetails(number, config);
    if (before.engine === selected) {
      return ctx.reply('ℹ️ المحرك المحدد بالفعل هو ' + (selected === 'rabbitxmd' ? 'RabbitXmd' : 'Baileys') + '.', { reply_markup: whatsappKeyboard() });
    }
    const saved = setWhatsAppInstanceEngine(number, selected, config);
    let restartMessage = 'تم حفظ الاختيار؛ سيُطبّق عند تشغيل الرقم التالي.';
    if (before.running && before.enabled) {
      try {
        await restartWhatsAppNumber(number, config);
        restartMessage = 'تم حفظ الاختيار وطلب إعادة تشغيل الرقم بالمحرك الجديد.';
      } catch (restartError) {
        restartMessage = 'تم حفظ الاختيار، لكن تعذرت إعادة التشغيل الآن. المحرك الجديد سيُستخدم عند التشغيل التالي: ' + String(restartError?.message || restartError).slice(0, 300);
      }
    }
    await ctx.reply('✅ تم اختيار ' + (saved.engine === 'rabbitxmd' ? 'RabbitXmd' : 'Baileys') +
      ' للرقم +' + number + '.\\n' + restartMessage +
      (selected === 'rabbitxmd' ? '\\n🔐 جلسة RabbitXmd مستقلة وقد تحتاج إلى ربط أول مرة. جلسة Baileys محفوظة كما هي.' : '\\n🔐 ستُستخدم جلسة Baileys الحالية؛ جلسة RabbitXmd ستظل محفوظة كما هي.'), { reply_markup: whatsappKeyboard() });
  } catch (error) {
    await ctx.reply('❌ تعذر تغيير محرك واتساب: ' + (error?.message || error), { reply_markup: whatsappKeyboard() });
  }
});

bot.callbackQuery('wa:unlink', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const items = listWhatsAppInstances(config);
  if (!items.length) return ctx.reply('لا توجد أرقام مرتبطة لإلغاء ربطها.', { reply_markup: whatsappKeyboard() });
  const kb = new InlineKeyboard();
  for (const item of items) {
    const label = (item.primary ? '⭐ الأساسي — ' : '📱 ') + '+' + item.number;
    kb.text(label, 'wa:unlink:select:' + item.number).row();
  }
  kb.text('↩️ إدارة واتساب', 'admin:whatsapp');
  await ctx.reply('🔓 اختر الرقم الذي تريد إلغاء ربطه:', { reply_markup: kb });
});
bot.callbackQuery(/^wa:unlink:select:(\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const number = ctx.match[1];
  const item = listWhatsAppInstances(config).find(x => x.number === number);
  if (!item) return ctx.reply('❌ هذا الرقم لم يعد مرتبطًا.', { reply_markup: whatsappKeyboard() });
  if (item.primary && listWhatsAppInstances(config).length > 1) {
    return ctx.reply('⚠️ هذا هو الرقم الأساسي. غيّر الرقم الأساسي أولًا قبل إلغاء ربطه.', { reply_markup: whatsappKeyboard() });
  }
  await ctx.reply('⚠️ تأكيد إلغاء ربط الرقم +' + number + '؟\nسيتم إيقاف جلسته وحذف بيانات ربطه من الاستضافة.', {
    reply_markup: new InlineKeyboard().text('✅ نعم، إلغاء الربط', 'wa:unlink:confirm:' + number).text('❌ تراجع', 'admin:whatsapp')
  });
});
bot.callbackQuery(/^wa:unlink:confirm:(\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  try {
    await unlinkWhatsApp(ctx.match[1], config);
    await ctx.reply('✅ تم إلغاء ربط الرقم بنجاح: +' + ctx.match[1], { reply_markup: whatsappKeyboard() });
  } catch (error) {
    await ctx.reply('❌ تعذر إلغاء الربط: ' + error.message, { reply_markup: whatsappKeyboard() });
  }
});

bot.callbackQuery('wa:primary:choose', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const items = listWhatsAppInstances(config);
  if (!items.length) return ctx.reply('اربط رقم واتساب أولًا.', { reply_markup: whatsappKeyboard() });
  await ctx.reply('⭐ اختر الرقم الذي تريد تعيينه أساسيًا. سيتم تحويل باقي الأرقام إلى أرقام توجيهية:', { reply_markup: whatsappNumbersKeyboard(items) });
});
bot.callbackQuery(/^wa:primary:set:(\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  try {
    await setPrimaryWhatsApp(ctx.match[1], config);
    await ctx.reply('✅ تم تغيير الرقم الأساسي إلى: +' + ctx.match[1] + '\nباقي الأرقام أصبحت توجيهية، وتم طلب إعادة تشغيل الجلسات بالأدوار الجديدة.', { reply_markup: whatsappKeyboard() });
  } catch (error) { await ctx.reply('❌ ' + error.message, { reply_markup: whatsappKeyboard() }); }
});
bot.callbackQuery('wa:pair', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  if (ctx.chat?.type !== 'private') return ctx.answerCallbackQuery({ text: 'ابدأ ربط واتساب من المحادثة الخاصة مع البوت.', show_alert: true });
  await ctx.answerCallbackQuery();
  waitingForNumber.add(ctx.from.id);
  await ctx.reply('📲 أرسل رقم واتساب بصيغة دولية مع مفتاح الدولة، مثل +48 729 755 267. أرسل /cancel للإلغاء.');
});
bot.callbackQuery('wa:start', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const items = listWhatsAppInstances(config);
  if (!items.length) return ctx.reply('لا توجد أرقام مرتبطة لتشغيلها.', { reply_markup: whatsappKeyboard() });
  const results = [];
  for (const item of items) {
    try { await startWhatsAppNumber(item.number, config); results.push('✅ +' + item.number); }
    catch (error) { results.push('❌ +' + item.number + ': ' + String(error.message || error).slice(0, 100)); }
  }
  await ctx.reply('▶️ نتائج تشغيل الأرقام:\n' + results.join('\n'), { reply_markup: whatsappKeyboard() });
});

bot.callbackQuery(/^wa:instance:(start|stop|restart):(\\d{7,15})$/, async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const action = ctx.match[1], number = ctx.match[2];
  try {
    if (action === 'start') await startWhatsAppNumber(number, config);
    else if (action === 'stop') await stopWhatsAppNumber(number, config);
    else await restartWhatsAppNumber(number, config);
    const label = action === 'start' ? 'تشغيل' : action === 'stop' ? 'إيقاف' : 'إعادة تشغيل';
    await ctx.reply('✅ تم تنفيذ ' + label + ' للرقم +' + number + '.', { reply_markup: whatsappInstanceControlsKeyboard(listWhatsAppInstances(config)) });
  } catch (error) {
    await ctx.reply('❌ ' + String(error.message || error), { reply_markup: whatsappKeyboard() });
  }
});

bot.callbackQuery('wa:status', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const s = getStatus();
  const rows = s.instances.map(x => (x.primary ? '⭐ أساسي' : '📱 توجيهي') + ' — +' + x.number + ' — ' + (x.running ? '🟢 يعمل' : '⚪ متوقف'));
  await ctx.reply('📊 حالة أرقام واتساب\n\n' + (rows.join('\n') || 'لا توجد أرقام مرتبطة بعد.'), { reply_markup: whatsappKeyboard() });
});
bot.callbackQuery('wa:logs', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  const lines = getLogs();
  await ctx.reply('📜 آخر سجلات جميع الأرقام:\n\n' + (lines.length ? lines.join('\n') : 'لا توجد سجلات.'), { reply_markup: whatsappKeyboard() });
});
bot.callbackQuery('host:deploy', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  if (fadeHostDeployInProgress) {
    try { await ctx.answerCallbackQuery({ text: 'التحديث قيد التنفيذ بالفعل.' }); } catch {}
    return ctx.reply('⏳ يوجد تحديث للاستضافة قيد التنفيذ بالفعل.');
  }

  const cooldownMs = getFadeHostCooldownMs();
  if (cooldownMs > 0) {
    try { await ctx.answerCallbackQuery({ text: 'انتظر قبل طلب تحديث جديد.' }); } catch {}
    return ctx.reply('🕒 FadeHost طلب فترة انتظار بسبب حدّ الطلبات. يمكنك المحاولة بعد ' + formatWaitTime(cooldownMs) + '.');
  }

  if (Date.now() - fadeHostDeployPromptAt < 5000) {
    try { await ctx.answerCallbackQuery({ text: 'انتظر لحظة.' }); } catch {}
    return;
  }
  fadeHostDeployPromptAt = Date.now();
  try { await ctx.answerCallbackQuery(); } catch {}
  await ctx.reply(
    '🚀 تحديث الاستضافة من GitHub؟\nسيتم سحب أحدث نسخة من المستودع، تثبيت التبعيات، ثم إعادة تشغيل التطبيق بالكامل. لن يُرسل أكثر من طلب تحديث في نفس الوقت.',
    { reply_markup: new InlineKeyboard().text('✅ تأكيد التحديث', 'host:deploy:confirm').text('❌ إلغاء', 'admin:home') }
  );
});

bot.callbackQuery('host:deploy:confirm', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);

  // Acquire the lock before the first await so simultaneous taps cannot start parallel deploys.
  if (fadeHostDeployInProgress) {
    try { await ctx.answerCallbackQuery({ text: 'التحديث قيد التنفيذ بالفعل.' }); } catch {}
    return ctx.reply('⏳ يوجد تحديث للاستضافة قيد التنفيذ بالفعل.');
  }

  const cooldownMs = getFadeHostCooldownMs();
  if (cooldownMs > 0) {
    try { await ctx.answerCallbackQuery({ text: 'FadeHost طلب الانتظار.' }); } catch {}
    return ctx.reply('🕒 تم إيقاف طلب التحديث مؤقتًا لتجنب حدّ الطلبات. جرّب بعد ' + formatWaitTime(cooldownMs) + '.');
  }

  fadeHostDeployInProgress = true;
  try {
    try { await ctx.answerCallbackQuery(); } catch {}
    await ctx.reply('⏳ جاري إرسال طلب التحديث إلى FadeHost. لو ظهر حدّ طلبات، سينتظر البوت بين المحاولات ويمنع أي طلب متزامن.');
    await requestFadeHostDeploy(async ({ attempt, total, waitMs }) => {
      await ctx.reply('⚠️ FadeHost طلب تهدئة الطلبات. المحاولة ' + attempt + ' من ' + total + ' بعد ' + formatWaitTime(waitMs) + '. لن يتم إرسال طلب آخر أثناء الانتظار.');
    });
    await ctx.reply('✅ أكد FadeHost قبول أمر النشر. انتظر حتى يعود البوت للعمل.');
  } catch (error) {
    console.error('FadeHost deploy request failed:', error?.message || error);
    await ctx.reply('❌ تعذر بدء النشر: ' + String(error?.message || error).slice(0, 700));
  } finally {
    fadeHostDeployInProgress = false;
  }
});

bot.callbackQuery('wa:restart', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  try { const count = await restartWhatsApp(config); await ctx.reply('🔄 تم طلب إعادة تشغيل ' + count + ' رقم واتساب.'); }
  catch (err) { await ctx.reply('❌ ' + err.message); }
});
bot.callbackQuery('wa:stop', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  await ctx.reply(await stopWhatsApp() ? '⏹ تم إيقاف جميع أرقام واتساب.' : 'ℹ️ لا توجد أرقام تعمل حاليًا.', { reply_markup: whatsappKeyboard() });
});

bot.callbackQuery('wa:reset', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  await ctx.reply(
    '⚠️ تأكيد مسح جميع جلسات واتساب؟\nسيتم إيقاف كل الأرقام وحذف بيانات تسجيل الدخول المحفوظة وسجل الأرقام المرتبطة. لن تُحذف مكتبة الأنمي أو قاعدة بياناتها. ستحتاج إلى ربط الأرقام من جديد.',
    { reply_markup: new InlineKeyboard().text('🧹 نعم، امسح كل الجلسات', 'wa:reset:confirm').text('❌ إلغاء', 'admin:whatsapp') }
  );
});
bot.callbackQuery('wa:reset:confirm', async ctx => {
  if (!ownerOnly(ctx)) return ownerDeny(ctx);
  await ctx.answerCallbackQuery();
  try {
    const count = await resetAllWhatsAppSessions(config);
    await ctx.reply('✅ اكتملت إعادة ضبط جلسات واتساب. تم مسح بيانات الجلسات وسجل الأرقام (' + count + ' رقم). اربط الأرقام من جديد من زر «ربط رقم واتساب».', { reply_markup: whatsappKeyboard() });
  } catch (error) {
    await ctx.reply('❌ تعذر إكمال مسح الجلسات: ' + (error?.message || error), { reply_markup: whatsappKeyboard() });
  }
});

bot.on('message:new_chat_members', async ctx => {
  try {
    await handleTelegramGroupNewMembers(ctx, config);
  } catch (error) {
    console.error('Telegram group welcome failed:', error?.stack || error?.message || error);
  }
});

bot.on('message:text', async (ctx, next) => {
  if (!['group', 'supergroup'].includes(ctx.chat?.type)) return next();
  try {
    await handleTelegramGroupMessage(ctx, config, showLibrary);
  } catch (error) {
    console.error('Telegram group command failed:', error?.stack || error?.message || error);
    await ctx.reply('❌ حدث خطأ أثناء تنفيذ أمر المجموعة. لم يتم تأكيد أي تغيير غير مكتمل.');
  }
});

bot.on('message', async ctx => {
  const publicInstall = publicInstallWaitingForNumber.get(ctx.from?.id);
  if (publicInstall) {
    if (Date.now() > publicInstall.expiresAt) {
      publicInstallWaitingForNumber.delete(ctx.from.id);
      return ctx.reply('⌛ انتهت مهلة طلب التنصيب. اكتب .تنصيب للبدء من جديد.');
    }
    if (ctx.chat?.type !== 'private') return ctx.reply('📩 أرسل رقم واتساب في المحادثة الخاصة مع البوت.');
    const value = ctx.message.text?.trim() || '';
    let normalizedNumber;
    try { normalizedNumber = normalizeInternationalNumber(value); }
    catch (error) { return ctx.reply('❌ ' + error.message + '\nأرسل الرقم مع مفتاح الدولة، مثل +48 729 755 267.'); }
    publicInstallWaitingForNumber.delete(ctx.from.id);
    publicInstallPairingChats.set(String(ctx.chat.id), Date.now() + 10 * 60_000);
    try {
      await startWhatsApp(normalizedNumber, ctx.chat.id, config);
      await ctx.reply('⏳ بانتظار ربط واتساب للرقم +' + normalizedNumber + '. سيظهر كود الربط هنا فور صدوره.');
    } catch (error) {
      publicInstallPairingChats.delete(String(ctx.chat.id));
      await ctx.reply('❌ تعذر بدء التنصيب: ' + (error?.message || error));
    }
    return;
  }
  if (!ownerOnly(ctx)) {
    if (pendingInput.has(ctx.from.id) || waitingForNumber.has(ctx.from.id)) return ownerDeny(ctx);
    return;
  }
  if (waitingForNumber.has(ctx.from.id) && ctx.chat?.type !== 'private') {
    waitingForNumber.delete(ctx.from.id);
    return ctx.reply('⛔ أرسل رقم الربط في المحادثة الخاصة مع البوت فقط.');
  }
  if (pendingInput.has(ctx.from.id) && ctx.chat?.type === 'private') {
    const state = pendingInput.get(ctx.from.id);
    if (['anime-photo', 'anime-image-only', 'section-photo', 'section-image-only', 'episode-media'].includes(state.step) || (state.step === 'episode-upload' && extractTelegramMedia(ctx.message))) return handleAdminMedia(ctx);
    if (ctx.message.text) return handleAdminInput(ctx, ctx.message.text.trim());
    return ctx.reply('⚠️ أرسل البيانات النصية أو الوسائط المطلوبة حسب الخطوة الحالية.');
  }
  if (!waitingForNumber.has(ctx.from.id)) return;
  const value = ctx.message.text?.trim() || '';
  let normalizedNumber;
  try { normalizedNumber = normalizeInternationalNumber(value); }
  catch (error) { return ctx.reply('❌ ' + error.message + '\nأرسل الرقم مع مفتاح الدولة، مثل +48 729 755 267.'); }
  waitingForNumber.delete(ctx.from.id);
  try {
    await startWhatsApp(normalizedNumber, ctx.chat.id, config);
    await ctx.reply('⏳ بدأ تشغيل بوت واتساب. سأرسل رمز الربط هنا فور ظهوره.');
  } catch (err) { await ctx.reply('❌ ' + err.message); }
});


bot.on('my_chat_member', async ctx => {
  const chat = ctx.chat;
  if (!['channel', 'group', 'supergroup'].includes(chat?.type)) return;
  const status = ctx.myChatMember?.new_chat_member?.status;
  const settings = readTelegramSettings();
  settings.publishChannels ||= [];
  settings.requiredLinks ||= [];
  const eligible = chat.type === 'channel'
    ? ['administrator', 'creator'].includes(status)
    : ['member', 'administrator', 'creator'].includes(status);
  if (eligible) {
    settings.publishChannels = settings.publishChannels.filter(item => String(item.id) !== String(chat.id));
    settings.publishChannels.push({ id: chat.id, type: chat.type, title: chat.title || chat.username || String(chat.id), username: chat.username || '' });
    let joinUrl = chat.username ? 'https://t.me/' + chat.username : (chat.invite_link || '');
    if (!joinUrl) {
      try { const invite = await bot.api.createChatInviteLink(chat.id); joinUrl = invite.invite_link; }
      catch (error) {
        console.warn('Could not create invite link for automatic subscription:', chat.title || chat.id, error?.description || error?.message || error);
      }
    }
    if (joinUrl) {
      settings.requiredLinks = settings.requiredLinks.filter(item => String(item.chatId) !== String(chat.id));
      settings.requiredLinks.push({ title: chat.title || chat.username || String(chat.id), url: joinUrl, chatId: String(chat.id), autoGenerated: true });
    } else {
      console.warn('Publishing destination registered but no join URL is available for subscription:', chat.title || chat.id);
    }
    writeTelegramSettings(settings);
    console.log('Telegram destination registered:', chat.title || chat.id, chat.type);
  } else if (['left', 'kicked'].includes(status)) {
    const beforePublish = settings.publishChannels.length, beforeLinks = settings.requiredLinks.length;
    settings.publishChannels = settings.publishChannels.filter(item => String(item.id) !== String(chat.id));
    settings.requiredLinks = settings.requiredLinks.filter(item => !(item.autoGenerated && String(item.chatId) === String(chat.id)));
    if (settings.publishChannels.length !== beforePublish || settings.requiredLinks.length !== beforeLinks) writeTelegramSettings(settings);
  }
});

bot.catch(err => console.error('Telegram error:', err));
export { bot };
