import { resolveFFmpegLocation, getFFmpegRuntimeStatus, runFFmpeg } from './mediaRuntime.js';
import sharp from 'sharp';
import https from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { stripSearchUrls } from './webSearchFallback.js';
import { getDB } from '../database/db.js';
import { markCommandFailure } from '../../src/command-reactions.js';

const execFileAsync = promisify(execFile);
const mediaModuleDirectory = path.dirname(fileURLToPath(import.meta.url));
function resolveYtDlpExecutable() {
  if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;
  const bundled = path.resolve(mediaModuleDirectory, '../bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  return existsSync(bundled) ? bundled : 'yt-dlp';
}

function resolveYoutubeDlExecutable() { return process.env.YOUTUBE_DL_PATH || 'youtube-dl'; }
async function probeExecutable(executable) {
  try {
    const { stdout } = await execFileAsync(executable, ['--version'], { timeout: 5_000, windowsHide: true, maxBuffer: 1024 * 1024 });
    return { available: true, version: String(stdout || '').trim().slice(0, 80) || 'متاح' };
  } catch (error) {
    return { available: false, version: '', reason: error?.code === 'ENOENT' ? 'غير مثبت' : 'تعذر الفحص' };
  }
}
async function probeNodeModule(name) {
  try { await import(name); return { available: true, version: 'مثبت' }; }
  catch { return { available: false, version: '', reason: 'غير مثبت' }; }
}
export async function getMediaEngineStatus() {
  const [ytDlp, youtubeDl, ytdlCore, distube, ffmpegRuntime] = await Promise.all([
    probeExecutable(resolveYtDlpExecutable()), probeExecutable(resolveYoutubeDlExecutable()),
    probeNodeModule('ytdl-core'), probeNodeModule('@distube/ytdl-core'),
    getFFmpegRuntimeStatus()
  ]);
  const ffmpeg = {
    available: ffmpegRuntime.available,
    version: ffmpegRuntime.version || '',
    reason: ffmpegRuntime.available ? '' : 'تعذر تشغيل كل النسخ: ' + ffmpegRuntime.reason
  };
  return [
    { name: 'yt-dlp', ...ytDlp, role: 'أساسي — جميع المصادر المدعومة' },
    { name: 'youtube-dl', ...youtubeDl, role: 'بديل CLI اختياري — لا يتجاوز تحقق المنصة' },
    { name: 'ytdl-core', ...ytdlCore, role: 'بديل Node.js — يخضع لقيود المصدر نفسها' },
    { name: '@distube/ytdl-core', ...distube, role: 'بديل Node.js — يخضع لقيود المصدر نفسها' },
    { name: 'FFmpeg', ...ffmpeg, role: 'تحويل وتهيئة الوسائط — المصدر: ' + ffmpegRuntime.source }
  ];
}
const API = 'https://commons.wikimedia.org/w/api.php';
const MAX_BYTES = { image: 8 * 1024 * 1024, audio: 12 * 1024 * 1024, video: 18 * 1024 * 1024 };
const MEDIA_LICENSES = new Set(['by', 'by-sa', 'by-nc', 'by-nc-sa', 'by-nd', 'by-nc-nd', 'cc0', 'pdm']);
const cooldowns = new Map();
const COOLDOWN_MS = 10_000;
const activeSearches = new Map();
export function cancelMediaSearch(jid) {
  const job = activeSearches.get(jid);
  if (!job) return false;
  job.cancelled = true;
  try { job.cancel?.(); } catch {}
  return true;
}
const restrictedQuery = /(?:\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|porn|pornography|xxx|nude|nudity|self[- ]?harm|suicide|steroid|anabolic|diet pills|laxative|dnp|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|اباحي|إباحي|عري|محتوى جنسي|إيذاء النفس|انتحار|ستيرويد|منشطات|حبوب تنحيف|ملينات|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

function safeFileKind(mime, requested) {
  const value = String(mime || '').toLowerCase();
  if (requested === 'image') return value.startsWith('image/') && !value.includes('svg');
  if (requested === 'audio') return value.startsWith('audio/');
  if (requested === 'video') return value.startsWith('video/');
  return false;
}
export function getDirectMediaKind(url, contentType = '') {
  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (mime && mime !== 'application/octet-stream') {
    if (safeFileKind(mime, 'image')) return 'image';
    if (safeFileKind(mime, 'audio')) return 'audio';
    if (safeFileKind(mime, 'video')) return 'video';
    return null;
  }
  let extension = '';
  try { extension = path.extname(new URL(url).pathname).toLowerCase(); } catch { return null; }
  const mimeByExtension = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.webp': 'image/webp', '.gif': 'image/gif',
    '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
    '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac',
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
    '.webm': 'video/webm', '.mkv': 'video/x-matroska'
  };
  const inferred = mimeByExtension[extension] || '';
  if (safeFileKind(inferred, 'image')) return 'image';
  if (safeFileKind(inferred, 'audio')) return 'audio';
  if (safeFileKind(inferred, 'video')) return 'video';
  return null;
}

function sourcePage(title) {
  return 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(String(title || '').replace(/ /g, '_'));
}
export function getMediaSearchQueries(query) {
  const original = String(query || '').trim();
  const arabicCompact = original.toLowerCase().replace(/[\u064b-\u065f\u0670\u0640\s\p{P}\p{S}]/gu, '');
  if (/^كاميهاميها+$/.test(arabicCompact) || /\bkamehameha\b/i.test(original)) {
    return [
      'Dragon Ball Kamehameha sound effect',
      'Kamehameha sound effect',
      'anime energy blast sound effect'
    ];
  }
  return original ? [original] : [];
}
function commonsLicense(page) {
  const metadata = page?.imageinfo?.[0]?.extmetadata || {};
  const label = String(metadata.LicenseShortName?.value || metadata.UsageTerms?.value || '').toLowerCase();
  const normalized = label.replace(/<[^>]*>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (/^(?:cc0|cc-zero|pdm)(?:-|$)/.test(normalized) || /public-domain|publicdomain/.test(normalized)) return 'CC0/Public Domain';
  if (/attribution[- ]share[- ]alike/.test(label) || /cc-by-sa/.test(normalized)) return 'CC BY-SA';
  if (/attribution[- ]non[- ]commercial[- ]share[- ]alike/.test(label) || /cc-by-nc-sa/.test(normalized)) return 'CC BY-NC-SA';
  if (/attribution[- ]non[- ]commercial[- ]no[- ]derivatives/.test(label) || /cc-by-nc-nd/.test(normalized)) return 'CC BY-NC-ND';
  if (/attribution[- ]non[- ]commercial/.test(label) || /cc-by-nc/.test(normalized)) return 'CC BY-NC';
  if (/attribution[- ]no[- ]derivatives/.test(label) || /cc-by-nd/.test(normalized)) return 'CC BY-ND';
  if (/attribution/.test(label) || /cc-by(?:-|$)/.test(normalized)) return 'CC BY';
  return '';
}
async function searchCommons(query, kind) {
  const type = ({ image: 'bitmap', audio: 'audio', video: 'video' })[kind];
  const searches = getMediaSearchQueries(query).flatMap(term => [term + ' filetype:' + type, term]);
  const collected = new Map();
  for (const searchText of searches) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', generator: 'search',
      gsrnamespace: '6', gsrlimit: '50', gsrsearch: searchText,
      prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiurlwidth: '1280'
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
        pageUrl: sourcePage(page.title), license: commonsLicense(page), source: 'Wikimedia Commons'
      };
    }).filter(item => item.url && safeFileKind(item.mime, kind) && item.size > 0 && item.size <= MAX_BYTES[kind] && item.license);
    for (const item of results) collected.set(item.url, item);
    if (collected.size >= 60) break;
  }
  return [...collected.values()].slice(0, 60);
}

