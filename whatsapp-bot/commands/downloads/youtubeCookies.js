// YouTube cookies for yt-dlp.
//
// Some hosting IPs are asked by YouTube to "sign in to confirm you're not a bot".
// yt-dlp can then use an exported cookies.txt (Netscape format) from the bot
// owner's own browser session. Cookies are a secret: they are stored only on the
// host with 0600 permissions, never printed, and managed by developers only in a
// private chat.
//
// Sources, in priority order:
//   1. YT_DLP_COOKIES_FILE / YOUTUBE_COOKIES_FILE  → path to an existing cookies.txt
//   2. YOUTUBE_COOKIES                            → cookies.txt content (plain or base64)
//   3. File saved with the developer command .تعيين كوكيز يوتيوب
import fs from 'node:fs';
import path from 'node:path';
import { downloadMediaMessage } from 'baileys';
import { isDeveloper } from '../../utils/permissions.js';

const MAX_COOKIE_BYTES = 512 * 1024;
const YOUTUBE_DOMAIN = /(^|\.)(youtube\.com|google\.com|youtu\.be)$/i;

function dataRoot() {
  return path.resolve(process.env.WABAM_DATA_DIR || process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.');
}

export function storedCookiesPath() {
  return path.join(dataRoot(), 'secrets', 'youtube-cookies.txt');
}

function envCookiesContentPath() {
  return path.join(dataRoot(), 'secrets', 'youtube-cookies.env.txt');
}

function decodeCookieEnv(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/\t/.test(raw) || raw.startsWith('#')) return raw.replace(/\\n/g, '\n');
  try {
    const decoded = Buffer.from(raw, 'base64').toString('utf8');
    if (/\t/.test(decoded)) return decoded;
  } catch {}
  return raw.replace(/\\n/g, '\n');
}

// Returns a summary without exposing any cookie value.
export function parseCookiesTxt(content) {
  const text = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return { ok: false, error: 'EMPTY' };
  if (Buffer.byteLength(text, 'utf8') > MAX_COOKIE_BYTES) return { ok: false, error: 'TOO_LARGE' };
  let total = 0, youtube = 0, expiresAt = 0, expired = 0;
  const now = Math.floor(Date.now() / 1000);
  for (const rawLine of text.split('\n')) {
    let line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#HttpOnly_')) line = line.slice('#HttpOnly_'.length);
    else if (line.startsWith('#')) continue;
    const fields = line.split('\t');
    if (fields.length < 7) return { ok: false, error: 'FORMAT' };
    total++;
    const domain = fields[0].replace(/^\./, '');
    if (!YOUTUBE_DOMAIN.test(domain)) continue;
    youtube++;
    const expiry = Number(fields[4]);
    if (expiry > 0) {
      if (expiry < now) expired++;
      else expiresAt = expiresAt ? Math.min(expiresAt, expiry) : expiry;
    }
  }
  if (!total) return { ok: false, error: 'FORMAT' };
  if (!youtube) return { ok: false, error: 'NO_YOUTUBE' };
  return { ok: true, total, youtube, expired, expiresAt };
}

function writeSecretFile(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, content.endsWith('\n') ? content : content + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}

// Resolve the cookies file that yt-dlp should use, or '' when none is configured.
export function resolveYouTubeCookiesFile() {
  const configured = String(process.env.YT_DLP_COOKIES_FILE || process.env.YOUTUBE_COOKIES_FILE || '').trim();
  if (configured) return fs.existsSync(configured) ? path.resolve(configured) : '';
  const fromEnv = decodeCookieEnv(process.env.YOUTUBE_COOKIES);
  if (fromEnv && parseCookiesTxt(fromEnv).ok) {
    const file = envCookiesContentPath();
    try {
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '';
      if (current !== fromEnv.trim()) writeSecretFile(file, fromEnv);
      return file;
    } catch { return ''; }
  }
  const stored = storedCookiesPath();
  return fs.existsSync(stored) ? stored : '';
}

export function youtubeCookieArgs() {
  const file = resolveYouTubeCookiesFile();
  return file ? ['--cookies', file] : [];
}

export function youtubeCookieStatus() {
  const file = resolveYouTubeCookiesFile();
  if (!file) return { configured: false };
  const source = (process.env.YT_DLP_COOKIES_FILE || process.env.YOUTUBE_COOKIES_FILE) ? 'ملف من متغيرات الاستضافة'
    : process.env.YOUTUBE_COOKIES ? 'متغير YOUTUBE_COOKIES' : 'ملف محفوظ بأمر المطور';
  let summary = { ok: false };
  try { summary = parseCookiesTxt(fs.readFileSync(file, 'utf8')); } catch {}
  return { configured: true, source, ...summary };
}

export function saveYouTubeCookies(content) {
  const summary = parseCookiesTxt(content);
  if (!summary.ok) return summary;
  writeSecretFile(storedCookiesPath(), String(content).replace(/\r\n?/g, '\n'));
  return summary;
}

