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
const restrictedQuery = /(?:\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|porn|pornography|xxx|nude|nudity|self[- ]?harm|suicide|steroid|anabolic|diet pills|laxative|dnp|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|اباحي|إباحي|عري|محتوى جنسي|إيذاء النفس|انتحار|ستيرويد|منشطات|حبوب تنحيف|ملينات|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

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
}

function isSafePublicMediaHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.includes(':')) return false;
  const octets = host.split('.').map(Number);
  if (octets.length === 4 && octets.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127 || a >= 224 ||
        (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
        (a === 198 && (b === 18 || b === 19))) return false;
  }
  return host.includes('.');
}

async function downloadMedia(item, kind) {
  const url = new URL(item.url);
  if (url.protocol !== 'https:' || !isSafePublicMediaHost(url.hostname)) throw new Error('UNTRUSTED_MEDIA_HOST');
  let response;
  let currentUrl = url;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (currentUrl.protocol !== 'https:' || !isSafePublicMediaHost(currentUrl.hostname)) throw new Error('UNTRUSTED_MEDIA_REDIRECT');
    response = await fetch(currentUrl, { redirect: 'manual', signal: AbortSignal.timeout(30_000) });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get('location');
    if (!location) throw new Error('MEDIA_REDIRECT_WITHOUT_LOCATION');
    currentUrl = new URL(location, currentUrl);
  }
  if (!response || !response.ok) throw new Error('MEDIA_DOWNLOAD_' + (response?.status || 'FAILED'));
  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_BYTES[kind]) throw new Error('MEDIA_TOO_LARGE');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_BYTES[kind]) throw new Error('MEDIA_TOO_LARGE');
  const mime = String(response.headers.get('content-type') || item.mime || '').split(';')[0];
  if (!safeFileKind(mime, kind) && !safeFileKind(item.mime, kind)) throw new Error('MEDIA_MIME_MISMATCH');
  return buffer;
}
function openverseMime(filetype, kind) {
  const value = String(filetype || '').toLowerCase().replace(/^\./, '');
  if (kind === 'image') {
    return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[value] || '';
  }
  return ({ mp3: 'audio/mpeg', mpeg: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac' })[value] || '';
}

async function searchOpenverse(query, kind) {
  if (!['image', 'audio'].includes(kind)) return [];
  const endpoint = kind === 'image' ? 'images' : 'audio';
  const params = new URLSearchParams({ q: query, page_size: '12', mature: 'false' });
  const response = await fetch('https://api.openverse.org/v1/' + endpoint + '/?' + params, {
    headers: { 'User-Agent': 'WABAM/2.0 (open media search)' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('OPENVERSE_HTTP_' + response.status);
  const data = await response.json();
  const allowedLicenses = new Set(['by', 'by-sa', 'by-nd', 'by-nc', 'by-nc-sa', 'by-nc-nd', 'cc0', 'pdm']);
  return (data?.results || []).map(item => ({
    title: String(item.title || 'Openly licensed media'),
    url: item.url,
    mime: openverseMime(item.filetype, kind),
    size: Number(item.filesize || MAX_BYTES[kind]),
    pageUrl: item.foreign_landing_url || item.detail_url || 'https://openverse.org/',
    license: String(item.license || '').toLowerCase(),
    creator: String(item.creator || '')
  })).filter(item =>
    item.url && item.mime && safeFileKind(item.mime, kind) &&
    allowedLicenses.has(item.license) && item.size > 0 && item.size <= MAX_BYTES[kind]
  );
}

async function searchInternetArchiveVideo(query) {
  const searchParams = new URLSearchParams({
    q: '(' + query.replace(/"/g, ' ') + ') AND mediatype:movies',
    'fl[]': 'identifier,title,licenseurl',
    output: 'json',
    rows: '20'
  });
  const response = await fetch('https://archive.org/advancedsearch.php?' + searchParams, {
    headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed video search)' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('INTERNET_ARCHIVE_HTTP_' + response.status);
  const data = await response.json();
  const docs = data?.response?.docs || [];
  const results = [];
  for (const doc of docs.slice(0, 12)) {
    if (!doc.identifier) continue;
    try {
      const metadataResponse = await fetch('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), {
        headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed video search)' },
        signal: AbortSignal.timeout(12_000)
      });
      if (!metadataResponse.ok) continue;
      const metadata = await metadataResponse.json();
      const license = String(metadata?.metadata?.licenseurl || doc.licenseurl || '').toLowerCase();
      if (!license.includes('creativecommons.org') && !license.includes('publicdomain')) continue;
      const videoFiles = (metadata?.files || []).map(file => ({
        name: String(file.name || ''), size: Number(file.size || 0)
      })).filter(file => /\.mp4$/i.test(file.name) && file.size > 0 && file.size <= MAX_BYTES.video)
        .sort((a, b) => {
          const compact = name => /(?:256|512)kb|_small|_mobile/i.test(name) ? 0 : 1;
          return compact(a.name) - compact(b.name) || a.size - b.size;
        });
      const file = videoFiles[0];
      if (!file) continue;
      results.push({
        title: String(doc.title || file.name),
        url: 'https://archive.org/download/' + encodeURIComponent(doc.identifier) + '/' + file.name.split('/').map(encodeURIComponent).join('/'),
        mime: 'video/mp4', size: file.size,
        pageUrl: 'https://archive.org/details/' + encodeURIComponent(doc.identifier),
        license: license.includes('publicdomain') ? 'public domain' : 'creative commons'
      });
    } catch (error) {
      console.warn('Internet Archive item skipped:', doc.identifier, error?.message || error);
    }
    if (results.length >= 5) break;
  }
  return results;
}

async function searchMediaProviders(query, kind) {
  const errors = [];
  for (const provider of [searchCommons, searchOpenverse, ...(kind === 'video' ? [searchInternetArchiveVideo] : [])]) {
    try {
      const results = await provider(query, kind);
      if (results.length) return results;
    } catch (error) {
      errors.push(String(error?.message || error));
      console.warn('WABAM media search provider failed:', error?.message || error);
    }
  }
  if (errors.length) console.warn('WABAM media search providers exhausted:', errors.join(' | '));
  return [];
}

async function toWhatsAppMp4(buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-media-'));
  const input = path.join(directory, 'source-media');
  const output = path.join(directory, 'converted.mp4');
  try {
    await fs.writeFile(input, buffer);
    await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
      '-y', '-i', input, '-map', '0:v:0', '-map', '0:a?',
      '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '80k', '-movflags', '+faststart',
      output
    ], { timeout: 90_000, maxBuffer: 2 * 1024 * 1024 });
    const converted = await fs.readFile(output);
    if (!converted.length || converted.length > MAX_BYTES.video) throw new Error('CONVERTED_VIDEO_TOO_LARGE');
    return converted;
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

async function toWhatsAppMp3(buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-audio-'));
  const input = path.join(directory, 'source-audio');
  const output = path.join(directory, 'converted.mp3');
  try {
    await fs.writeFile(input, buffer);
    await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
      '-y', '-i', input, '-vn', '-ac', '1', '-ar', '44100',
      '-c:a', 'libmp3lame', '-b:a', '96k', output
    ], { timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
    const converted = await fs.readFile(output);
    if (!converted.length || converted.length > MAX_BYTES.audio) throw new Error('CONVERTED_AUDIO_TOO_LARGE');
    return converted;
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
\nfunction kindLabel(kind) {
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
    const results = await searchMediaProviders(query, kind);
    if (!results.length) {
      await sock.sendMessage(jid, { text: 'لم أعثر على ملف مناسب قابل للإرسال من المصادر المتاحة. جرّب وصفًا أوضح، أو أعد المحاولة لاحقًا.' }, { quoted: m });
      return true;
    }
    let sent = false;
    let lastError;
    for (const item of results.slice(0, 5)) {
      try {
        const buffer = await downloadMedia(item, kind);
        const attribution = '📎 ' + item.title.slice(0, 180) + (item.creator ? '\n👤 المنشئ: ' + item.creator.slice(0, 120) : '') + (item.license ? '\n⚖️ الترخيص: ' + item.license.toUpperCase() : '') + '\n📚 المصدر: ' + (()=>{try{return new URL(item.pageUrl).hostname.replace(/^www\./,'')}catch{return 'مكتبة وسائط مفتوحة'}})() + '\n🪪 راجع اسم المصدر لمعرفة شروط الترخيص والإسناد.';
        if (kind === 'image') await sock.sendMessage(jid, { image: buffer, caption: attribution }, { quoted: m });
        else if (kind === 'audio') {
          const audioBuffer = item.mime === 'audio/mpeg' ? buffer : await toWhatsAppMp3(buffer);
          await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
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