export function isSafePublicAddress(address) {
  const family = isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && ([0, 2, 168].includes(b) || (b === 88 && c === 99))) ||
      (a === 198 && [18, 19, 51].includes(b)) ||
      (a === 203 && b === 0 && c === 113));
  }
  if (family !== 6) return false;
  const host = address.toLowerCase().split('%')[0];
  const halves = host.split('::');
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return false;
  const parts = [...left, ...Array(missing).fill('0'), ...right];
  if (parts.some(value => !/^[0-9a-f]{1,4}$/i.test(value))) return false;
  const groups = parts.map(value => Number.parseInt(value || '0', 16));
  if (groups.length !== 8 || groups.some(value => !Number.isInteger(value) || value < 0 || value > 0xffff)) return false;
  const [first, second] = groups;
  if ((first & 0xe000) !== 0x2000) return false; // Only global-unicast 2000::/3.
  if (first === 0x2001 && (second <= 0x01ff || second === 0x0db8)) return false;
  if (first === 0x2002) return false; // 6to4 can encode non-public IPv4 destinations.
  if (first === 0x3fff && (second & 0xf000) === 0) return false; // Documentation prefix 3fff::/20.
  return true;
}

function parseDownloadUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('UNTRUSTED_MEDIA_HOST'); }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') ||
      !host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || isIP(host)) {
    throw new Error('UNTRUSTED_MEDIA_HOST');
  }
  return url;
}

async function resolvePublicMediaAddresses(host) {
  const addresses = await dnsLookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(record => !isSafePublicAddress(record.address))) throw new Error('UNTRUSTED_MEDIA_ADDRESS');
  return addresses;
}

async function requestMediaResponse(url, maxBytes) {
  const addresses = await resolvePublicMediaAddresses(url.hostname);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      error ? reject(error) : resolve(value);
    };
    const request = https.request({
      protocol: 'https:', hostname: url.hostname, port: 443, path: url.pathname + url.search,
      method: 'GET', servername: url.hostname,
      headers: { 'user-agent': 'WABAM/2.0 (media download)', 'accept-encoding': 'identity' },
      lookup(host, options, callback) {
        if (host !== url.hostname) return callback(new Error('UNTRUSTED_MEDIA_HOST'));
        if (options?.all) return callback(null, addresses);
        return callback(null, addresses[0].address, addresses[0].family);
      }
    }, response => {
      const status = Number(response.statusCode || 0);
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = response.headers.location;
        response.resume();
        return finish(null, { status, location });
      }
      if (status < 200 || status >= 300) {
        response.resume();
        return finish(new Error('MEDIA_DOWNLOAD_' + status));
      }
      const declaredSize = Number(response.headers['content-length'] || 0);
      if (declaredSize > maxBytes) {
        response.destroy();
        return finish(new Error('MEDIA_TOO_LARGE'));
      }
      const chunks = [];
      let total = 0;
      response.on('data', chunk => {
        total += chunk.length;
        if (total > maxBytes) {
          response.destroy();
          request.destroy();
          return finish(new Error('MEDIA_TOO_LARGE'));
        }
        chunks.push(chunk);
      });
      response.on('end', () => finish(null, {
        status, headers: response.headers, buffer: Buffer.concat(chunks, total)
      }));
      response.on('error', error => finish(error));
    });
    request.setTimeout(30_000, () => request.destroy(new Error('MEDIA_DOWNLOAD_TIMEOUT')));
    request.on('error', error => finish(error));
    request.end();
  });
}

export async function downloadMedia(item, kind) {
  let currentUrl = parseDownloadUrl(item?.url);
  for (let attempt = 0; attempt <= 3; attempt++) {
    const response = await requestMediaResponse(currentUrl, MAX_BYTES[kind]);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location) throw new Error('MEDIA_REDIRECT_WITHOUT_LOCATION');
      if (attempt === 3) throw new Error('MEDIA_TOO_MANY_REDIRECTS');
      currentUrl = parseDownloadUrl(new URL(response.location, currentUrl).href);
      continue;
    }
    if (!response.buffer.length) throw new Error('MEDIA_EMPTY_RESPONSE');
    const responseMime = String(response.headers['content-type'] || '').split(';')[0].trim();
    const mime = responseMime && responseMime !== 'application/octet-stream' ? responseMime : item.mime;
    if (!safeFileKind(mime, kind)) throw new Error('MEDIA_MIME_MISMATCH');
    if (!hasExpectedMediaSignature(response.buffer, kind, mime)) throw new Error('MEDIA_SIGNATURE_MISMATCH');
    return response.buffer;
  }
  throw new Error('MEDIA_TOO_MANY_REDIRECTS');
}
// Validate container signatures before handing downloaded bytes to WhatsApp/FFmpeg.
export function hasExpectedMediaSignature(buffer, kind, mime = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return false;
  const b = buffer;
  const type = String(mime || '').toLowerCase().split(';')[0].trim();
  if (kind === 'video') {
    if (type === 'video/mp4' || type === 'video/quicktime') return b.toString('ascii', 4, 8) === 'ftyp' || b.includes(Buffer.from('moov'));
    if (type === 'video/webm' || type === 'video/x-matroska') return b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    return false;
  }
  if (kind === 'audio') {
    if (type === 'audio/mpeg' || type === 'audio/mp3') return b.subarray(0, 3).toString('ascii') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);
    if (type === 'audio/ogg' || type === 'application/ogg') return b.subarray(0, 4).toString('ascii') === 'OggS';
    if (type === 'audio/wav' || type === 'audio/x-wav') return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WAVE';
    if (type === 'audio/flac') return b.subarray(0, 4).toString('ascii') === 'fLaC';
    if (type === 'audio/mp4' || type === 'audio/aac') return b.toString('ascii', 4, 8) === 'ftyp' || (b[0] === 0xff && (b[1] & 0xf6) === 0xf0);
    return false;
  }
  if (kind === 'image') {
    if (type === 'image/jpeg' || type === 'image/jpg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    if (type === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('ascii'));
    if (type === 'image/webp') return b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP';
    return false;
  }
  return false;
}

function openverseMime(filetype, kind) {
  const value = String(filetype || '').toLowerCase().replace(/^\./, '');
  if (kind === 'image') {
    return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[value] || '';
  }
  return ({ mp3: 'audio/mpeg', mpeg: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac' })[value] || '';
}

async function fetchOpenverseWithRetry(url) {
  let lastResponse;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'WABAM/2.0 (open media search)' },
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status !== 429) return response;
    lastResponse = response;
    if (attempt < 2) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 3000)
        : (attempt + 1) * 1000;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  return lastResponse;
}