export function deleteStoredYouTubeCookies() {
  try { fs.unlinkSync(storedCookiesPath()); return true; } catch { return false; }
}

const COOKIE_ERRORS = {
  EMPTY: 'الملف فارغ.',
  TOO_LARGE: 'الملف أكبر من 512KB.',
  FORMAT: 'الصيغة غير صحيحة. صدّر الملف بصيغة Netscape (cookies.txt).',
  NO_YOUTUBE: 'الملف لا يحتوي كوكيز لموقع youtube.com.'
};

const COMMANDS = ['.كوكيز يوتيوب', '.تعيين كوكيز يوتيوب', '.حذف كوكيز يوتيوب'];
export const YOUTUBE_COOKIE_COMMANDS = COMMANDS;

function senderOf(m) {
  const jid = m.key.remoteJid;
  return jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.participant || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
}

function findDocument(m) {
  const direct = m.message?.documentMessage || m.message?.documentWithCaptionMessage?.message?.documentMessage;
  if (direct) return m;
  const context = m.message?.extendedTextMessage?.contextInfo;
  const quoted = context?.quotedMessage;
  const doc = quoted?.documentMessage || quoted?.documentWithCaptionMessage?.message?.documentMessage;
  if (!doc) return null;
  return { key: { remoteJid: m.key.remoteJid, id: context.stanzaId, participant: context.participant }, message: quoted };
}

function formatStatus(status) {
  if (!status.configured) return '🍪 كوكيز يوتيوب: غير مضبوطة.\nالتحميل من يوتيوب يعمل بدونها، لكن بعض الاستضافات يطلب منها يوتيوب تأكيد أنك لست روبوت.\n\nلإضافتها: أرسل ملف cookies.txt في الخاص مع الأمر .تعيين كوكيز يوتيوب (أو رد على الملف بالأمر).';
  const lines = ['🍪 كوكيز يوتيوب: مفعّلة', 'المصدر: ' + status.source];
  if (status.ok) {
    lines.push('عدد كوكيز يوتيوب: ' + status.youtube);
    if (status.expiresAt) lines.push('أقرب انتهاء: ' + new Date(status.expiresAt * 1000).toISOString().slice(0, 10));
    if (status.expired) lines.push('⚠️ يوجد ' + status.expired + ' منتهية؛ صدّر ملفًا جديدًا إذا فشل التحميل.');
  } else lines.push('⚠️ الملف موجود لكن صيغته غير صالحة.');
  return lines.join('\n');
}

export async function youtubeCookiesCommand(sock, m, rawText) {
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  const command = COMMANDS.find(c => text === c || text.startsWith(c + ' '));
  if (!command) return false;
  const jid = m.key.remoteJid;
  const reply = value => sock.sendMessage(jid, { text: value }, { quoted: m });
  if (!isDeveloper(senderOf(m))) { await reply('⛔ هذا الأمر للمطور فقط.'); return true; }
  if (command === '.كوكيز يوتيوب') { await reply(formatStatus(youtubeCookieStatus())); return true; }
  if (jid.endsWith('@g.us')) { await reply('🔒 أوامر الكوكيز تعمل في المحادثة الخاصة فقط حفاظًا على أمان حسابك.'); return true; }
  if (command === '.حذف كوكيز يوتيوب') {
    const removed = deleteStoredYouTubeCookies();
    await reply(removed ? '🗑️ تم حذف كوكيز يوتيوب المحفوظة.' : 'ℹ️ لا يوجد ملف كوكيز محفوظ بأمر المطور.' +
      (process.env.YOUTUBE_COOKIES || process.env.YT_DLP_COOKIES_FILE || process.env.YOUTUBE_COOKIES_FILE ? '\nالكوكيز مضبوطة من متغيرات الاستضافة؛ احذفها من هناك.' : ''));
    return true;
  }
  let content = text.slice(command.length).trim();
  const documentMessage = findDocument(m);
  if (documentMessage) {
    try { content = (await downloadMediaMessage(documentMessage, 'buffer', {}, {})).toString('utf8'); }
    catch { await reply('❌ تعذر تحميل الملف المرسل. أعد إرساله.'); return true; }
  }
  if (!content) { await reply('📎 أرسل ملف cookies.txt مع الأمر .تعيين كوكيز يوتيوب، أو رد على الملف بالأمر.'); return true; }
  const summary = saveYouTubeCookies(content);
  if (!summary.ok) { await reply('❌ لم يتم الحفظ: ' + (COOKIE_ERRORS[summary.error] || 'ملف غير صالح.')); return true; }
  await reply('✅ تم حفظ كوكيز يوتيوب (' + summary.youtube + ' كوكي) وسيستخدمها محرك التحميل تلقائيًا.\n⚠️ احذف رسالة الملف من المحادثة؛ الكوكيز تعادل تسجيل الدخول لحسابك.');
  return true;
}
