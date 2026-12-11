import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const API = 'https://commons.wikimedia.org/w/api.php';
const MAX_BYTES = { image: 8 * 1024 * 1024, audio: 12 * 1024 * 1024, video: 18 * 1024 * 1024 };
const cooldowns = new Map();
const COOLDOWN_MS = 10_000;
const restrictedQuery = /(?:\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

function safeFileKind(mime, requested) {
  const value = String(mime || '').toLowerCase();
  if (requested === 'image') return value.startsWith('image/') && !value.includes('svg');
  if (requested === 'audio') return value.startsWith('audio/');
  if (requested === 'video') return value.startsWith('video/');
  return false;
}
function sourcePage(title) {
  return 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(title || '').replace(/ /g, '_'));
}
async function searchCommons(query, kind) {
  const searches = [query + ' filetype:' + ({ image: 'bitmap', audio: 'audio', video: 'video' })[kind], query];
  for (const searchText of searches) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', generator: 'search',
      gsrnamespace: '6', gsrlimit: '18', gsrsearch: searchText,
      prop: 'imageinfo', iiprop: 'url|mime|size', iiurlwidth: '1280'
    });
    const response = await fetch(API + '?' + params, {
      headers: { 'User-Agent': 'WABAM/2.0 (WhatsApp media search; contact: project repository)' },
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error('COMMONS_HTTP_' + response.status);
    const data = await response.json();
    const results = (data?.query?.pages || []).map(page => {
      const info = page.imageinfo?.[0] || {};
      return {
        title: String(page.title || '').replace(/^File:/, ''),
        url: info.url, mime: info.mime, size: Number(info.size || 0),
        pageUrl: sourcePage(page.title)
      };
    }).filter(item => item.url && safeFileKind(item.mime, kind) && item.size > 0 && item.size <= MAX_BYTES[kind]);
    if (results.length) return results;
  }
  return [];
}async function downloadMedia(item, kind) {
  const url = new URL(item.url);
  if (url.hostname !== 'upload.wikimedia.org') throw new Error('UNTRUSTED_MEDIA_HOST');
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error('MEDIA_DOWNLOAD_' + response.status);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_BYTES[kind]) throw new Error('MEDIA_TOO_LARGE');
  const mime = String(response.headers.get('content-type') || item.mime || '').split(';')[0];
  if (!safeFileKind(mime, kind) && !safeFileKind(item.mime, kind)) throw new Error('MEDIA_MIME_MISMATCH');
  return buffer;
}
async function toWhatsAppMp4(buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-media-'));
  const input = path.join(directory, 'source-media');
  const output = path.join(directory, 'converted.mp4');
  try {
    await fs.writeFile(input, buffer);
    await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
      '-y', '-i', input, '-map', '0:v:0', '-map', '0:a?',
      '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart',
      output
    ], { timeout: 90_000, maxBuffer: 2 * 1024 * 1024 });
    const converted = await fs.readFile(output);
    if (!converted.length || converted.length > MAX_BYTES.video) throw new Error('CONVERTED_VIDEO_TOO_LARGE');
    return converted;
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

function kindLabel(kind) {
  return ({ image: 'صورة', audio: 'صوت', video: 'فيديو' })[kind] || 'وسائط';
}
export async function mediaSearchCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const trimmed = String(text || '').trim();
  const [command, ...rest] = trimmed.split(/\s+/);
  const aliases = { '.صوت': 'audio', '.ص': 'audio', '.فيديو': 'video', '.فديو': 'video', '.ف': 'video' };
  let kind = aliases[command];
  let query = rest.join(' ').trim();
  if (command === '.وسائط' || command === '.و') {
    const type = (rest.shift() || '').toLowerCase();
    kind = ({ 'صوت': 'audio', 'صوتي': 'audio', audio: 'audio',
      'فيديو': 'video', 'فديو': 'video', video: 'video',
      'صورة': 'image', 'صور': 'image', 'صوره': 'image', image: 'image' })[type];
    query = rest.join(' ').trim();
    if (!kind) {
      await sock.sendMessage(jid, { text: '📎 حدد نوع الوسائط أولًا:\n.وسائط صوت اسم المقطع\n.وسائط فيديو وصف الفيديو\n.وسائط صورة وصف الصورة\nالاختصار: .و' }, { quoted: m });
      return true;
    }
  } else if (!kind) return false;
  if (query.length < 2) {
    await sock.sendMessage(jid, { text: '🔎 اكتب اسم أو وصف ما تبحث عنه بعد الأمر. مثال: ' + command + ' أصوات الطبيعة' }, { quoted: m });
    return true;
  }
  if (query.length > 140) {
    await sock.sendMessage(jid, { text: '⚠️ اجعل عبارة البحث أقل من 140 حرفًا.' }, { quoted: m });
    return true;
  }
  if (restrictedQuery.test(query)) {
    await sock.sendMessage(jid, { text: '⛔ لا أستطيع البحث عن هذا النوع من المحتوى.' }, { quoted: m });
    return true;
  }
  const last = cooldowns.get(jid) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل البحث عن وسائط أخرى.' }, { quoted: m });
    return true;
  }
  cooldowns.set(jid, Date.now());
  await sock.sendMessage(jid, { text: '🔎 أبحث عن ' + kindLabel(kind) + ' مناسبة: ' + query }, { quoted: m });
  try {
    const results = await searchCommons(query, kind);
    if (!results.length) {
      await sock.sendMessage(jid, { text: 'لم أجد ملفًا مناسبًا وقابلًا للإرسال لهذا البحث. جرّب وصفًا آخر أو صياغة أبسط.' }, { quoted: m });
      return true;
    }
    let sent = false;
    let lastError;
    for (const item of results.slice(0, 5)) {
      try {
        const buffer = await downloadMedia(item, kind);
        const attribution = '📎 ' + item.title.slice(0, 180) + '\n🔗 المصدر: ' + item.pageUrl + '\n🪪 ملف من Wikimedia Commons؛ راجع صفحة المصدر لمعرفة الترخيص والإسناد.';
        if (kind === 'image') await sock.sendMessage(jid, { image: buffer, caption: attribution }, { quoted: m });
        else if (kind === 'audio') {
          await sock.sendMessage(jid, { audio: buffer, mimetype: item.mime || 'audio/mpeg', ptt: false }, { quoted: m });
          await sock.sendMessage(jid, { text: attribution }, { quoted: m });
        } else {
          const videoBuffer = item.mime === 'video/mp4' ? buffer : await toWhatsAppMp4(buffer);
          await sock.sendMessage(jid, { video: videoBuffer, mimetype: 'video/mp4', caption: attribution }, { quoted: m });
        }
        sent = true;
        break;
      } catch (error) {
        lastError = error;
        console.warn('WABAM media candidate skipped:', item.title, error?.message || error);
      }
    }
    if (!sent) {
      console.error('WABAM media search could not send a result:', lastError?.message || lastError);
      await sock.sendMessage(jid, { text: 'وجدت نتائج، لكن لم أتمكن من إرسالها بصيغة واتساب المدعومة. جرّب عبارة بحث أخرى.' }, { quoted: m });
    }
  } catch (error) {
    console.error('WABAM media search:', error?.stack || error?.message || error);
    await sock.sendMessage(jid, { text: '❌ تعذر البحث في مكتبة الوسائط الآن. حاول مرة أخرى لاحقًا.' }, { quoted: m });
  }
  return true;
}