async function searchOpenverse(query, kind) {
  if (!['image', 'audio'].includes(kind)) return [];
  const endpoint = kind === 'image' ? 'images' : 'audio';
  const collected = new Map();
  for (const term of getMediaSearchQueries(query)) {
    const params = new URLSearchParams({ q: term, page_size: '12', mature: 'false' });
    const response = await fetchOpenverseWithRetry('https://api.openverse.org/v1/' + endpoint + '/?' + params);
    if (!response.ok) throw new Error('OPENVERSE_HTTP_' + response.status);
    const data = await response.json();
    const results = (data?.results || []).map(item => ({
      title: String(item.title || 'Openly licensed media'),
      url: item.url,
      mime: openverseMime(item.filetype, kind),
      size: Number(item.filesize || MAX_BYTES[kind]),
      pageUrl: item.foreign_landing_url || item.detail_url || 'https://openverse.org/',
      license: String(item.license || '').toLowerCase(),
      creator: String(item.creator || ''), source: 'Openverse'
    })).filter(item =>
      item.url && item.mime && safeFileKind(item.mime, kind) &&
      MEDIA_LICENSES.has(item.license) && item.size > 0 && item.size <= MAX_BYTES[kind]
    );
    for (const item of results) collected.set(item.url, item);
    if (collected.size >= 60) break;
  }
  return [...collected.values()].slice(0, 60);
}

async function searchInternetArchiveVideo(query) {
  const searchParams = new URLSearchParams({
    q: '(' + query.replace(/"/g, ' ') + ') AND mediatype:movies',
    'fl[]': 'identifier',
    output: 'json',
    rows: '60'
  });
  const response = await fetch('https://archive.org/advancedsearch.php?' + searchParams, {
    headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed video search)' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('INTERNET_ARCHIVE_HTTP_' + response.status);
  const data = await response.json();
  const docs = data?.response?.docs || [];
  const results = [];
  for (const doc of docs.slice(0, 60)) {
    if (!doc.identifier) continue;
    try {
      const metadataResponse = await fetch('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), {
        headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed video search)' },
        signal: AbortSignal.timeout(12_000)
      });
      if (!metadataResponse.ok) continue;
      const metadata = await metadataResponse.json();
      const license = String(metadata?.metadata?.licenseurl || '').toLowerCase();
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
      console.warn('Internet Archive item skipped:', error?.name || 'item unavailable');
    }
    if (results.length >= 5) break;
  }
  return results;
}

async function searchInternetArchiveAudio(query) {
  const searchParams = new URLSearchParams({
    q: '(' + query.replace(/"/g, ' ') + ') AND mediatype:audio',
    'fl[]': 'identifier',
    output: 'json',
    rows: '60'
  });
  const response = await fetch('https://archive.org/advancedsearch.php?' + searchParams, {
    headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed audio search)' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error('INTERNET_ARCHIVE_HTTP_' + response.status);
  const data = await response.json();
  const docs = data?.response?.docs || [];
  const results = [];
  for (const doc of docs.slice(0, 60)) {
    if (!doc.identifier) continue;
    try {
      const metadataResponse = await fetch('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), {
        headers: { 'User-Agent': 'SON-Malek/2.0 (openly licensed audio search)' },
        signal: AbortSignal.timeout(12_000)
      });
      if (!metadataResponse.ok) continue;
      const metadata = await metadataResponse.json();
      const license = String(metadata?.metadata?.licenseurl || '').toLowerCase();
      if (!license.includes('creativecommons.org') && !license.includes('publicdomain')) continue;
      // Audio results must be selected from audio files only; keep the variable
      // name aligned with the MIME/extension filter to avoid future video mix-ups.
      const audioFiles = (metadata?.files || []).map(file => ({
        name: String(file.name || ''), size: Number(file.size || 0)
      })).filter(file => /\.(mp3|ogg|wav|flac|m4a|aac)$/i.test(file.name) && file.size > 0 && file.size <= MAX_BYTES.audio)
        .sort((a, b) => {
          const compact = name => /(?:256|512)kb|_small|_mobile/i.test(name) ? 0 : 1;
          return compact(a.name) - compact(b.name) || a.size - b.size;
        });
      const file = audioFiles[0];
      if (!file) continue;
      results.push({
        title: String(doc.title || file.name),
        url: 'https://archive.org/download/' + encodeURIComponent(doc.identifier) + '/' + file.name.split('/').map(encodeURIComponent).join('/'),
        mime: openverseMime(file.name.split('.').pop(), 'audio'), size: file.size,
        pageUrl: 'https://archive.org/details/' + encodeURIComponent(doc.identifier),
        license: license.includes('publicdomain') ? 'public domain' : 'creative commons'
      });
    } catch (error) {
      console.warn('Internet Archive item skipped:', error?.name || 'item unavailable');
    }
    if (results.length >= 5) break;
  }
  return results;
}

export function mergeMediaProviderResults(providerResults) {
  const collected = new Map();
  for (const results of providerResults) {
    if (!Array.isArray(results)) continue;
    for (const item of results) {
      if (item?.url && !collected.has(item.url)) collected.set(item.url, item);
    }
  }
  return [...collected.values()].slice(0, 60);
}

export async function searchMediaProviders(query, kind) {
  const providers = [
    searchCommons,
    searchOpenverse,
    ...(kind === 'video' ? [searchInternetArchiveVideo] : kind === 'audio' ? [searchInternetArchiveAudio] : [])
  ];
  const settled = await Promise.allSettled(providers.map(provider => provider(query, kind)));
  const errors = [];
  const providerResults = settled.map(result => {
    if (result.status === 'fulfilled') return result.value;
    const reason = result.reason;
    const errorName = reason?.name || 'provider error';
    errors.push(errorName);
    console.warn('WABAM media search provider failed:', reason?.message || errorName);
    return [];
  });
  const results = mergeMediaProviderResults(providerResults);
  if (!results.length && errors.length) {
    console.warn('WABAM media search providers exhausted:', errors.join(' | '));
  }
  return results;
}

async function toAnimatedSticker(buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-animated-'));
  const input = path.join(directory, 'input');
  const output = path.join(directory, 'output.webp');
  try {
    await fs.writeFile(input, buffer);
    for (const [fps, quality] of [[12, 55], [9, 40], [7, 28]]) {
      await runFFmpeg([
        '-y', '-i', input, '-t', '3', '-an',
        '-vf', 'fps=' + fps + ',scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p',
        '-c:v', 'libwebp_anim', '-loop', '0', '-quality', String(quality), output
      ], {timeout: 45_000, maxBuffer: 1024 * 1024});
      const result = await fs.readFile(output);
      if (result.length > 0 && result.length <= 500 * 1024 && result.includes(Buffer.from('ANIM'))) return result;
    }
    throw new Error('ANIMATED_STICKER_UNAVAILABLE');
  } finally { await fs.rm(directory, {recursive:true, force:true}).catch(() => {}); }
}

async function toWhatsAppMp4(buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-media-'));
  const input = path.join(directory, 'source-media');
  const output = path.join(directory, 'converted.mp4');
  try {
    await fs.writeFile(input, buffer);
    try {
      await runFFmpeg([
        '-y', '-i', input, '-map', '0:v:0', '-map', '0:a?',
        '-vf', 'scale=1280:1280:force_original_aspect_ratio=decrease:force_divisible_by=2',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '80k', '-movflags', '+faststart',
        output
      ], { timeout: 90_000, maxBuffer: 2 * 1024 * 1024 });
    } catch (error) {
      if (error?.code === 'ENOENT' && hasExpectedMediaSignature(buffer, 'video', 'video/mp4') && buffer.length <= MAX_BYTES.video) return buffer;
      if (error?.code === 'ENOENT') throw new Error('FFMPEG_NOT_AVAILABLE');
      throw error;
    }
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
    try {
      await execFileAsync(resolveFFmpegExecutable(), [
        '-y', '-i', input, '-vn', '-ac', '1', '-ar', '44100',
        '-c:a', 'libmp3lame', '-b:a', '96k', output
      ], { timeout: 60_000, maxBuffer: 2 * 1024 * 1024 });
    } catch (error) {
      if (error?.code === 'ENOENT' && hasExpectedMediaSignature(buffer, 'audio', 'audio/mpeg')) return buffer;
      if (error?.code === 'ENOENT') throw new Error('FFMPEG_NOT_AVAILABLE');
      throw error;
    }
    const converted = await fs.readFile(output);
    if (!converted.length || converted.length > MAX_BYTES.audio) throw new Error('CONVERTED_AUDIO_TOO_LARGE');
    return converted;
  } finally {
    await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}


const PLATFORM_HOSTS = {
  youtube: ['youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com', 'instagr.am'],
  facebook: ['facebook.com', 'fb.watch'],
  x: ['x.com', 'twitter.com', 't.co'],
  soundcloud: ['soundcloud.com', 'on.soundcloud.com'],
  spotify: ['spotify.com']
};
export function classifyPlatformMediaUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.port || isIP(url.hostname)) return null;
    const host = url.hostname.toLowerCase();
    for (const [platform, domains] of Object.entries(PLATFORM_HOSTS)) {
      if (domains.some(domain => host === domain || host.endsWith('.' + domain))) return { platform, url };
    }
    return null;
  } catch { return null; }
}
export function isYouTubeAccessRestricted(value) {
  const message = String(value || '');
  return /sign\s*in\s+to\s+confirm|confirm\s+you.?re\s+not\s+a\s+bot|not\s+a\s+bot|login\s+required|authentication\s+required|http\s+error\s+403|403\s+forbidden|private\s+video|members[- ]only|age[- ]restricted|unavailable\s+in\s+your\s+(?:country|region)|drm\s+(?:protected|protected\s+stream)/i.test(message);
}

export function buildYtDlpArgs({ url, kind, quality = 'auto', outputDir }) {
  if (!['audio', 'video'].includes(kind)) throw new Error('UNSUPPORTED_MEDIA_KIND');
  const maxHeight = ({ low: 360, medium: 480, high: 1080 })[quality] || null;
  const maxFileSize = Math.floor(MAX_BYTES[kind] / (1024 * 1024)) + 'M';
  const args = [
    '--no-playlist', '--no-warnings', '--no-progress', '--no-colors',
    '--no-cache-dir', '--no-mtime', '--no-write-info-json', '--no-write-thumbnail',
    '--no-write-subs', '--no-write-auto-subs', '--restrict-filenames',
    '--socket-timeout', '20', '--retries', '2', '--fragment-retries', '2',
    '--max-filesize', maxFileSize, '--paths', outputDir,
    '--output', 'media.%(ext)s', '--print', 'after_move:filepath'
  ];
  const ffmpegLocation = resolveFFmpegLocation();
  if (ffmpegLocation) args.push('--ffmpeg-location', ffmpegLocation);
  if (kind === 'audio') {
    args.push('--format', `bestaudio[filesize<${maxFileSize}]/bestaudio[filesize_approx<${maxFileSize}]/worstaudio`,
      '--extract-audio', '--audio-format', 'mp3', '--audio-quality', quality === 'low' ? '8' : quality === 'medium' ? '5' : '0');
  } else {
    const format = maxHeight
      ? `best[height<=${maxHeight}][filesize<${maxFileSize}]/best[height<=${maxHeight}][filesize_approx<${maxFileSize}]/best[height<=${maxHeight}]/worst`
      : `best[filesize<${maxFileSize}]/best[filesize_approx<${maxFileSize}]/best`;
    args.push('--format', format, '--recode-video', 'mp4');
  }
  args.push('--', url);
  return args;
}
function platformSender(m, jid) {
  return jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
}

function redactDownloaderLog(value) {
  return String(value || '').replace(/https?:\/\/[^\s"'<>]+/gi, '[URL]')
    .replace(/([?&](?:token|key|sig|signature|auth|password|cookie)=)[^&\s]+/gi, '$1[REDACTED]').slice(-700);
}
async function runCliEngine(executable, args, job, engineName) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (error) { reject(error); return; }
    job.cancel = () => { if (child && !child.killed) child.kill('SIGTERM'); };
    let stdout = '', stderr = '', settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => { job.cancel(); finish(new Error('PLATFORM_DOWNLOAD_TIMEOUT')); }, 150_000);
    child.stdout.on('data', chunk => { stdout = (stdout + chunk.toString()).slice(-8_000); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-8_000); });
    child.once('error', error => finish(error));
    child.once('close', (code, signal) => {
      if (job.cancelled) return finish(new Error('MEDIA_CANCELLED'));
      if (code !== 0) {
        const blocked = isYouTubeAccessRestricted(stderr);
        const error = new Error(blocked ? 'YOUTUBE_ACCESS_RESTRICTED' : code === null ? 'PLATFORM_DOWNLOAD_INTERRUPTED' : 'PLATFORM_DOWNLOAD_FAILED');
        if (blocked) error.code = 'YOUTUBE_ACCESS_RESTRICTED';
        error.engine = engineName; error.exitCode = code; error.stderr = redactDownloaderLog(stderr); error.signal = signal;
        return finish(error);
      }
      finish(null, stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || '');
    });
  });
}
async function downloadWithNodeYtdl(moduleName, url, kind, outputDir, quality, job) {
  const imported = await import(moduleName);
  const ytdl = imported.default || imported;
  const info = await ytdl.getInfo(url);
  if (job.cancelled) throw new Error('MEDIA_CANCELLED');
  const maxHeight = ({ low: 360, medium: 480, high: 1080 })[quality] || Infinity;
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const eligible = formats.filter(format => kind === 'audio'
    ? format.hasAudio && !format.hasVideo
    : format.hasAudio && format.hasVideo && (!Number(format.height) || Number(format.height) <= maxHeight));
  eligible.sort((a, b) => kind === 'audio'
    ? Number(b.audioBitrate || 0) - Number(a.audioBitrate || 0)
    : Number(b.height || 0) - Number(a.height || 0) || Number(b.bitrate || 0) - Number(a.bitrate || 0));
  const format = eligible[0];
  if (!format) throw new Error('YTDL_NO_COMPATIBLE_FORMAT');
  const extension = String(format.container || (kind === 'audio' ? 'm4a' : 'mp4')).replace(/[^a-z0-9]/gi, '').slice(0, 8);
  const outputPath = path.join(outputDir, 'media.' + extension);
  const stream = ytdl.downloadFromInfo(info, { format, highWaterMark: 1 << 20 });
  job.cancel = () => { try { stream.destroy(new Error('MEDIA_CANCELLED')); } catch {} };
  let total = 0;
  const limiter = new Transform({ transform(chunk, encoding, callback) {
    total += chunk.length;
    if (total > 40 * 1024 * 1024) return callback(new Error('MEDIA_TOO_LARGE'));
    callback(null, chunk);
  }});
  const timer = setTimeout(() => stream.destroy(new Error('PLATFORM_DOWNLOAD_TIMEOUT')), 150_000);
  try { await pipeline(stream, limiter, createWriteStream(outputPath, { flags: 'wx' })); }
  finally { clearTimeout(timer); }
  if (job.cancelled) throw new Error('MEDIA_CANCELLED');
  return outputPath;
}
async function findDownloadedFile(directory, printedPath) {
  const root = path.resolve(directory), candidate = printedPath ? path.resolve(printedPath) : '';
  if (candidate && candidate.startsWith(root + path.sep)) {
    const stat = await fs.stat(candidate).catch(() => null);
    if (stat?.isFile() && stat.size > 0) return candidate;
  }
  for (const name of await fs.readdir(directory)) {
    if (/\.(?:part|ytdl|tmp)$/i.test(name)) continue;
    const filePath = path.join(directory, name), stat = await fs.stat(filePath).catch(() => null);
    if (stat?.isFile() && stat.size > 0) return filePath;
  }
  throw new Error('PLATFORM_OUTPUT_MISSING');
}
async function runPlatformEngines(parsed, kind, quality, directory, job) {
  const isYoutube = parsed.platform === 'youtube';
  const engines = [
    { name: 'yt-dlp', run: async () => runYtDlp(buildYtDlpArgs({ url: parsed.url.href, kind, quality, outputDir: directory }), job) },
    ...(isYoutube ? [{
      name: 'youtube-dl',
      run: async () => {
        const args = ['--no-playlist','--no-warnings','--no-progress','--no-part','--socket-timeout','20',
          '--retries','1','--max-filesize','40M','--output',path.join(directory,'media.%(ext)s')];
        if (kind === 'audio') args.push('--extract-audio','--audio-format','mp3');
        else args.push('--recode-video','mp4','--format','best');
        const ffmpegLocation = resolveFFmpegLocation();
        if (ffmpegLocation) args.push('--ffmpeg-location',ffmpegLocation);
        args.push('--',parsed.url.href);
        await runCliEngine(resolveYoutubeDlExecutable(),args,job,'youtube-dl');
        return '';
      }
    }] : []),
    ...(isYoutube ? [
      { name: 'ytdl-core', run: () => downloadWithNodeYtdl('ytdl-core',parsed.url.href,kind,directory,quality,job) },
      { name: '@distube/ytdl-core', run: () => downloadWithNodeYtdl('@distube/ytdl-core',parsed.url.href,kind,directory,quality,job) }
    ] : [])
  ];
  const attempts = [];
  for (const engine of engines) {
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    try {
      const output = await engine.run();
      return { path: await findDownloadedFile(directory,output), engine: engine.name, attempts };
    } catch (error) {
      if (job.cancelled || error?.message === 'MEDIA_CANCELLED') throw error;
      if (error?.message === 'YOUTUBE_ACCESS_RESTRICTED') throw error;
      if (isYoutube && isYouTubeAccessRestricted([error?.message, error?.stderr, error?.code].filter(Boolean).join(' '))) {
        const restricted = new Error('YOUTUBE_ACCESS_RESTRICTED');
        restricted.code = 'YOUTUBE_ACCESS_RESTRICTED';
        restricted.engine = engine.name;
        restricted.stderr = redactDownloaderLog(error?.stderr || error?.message);
        throw restricted;
      }
      attempts.push({ engine:engine.name, code:error?.code || error?.message || 'FAILED', exitCode:error?.exitCode ?? null, stderr:redactDownloaderLog(error?.stderr) });
      console.warn('[WABAM_MEDIA_ENGINE]',engine.name,error?.code || error?.message || 'FAILED',error?.exitCode ?? '',redactDownloaderLog(error?.stderr));
      await fs.rm(directory,{recursive:true,force:true}).catch(()=>{});
      await fs.mkdir(directory,{recursive:true});
    }
  }
  const error = new Error('ALL_MEDIA_ENGINES_FAILED'); error.attempts = attempts; throw error;
}

async function runYtDlp(args, job) {
  const executable = resolveYtDlpExecutable();
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (error) { reject(error); return; }
    job.cancel = () => { if (child && !child.killed) child.kill('SIGTERM'); };
    let stdout = '', stderr = '', settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => {
      job.cancel();
      finish(new Error('PLATFORM_DOWNLOAD_TIMEOUT'));
    }, 150_000);
    child.stdout.on('data', chunk => { stdout = (stdout + chunk.toString()).slice(-20_000); });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-20_000); });
    child.once('error', error => finish(error));
    child.once('close', (code, signal) => {
      if (job.cancelled) return finish(new Error('MEDIA_CANCELLED'));
      if (code !== 0) {
        const blocked = /sign in to confirm.{0,80}not a bot|confirm you.?re not a bot/i.test(stderr);
        const error = new Error(blocked ? 'YOUTUBE_ACCESS_RESTRICTED' : code === null ? 'PLATFORM_DOWNLOAD_INTERRUPTED' : 'PLATFORM_DOWNLOAD_FAILED');
        if (blocked) error.code = 'YOUTUBE_ACCESS_RESTRICTED';
        error.exitCode = code;
        error.stderr = stderr;
        error.signal = signal;
        return finish(error);
      }
      finish(null, stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || '');
    });
  });
}
export async function downloadPlatformMedia(sock, m, value, kind, requestedSender) {
  const jid = m.key.remoteJid;
  const markFailed = () => markCommandFailure(m);
  const parsed = classifyPlatformMediaUrl(value);
  if (!parsed || parsed.platform === 'spotify' || !['audio', 'video'].includes(kind)) {
    markFailed();
    await sock.sendMessage(jid, { text: parsed?.platform === 'spotify'
      ? 'ℹ️ روابط Spotify متاحة للبحث عن معلومات المقطع فقط؛ لا أوفر استخراج ملفات من خدمة بث محمية.'
      : '❌ الرابط غير مدعوم. أرسل رابطًا عامًا من YouTube أو TikTok أو Instagram أو Facebook أو X أو SoundCloud.' }, { quoted: m });
    return true;
  }
  if (activeSearches.has(jid)) {
    await sock.sendMessage(jid, { text: '⏳ توجد عملية وسائط جارية في هذه المحادثة. انتظر انتهائها أو استخدم .إلغاء التحميل.' }, { quoted: m });
    return true;
  }
  const last = cooldowns.get(jid) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    markFailed();
    await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل بدء تنزيل آخر.' }, { quoted: m });
    return true;
  }
  cooldowns.set(jid, Date.now());
  const job = { cancelled: false, cancel: null };
  activeSearches.set(jid, job);
  let directory;
  try {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-platform-'));
    await resolvePublicMediaAddresses(parsed.url.hostname);
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    const sender = requestedSender || platformSender(m, jid);
    const quality = getDB().users?.[sender]?.downloadQuality || 'auto';
    await sock.sendMessage(jid, { text: '📥 جاري تجهيز ' + (kind === 'audio' ? 'الصوت' : 'الفيديو') + ' من ' + parsed.platform + ' بالجودة ' + quality + '...' }, { quoted: m });
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    const download = await runPlatformEngines(parsed, kind, quality, directory, job);
    const selectedPath = download.path;
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    const stat = await fs.stat(selectedPath);
    if (stat.size <= 0) throw new Error('PLATFORM_OUTPUT_MISSING');
    if (stat.size > 40 * 1024 * 1024) throw new Error('MEDIA_TOO_LARGE');
    const sourceBuffer = await fs.readFile(selectedPath);
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    const finalBuffer = kind === 'audio' ? await toWhatsAppMp3(sourceBuffer) : await toWhatsAppMp4(sourceBuffer);
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    if (!finalBuffer.length || finalBuffer.length > MAX_BYTES[kind]) throw new Error(kind === 'audio' ? 'CONVERTED_AUDIO_TOO_LARGE' : 'CONVERTED_VIDEO_TOO_LARGE');
    const mime = kind === 'audio' ? 'audio/mpeg' : 'video/mp4';
    if (!hasExpectedMediaSignature(finalBuffer, kind, mime)) throw new Error('MEDIA_SIGNATURE_MISMATCH');
    const caption = '📎 المصدر: ' + parsed.platform + '\n⚙️ المحرك: ' + download.engine + '\n⚙️ الجودة: ' + quality + '\n⚖️ استخدم الملف فقط إذا كان لديك حق تنزيله وإعادة استخدامه.';
    if (kind === 'audio') await sock.sendMessage(jid, { audio: finalBuffer, mimetype: mime, ptt: false }, { quoted: m });
    else await sock.sendMessage(jid, { video: finalBuffer, mimetype: mime, caption }, { quoted: m });
    if (kind === 'audio') await sock.sendMessage(jid, { text: caption }, { quoted: m });
  } catch (error) {
    markFailed();
    if (job.cancelled || error?.message === 'MEDIA_CANCELLED') {
      await sock.sendMessage(jid, { text: '⏹️ تم إلغاء تنزيل الوسائط.' }, { quoted: m });
    } else if (error?.code === 'ENOENT') {
      await sock.sendMessage(jid, { text: '⚠️ محرك yt-dlp غير مثبت على الاستضافة. ثبّت yt-dlp واجعل الأمر متاحًا، أو اضبط YT_DLP_PATH لمساره.' }, { quoted: m });
    } else if (['MEDIA_TOO_LARGE', 'CONVERTED_AUDIO_TOO_LARGE', 'CONVERTED_VIDEO_TOO_LARGE'].includes(error?.message)) {
      await sock.sendMessage(jid, { text: '⚠️ الملف أكبر من حد واتساب بعد اختيار الجودة والتحويل. جرّب .جودة منخفضة أو مصدرًا آخر.' }, { quoted: m });
    } else if (error?.message === 'YOUTUBE_ACCESS_RESTRICTED') {
      await sock.sendMessage(jid, { text: '⚠️ YouTube رفض طلب الاستضافة وطلب التحقق من المستخدم. لا يمكن للبوت تجاوز هذا التحقق أو استخدام جلسات/ملفات تعريف شخصية. جرّب رابطًا عامًا آخر أو استخدم الملف الذي تتيحه المنصة للتنزيل.' }, { quoted: m });
    } else if (error?.message === 'FFMPEG_NOT_AVAILABLE') {
      await sock.sendMessage(jid, { text: '⚠️ أداة تحويل الوسائط FFmpeg غير متاحة على الاستضافة. ثبّت FFmpeg أو اضبط FFMPEG_PATH لمساره الصحيح، ثم أعد المحاولة.' }, { quoted: m });
    } else if (error?.message === 'PLATFORM_DOWNLOAD_TIMEOUT') {
      await sock.sendMessage(jid, { text: '⌛ انتهت مهلة التنزيل. جرّب جودة أقل أو رابطًا عامًا آخر.' }, { quoted: m });
    } else if (error?.message === 'ALL_MEDIA_ENGINES_FAILED') {
      const failed = (error.attempts || []).map(item => item.engine + ':' + item.code).join(' | ');
      console.warn('WABAM all media engines failed:', failed);
      await sock.sendMessage(jid, { text: '❌ فشلت محركات التحميل المتاحة لهذا الرابط. قد يكون السبب عطلًا مؤقتًا بالمصدر أو عدم توافق المحرك. جرّب لاحقًا أو رابطًا عامًا آخر.' }, { quoted: m });
    } else {
      console.warn('WABAM platform download failed:', error?.message || 'download failed', redactDownloaderLog(error?.stderr));
      await sock.sendMessage(jid, { text: '❌ تعذر تنزيل الوسائط. راجع حالة المحركات أو جرّب رابطًا عامًا آخر.' }, { quoted: m });
    }
  } finally {
    try { job.cancel?.(); } catch {}
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    if (activeSearches.get(jid) === job) activeSearches.delete(jid);
  }
  return true;
}

export async function sendDirectMediaLink(sock, m, value, expectedKind = 'any') {
  const jid = m.key.remoteJid;
  const input = String(value || '').trim();
  let currentUrl;
  try {
    if (input.length > 2048) throw new Error('MEDIA_URL_TOO_LONG');
    currentUrl = parseDownloadUrl(input);
    let response;
    for (let attempt = 0; attempt <= 3; attempt++) {
      response = await requestMediaResponse(currentUrl, MAX_BYTES.video);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!response.location) throw new Error('MEDIA_REDIRECT_WITHOUT_LOCATION');
        if (attempt === 3) throw new Error('MEDIA_TOO_MANY_REDIRECTS');
        currentUrl = parseDownloadUrl(new URL(response.location, currentUrl).href);
        continue;
      }
      break;
    }
    if (!response?.buffer?.length) throw new Error('MEDIA_EMPTY_RESPONSE');
    const contentType = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const kind = getDirectMediaKind(currentUrl.href, contentType);
    if (!kind) throw new Error('MEDIA_NOT_DIRECT_FILE');
    if (expectedKind !== 'any' && expectedKind !== kind) throw new Error('MEDIA_KIND_MISMATCH');
    if (response.buffer.length > MAX_BYTES[kind]) throw new Error('MEDIA_TOO_LARGE');
    await sock.sendMessage(jid, { text: '🔗 رابط الملف المباشر (' + kindLabel(kind) + '):\n' + currentUrl.href + '\n\n⚖️ استخدم الرابط فقط إذا كان لديك حق تنزيل الملف وإعادة استخدامه.' }, { quoted: m });
  } catch (error) {
    const message = error?.message;
    const text = message === 'MEDIA_NOT_DIRECT_FILE'
      ? '⚠️ الرابط يفتح صفحة ويب وليس ملف وسائط مباشرًا؛ لا يمكن تقديم رابط تنزيل مباشر منه.'
      : message === 'MEDIA_KIND_MISMATCH'
        ? '⚠️ نوع الملف لا يطابق الأمر الذي استخدمته.'
        : message === 'MEDIA_TOO_LARGE'
          ? '⚠️ الملف أكبر من الحد المسموح به.'
          : '❌ تعذر التحقق من رابط الملف. تأكد أنه رابط HTTPS مباشر ومتاح للعامة.';
    await sock.sendMessage(jid, { text }, { quoted: m });
  }
  return true;
}

export async function downloadDirectMediaUrl(sock, m, value, expectedKind = 'any') {
  const jid = m.key.remoteJid;
  const markFailed = () => markCommandFailure(m);
  const input = String(value || '').trim();
  if (input.length > 2048) {
    markFailed();
    await sock.sendMessage(jid, { text: '⚠️ الرابط طويل أكثر من اللازم.' }, { quoted: m });
    return true;
  }
  let currentUrl;
  try { currentUrl = parseDownloadUrl(input); }
  catch {
    markFailed();
    await sock.sendMessage(jid, { text: '❌ أرسل رابط HTTPS مباشرًا لملف وسائط، من دون بيانات دخول أو عنوان محلي.' }, { quoted: m });
    return true;
  }
  if (activeSearches.has(jid)) {
    await sock.sendMessage(jid, { text: '⏳ توجد عملية وسائط جارية في هذه المحادثة. انتظر انتهائها أو استخدم .إلغاء التحميل.' }, { quoted: m });
    return true;
  }
  const last = cooldowns.get(jid) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    markFailed();
    await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل تنزيل ملف آخر.' }, { quoted: m });
    return true;
  }
  cooldowns.set(jid, Date.now());
  const job = { cancelled: false };
  activeSearches.set(jid, job);
  try {
    await sock.sendMessage(jid, { text: '📥 بفحص رابط الملف المباشر والتأكد من نوعه وحجمه...' }, { quoted: m });
    let response;
    for (let attempt = 0; attempt <= 3; attempt++) {
      response = await requestMediaResponse(currentUrl, MAX_BYTES.video);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!response.location) throw new Error('MEDIA_REDIRECT_WITHOUT_LOCATION');
        if (attempt === 3) throw new Error('MEDIA_TOO_MANY_REDIRECTS');
        currentUrl = parseDownloadUrl(new URL(response.location, currentUrl).href);
        continue;
      }
      break;
    }
    if (job.cancelled) throw new Error('MEDIA_CANCELLED');
    if (!response?.buffer?.length) throw new Error('MEDIA_EMPTY_RESPONSE');
    const contentType = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const kind = getDirectMediaKind(currentUrl.href, contentType);
    if (!kind) throw new Error('MEDIA_NOT_DIRECT_FILE');
    const convertVideoToAudio = expectedKind === 'audio' && kind === 'video';
    if (expectedKind !== 'any' && expectedKind !== kind && !convertVideoToAudio) throw new Error('MEDIA_KIND_MISMATCH');
    if (response.buffer.length > MAX_BYTES[kind]) throw new Error('MEDIA_TOO_LARGE');
    const extensionMime = ({
      '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
      '.webm': 'video/webm', '.mkv': 'video/x-matroska',
      '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
      '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.wav': 'audio/wav', '.flac': 'audio/flac'
    })[path.extname(currentUrl.pathname).toLowerCase()] || '';
    const signatureMime = !contentType || contentType === 'application/octet-stream' ? extensionMime : contentType;
    if (!hasExpectedMediaSignature(response.buffer, kind, signatureMime)) throw new Error('MEDIA_SIGNATURE_MISMATCH');
    const filename = (() => {
      try { return decodeURIComponent(path.basename(currentUrl.pathname)).replace(/[\u0000-\u001f]/g, '').slice(0, 100) || 'وسائط مباشرة'; }
      catch { return 'وسائط مباشرة'; }
    })();
    const attribution = '📎 ' + filename + '\n📚 المصدر: رابط مباشر\n⚖️ تأكد أن لديك حق تنزيل الملف وإعادة استخدامه.';
    if (kind === 'image') {
      await sock.sendMessage(jid, { image: response.buffer, caption: attribution }, { quoted: m });
    } else if (kind === 'audio' || convertVideoToAudio) {
      const audioBuffer = await toWhatsAppMp3(response.buffer);
      if (job.cancelled) throw new Error('MEDIA_CANCELLED');
      await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
      await sock.sendMessage(jid, { text: attribution + (convertVideoToAudio ? '\n🎧 تم استخراج الصوت من ملف الفيديو.' : '') }, { quoted: m });
    } else {
      // Normalize codec/container for WhatsApp instead of trusting the source extension.
      const videoBuffer = await toWhatsAppMp4(response.buffer);
      if (job.cancelled) throw new Error('MEDIA_CANCELLED');
      await sock.sendMessage(jid, { video: videoBuffer, mimetype: 'video/mp4', caption: attribution }, { quoted: m });
    }
  } catch (error) {
    markFailed();
    if (job.cancelled || error?.message === 'MEDIA_CANCELLED') {
      await sock.sendMessage(jid, { text: '⏹️ تم إلغاء تنزيل الملف.' }, { quoted: m });
    } else if (error?.message === 'MEDIA_NOT_DIRECT_FILE') {
      await sock.sendMessage(jid, { text: '⚠️ الرابط يفتح صفحة منصة أو صفحة ويب، وليس ملف وسائط مباشرًا. أرسل رابط تنزيل مباشرًا توفره المنصة، أو استخدم .وسائط للبحث في المكتبات المفتوحة. لا يتم تجاوز قيود المنصات.' }, { quoted: m });
    } else if (error?.message === 'MEDIA_KIND_MISMATCH') {
      await sock.sendMessage(jid, { text: '⚠️ نوع الملف لا يطابق الأمر. استخدم أمر الصوت للصوت، والفيديو للفيديو، والصورة للصورة.' }, { quoted: m });
    } else if (['MEDIA_TOO_LARGE', 'CONVERTED_AUDIO_TOO_LARGE', 'CONVERTED_VIDEO_TOO_LARGE'].includes(error?.message)) {
      await sock.sendMessage(jid, { text: '⚠️ الملف بعد التحويل أكبر من الحد المسموح به للإرسال عبر واتساب. جرّب جودة أو مصدرًا أصغر.' }, { quoted: m });
    } else {
      console.warn('WABAM direct media download failed:', error?.message || 'download failed');
      await sock.sendMessage(jid, { text: '❌ تعذر تنزيل الرابط. تأكد أنه رابط HTTPS مباشر ومتاح للعامة، وأن نوع الملف مدعوم وحجمه ضمن الحد.' }, { quoted: m });
    }
  } finally {
    if (activeSearches.get(jid) === job) activeSearches.delete(jid);
  }
  return true;
}

function kindLabel(kind) {
  return ({ image: 'صورة', audio: 'صوت', video: 'فيديو', sticker: 'ملصق', pack: 'حزمة ملصقات', animatedPack: 'حزمة ملصقات متحركة' })[kind] || 'وسائط';
}
export function formatMediaAttribution(item) {
  return '📎 ' + stripSearchUrls(item?.title || 'وسائط مرخّصة').slice(0, 180) +
    (item?.creator ? '\n👤 المنشئ: ' + stripSearchUrls(item.creator).slice(0, 120) : '') +
    (item?.license ? '\n⚖️ الترخيص: ' + String(item.license).toUpperCase() : '') +
    '\n📚 المصدر: ' + stripSearchUrls(item?.source || 'مكتبة وسائط مرخّصة') +
    '\n🪪 راجع شروط الترخيص والإسناد قبل إعادة الاستخدام.';
}
export async function mediaSearchCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const markFailed = () => markCommandFailure(m);
  const trimmed = String(text || '').trim();
  const [command, ...rest] = trimmed.split(/\s+/);
  const aliases = { '.صوت': 'audio', '.ص': 'audio', '.فيديو': 'video', '.فديو': 'video', '.ف': 'video' };
  let kind = aliases[command];
  let query = rest.join(' ').trim();
  if (command === '.وسائط' || command === '.و') {
    const type = (rest.shift() || '').toLowerCase();
    kind = ({ 'صوت': 'audio', 'صوتي': 'audio', audio: 'audio',
      'فيديو': 'video', 'فديو': 'video', video: 'video',
      'صورة': 'image', 'صور': 'image', 'صوره': 'image', 'ملصق': 'sticker', 'حزمة': 'pack', 'متحركة': 'animatedPack', image: 'image' })[type];
    query = rest.join(' ').trim();
    if (!kind) {
      markFailed();
      await sock.sendMessage(jid, { text: '📎 حدد نوع الوسائط أولًا:\n.وسائط صوت اسم المقطع\n.وسائط فيديو وصف الفيديو\n.وسائط صورة وصف الصورة\nالاختصار: .و' }, { quoted: m });
      return true;
    }
  } else if (!kind) return false;
  let requested = 5;
  if (kind === 'animatedPack' || kind === 'pack') {
    const match = query.match(/^(\d+)\s+(.+)$/);
    if (!match || Number(match[1]) < 1 || Number(match[1]) > 60) { await sock.sendMessage(jid, {text:'اكتب العدد من 1 لـ 60 وبعده اسم الحزمة.'}, {quoted:m}); return true; }
    requested = Number(match[1]); query = match[2].trim();
  }
  if (query.length < 2) {
    markFailed();
    await sock.sendMessage(jid, { text: '🔎 اكتب اسم أو وصف ما تبحث عنه بعد الأمر. مثال: ' + command + ' أصوات الطبيعة' }, { quoted: m });
    return true;
  }
  if (query.length > 140) {
    markFailed();
    await sock.sendMessage(jid, { text: '⚠️ اجعل عبارة البحث أقل من 140 حرفًا.' }, { quoted: m });
    return true;
  }
  if (restrictedQuery.test(query)) {
    markFailed();
    await sock.sendMessage(jid, { text: '⛔ لا أستطيع البحث عن هذا النوع من المحتوى.' }, { quoted: m });
    return true;
  }
  if (activeSearches.has(jid)) {
    await sock.sendMessage(jid, { text: '⏳ توجد عملية وسائط جارية في هذه المحادثة. انتظر انتهائها أو استخدم .إلغاء التحميل.' }, { quoted: m });
    return true;
  }
  const last = cooldowns.get(jid) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    markFailed();
    await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل البحث عن وسائط أخرى.' }, { quoted: m });
    return true;
  }
  cooldowns.set(jid, Date.now());
  const job = { cancelled: false };
  activeSearches.set(jid, job);
  await sock.sendMessage(jid, { text: '🔎 أبحث عن ' + kindLabel(kind) + ' مناسبة: ' + query }, { quoted: m });
  try {
    const results = await searchMediaProviders(query, kind === 'animatedPack' ? 'video' : (kind === 'sticker' || kind === 'pack') ? 'image' : kind);
    if (job.cancelled) { markFailed(); activeSearches.delete(jid); await sock.sendMessage(jid, { text: '⏹️ تم إلغاء البحث قبل تنزيل الملف.' }, { quoted: m }); return true; }
    if (!results.length) {
      markFailed();
      activeSearches.delete(jid);
      await sock.sendMessage(jid, { text: 'لم أعثر على ملف مناسب قابل للإرسال من المصادر المتاحة. جرّب وصفًا أوضح، أو أعد المحاولة لاحقًا.' }, { quoted: m });
      return true;
    }
    let sent = false;
    let lastError;
    const sender = m.key.participantPn || m.key.participantAlt || m.key.participant || m.key.remoteJidAlt || jid;
    const quality = getDB().users?.[sender]?.downloadQuality || 'auto';
    const ordered = [...results].sort((a, b) => quality === 'high' ? b.size - a.size : quality === 'low' ? a.size - b.size : 0);
    let packCount = 0;
    const packCredits = [];
    for (const item of ordered.slice(0, (kind === 'animatedPack' || kind === 'pack') ? ordered.length : 5)) {
      if (job.cancelled) { markFailed(); activeSearches.delete(jid); await sock.sendMessage(jid, { text: '⏹️ تم إلغاء البحث/التحميل.' }, { quoted: m }); return true; }
      try {
        const buffer = await downloadMedia(item, kind === 'animatedPack' ? 'video' : (kind === 'sticker' || kind === 'pack') ? 'image' : kind);
        if (job.cancelled) { markFailed(); activeSearches.delete(jid); await sock.sendMessage(jid, { text: '⏹️ تم إلغاء العملية قبل إرسال الملف.' }, { quoted: m }); return true; }
        const attribution = '📎 ' + stripSearchUrls(item.title).slice(0, 180) + (item.creator ? '\n👤 المنشئ: ' + stripSearchUrls(item.creator).slice(0, 120) : '') + (item.license ? '\n⚖️ الترخيص: ' + item.license.toUpperCase() : '') + '\n📚 المصدر: ' + (()=>{try{return new URL(item.pageUrl).hostname.replace(/^www\./,'')}catch{return 'مكتبة وسائط مفتوحة'}})() + '\n🪪 راجع اسم المصدر لمعرفة شروط الترخيص والإسناد.';
        if (kind === 'animatedPack') {
          const sticker = await toAnimatedSticker(buffer);
          await sock.sendMessage(jid, {sticker, isAnimated:true}, {quoted:m});
          // Attribution is collected once per pack below.
        } else if (kind === 'sticker' || kind === 'pack') {
          const sticker = await sharp(buffer).rotate().resize(512, 512, {fit:'contain', background:{r:0,g:0,b:0,alpha:0}}).webp({quality:75}).toBuffer();
          if(sticker.length > 500*1024) throw new Error('STICKER_TOO_LARGE');
          await sock.sendMessage(jid, {sticker}, {quoted:m});
          await sock.sendMessage(jid, {text:attribution}, {quoted:m});
        } else if (kind === 'image') await sock.sendMessage(jid, { image: buffer, caption: attribution }, { quoted: m });
        else if (kind === 'audio') {
          const audioBuffer = await toWhatsAppMp3(buffer);
          const cover = getDB().users?.[sender]?.audioCover;
          if (cover) await sock.sendMessage(jid, {image:Buffer.from(cover,'base64')}, {quoted:m}).catch(() => {});
          await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/mpeg', ptt: false }, { quoted: m });
          await sock.sendMessage(jid, { text: attribution }, { quoted: m });
        } else {
          // Normalize codec/container for WhatsApp instead of trusting the source extension.
          const videoBuffer = await toWhatsAppMp4(buffer);
          await sock.sendMessage(jid, { video: videoBuffer, mimetype: 'video/mp4', caption: attribution }, { quoted: m });
        }
        sent = true;
        if (kind === 'pack' || kind === 'animatedPack') { packCredits.push(attribution); packCount++; if (packCount >= requested) break; continue; }
        break;
      } catch (error) {
        lastError = error;
        console.warn('WABAM media candidate skipped:', item.source || 'media provider', error?.message || 'send failed');
      }
    }
    activeSearches.delete(jid);
    if ((kind === 'pack' || kind === 'animatedPack') && sent) await sock.sendMessage(jid, {text:'_⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_\n🌀 الحزمة: '+query+'\nاتبعث '+packCount+' من '+requested+' ملصق.\n\n'+packCredits.join('\n\n')}, {quoted:m});
    if (!sent) {
      markFailed();
      console.error('WABAM media search could not send a result:', lastError?.name || 'send failed');
      const tooLarge = ['MEDIA_TOO_LARGE', 'CONVERTED_AUDIO_TOO_LARGE', 'CONVERTED_VIDEO_TOO_LARGE'].includes(lastError?.message);
      await sock.sendMessage(jid, { text: tooLarge
        ? '⚠️ الملف أكبر من الحد المسموح به للإرسال عبر واتساب. جرّب جودة أو مصدرًا أصغر.'
        : lastError?.message === 'FFMPEG_NOT_AVAILABLE'
          ? '⚠️ بعض النتائج تحتاج FFmpeg للتحويل، لكنه غير متاح على الاستضافة. ثبّت FFmpeg أو اضبط FFMPEG_PATH؛ ويمكن إرسال ملفات MP3 وMP4 المتوافقة مباشرة دون تحويل.'
          : 'وجدت نتائج، لكن لم أتمكن من إرسالها بصيغة واتساب المدعومة. جرّب عبارة بحث أخرى.' }, { quoted: m });
    }
  } catch (error) {
    markFailed();
    activeSearches.delete(jid);
    console.error('WABAM media search:', error?.name || 'request failed');
    await sock.sendMessage(jid, { text: '❌ تعذر البحث في مكتبة الوسائط الآن. حاول مرة أخرى لاحقًا.' }, { quoted: m });
  }
  return true;
}
