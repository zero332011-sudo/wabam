import { downloadMediaMessage } from 'baileys';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import sharp from 'sharp';
import { getDB, saveDB } from '../database/db.js';

const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'ptvMessage', 'stickerMessage'];
const WRAPPERS = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage'];

function unwrapMessage(message) {
  let current = message || {};
  for (let i = 0; i < 8; i++) {
    const wrapper = WRAPPERS.find(key => current[key]?.message);
    if (!wrapper) break;
    current = current[wrapper].message;
  }
  return current;
}

function getMedia(message) {
  const unwrapped = unwrapMessage(message);
  for (const key of MEDIA_TYPES) {
    if (unwrapped[key]) {
      const value = unwrapped[key];
      let kind = key.replace('Message', '');
      if (key === 'documentMessage') {
        const mime = String(value.mimetype || '').toLowerCase();
        if (mime.startsWith('image/')) kind = 'image';
        else if (mime.startsWith('video/')) kind = 'video';
        else if (mime.startsWith('audio/')) kind = 'audio';
      }
      return { kind, value, messageType: key };
    }
  }
  return null;
}

function getContextInfo(message) {
  const unwrapped = unwrapMessage(message);
  for (const key of [
    'extendedTextMessage', 'imageMessage', 'videoMessage',
    'documentMessage', 'audioMessage', 'stickerMessage'
  ]) {
    if (unwrapped[key]?.contextInfo) return unwrapped[key].contextInfo;
  }
  return null;
}

function extensionFor(kind, mimetype = '') {
  const mime = String(mimetype).toLowerCase();
  if (mime.includes('jpeg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('mpeg')) return 'mp3';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('wav') || mime.includes('wave')) return 'wav';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('m4a')) return 'm4a';
  if (mime.includes('pdf')) return 'pdf';
  if (kind === 'image') return 'jpg';
  if (kind === 'video' || kind === 'ptv') return 'mp4';
  return 'bin';
}

const cacheKey = (jid, id) => String(jid) + ':' + String(id);

function cacheDirectory() {
  const root = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
  return path.resolve(process.env.MEDIA_CACHE_DIR || path.join(root, 'media-cache'));
}

export async function sendPayload(sock, jid, record, buffer) {
  const caption = record.caption || '';
  if (record.kind === 'image') return sock.sendMessage(jid, { image: buffer, caption });
  if (record.kind === 'video' || record.kind === 'ptv') return sock.sendMessage(jid, { video: buffer, caption });
  if (record.kind === 'audio') return sock.sendMessage(jid, { audio: buffer, mimetype: record.mimetype || 'audio/ogg; codecs=opus', ptt: !!record.ptt });
  if (record.kind === 'sticker') return sock.sendMessage(jid, { sticker: buffer });
  if (record.kind === 'document') return sock.sendMessage(jid, { document: buffer, fileName: record.fileName || 'file', mimetype: record.mimetype || 'application/octet-stream', caption });
  return false;
}

// Save each media message immediately, while its temporary WhatsApp media key is valid.
export async function cacheIncomingMedia(sock, message) {
  const jid = message?.key?.remoteJid;
  const id = message?.key?.id;
  const found = getMedia(message?.message);
  if (!jid || !id || !found) return false;

  const key = cacheKey(jid, id);
  const db = getDB();
  db.mediaCache ||= {};
  if (db.mediaCache[key]?.filePath) {
    try {
      await fs.access(db.mediaCache[key].filePath);
      return true;
    } catch {
      // The database entry may outlive a temporary container file; rebuild it now.
      delete db.mediaCache[key];
    }
  }

  try {
    const downloaded = await downloadMediaMessage(message, 'buffer', {}, {
      logger: sock.logger || console,
      reuploadRequest: sock.updateMediaMessage
    });
    const buffer = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
    const dir = cacheDirectory();
    await fs.mkdir(dir, { recursive: true });
    const hash = createHash('sha256').update(key).digest('hex');
    const filePath = path.join(dir, hash + '.' + extensionFor(found.kind, found.value.mimetype));
    await fs.writeFile(filePath + '.tmp', buffer);
    await fs.rename(filePath + '.tmp', filePath);

    const createdAt = Date.now();
    db.mediaCache[key] = {
      filePath,
      kind: found.kind,
      caption: found.value.caption || '',
      mimetype: found.value.mimetype || '',
      fileName: found.value.fileName || '',
      ptt: !!found.value.ptt,
      createdAt
    };

    const entries = Object.entries(db.mediaCache).sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
    while (entries.length > 500) {
      const [oldKey, oldRecord] = entries.shift();
      delete db.mediaCache[oldKey];
      if (oldRecord?.filePath) await fs.unlink(oldRecord.filePath).catch(() => {});
    }
    saveDB(db);
    return true;
  } catch (error) {
    console.error('Media cache:', error?.message || error);
    return false;
  }
}

export async function showMedia(sock, message) {
  const jid = message.key.remoteJid;
  const ctx = getContextInfo(message.message);
  if (!ctx?.quotedMessage || !ctx?.stanzaId) {
    await sock.sendMessage(jid, { text: '📎 رد على صورة أو فيديو أو ملف بالأمر .عرض.' });
    return true;
  }

  const cached = getDB().mediaCache?.[cacheKey(jid, ctx.stanzaId)];
  if (cached?.filePath) {
    try {
      const buffer = await fs.readFile(cached.filePath);
      await sendPayload(sock, jid, cached, buffer);
      return true;
    } catch (error) {
      console.error('Cached media read:', error?.message || error);
    }
  }

  // Try the old download route for messages received before caching was enabled.
  const quoted = {
    key: {
      remoteJid: jid,
      id: ctx.stanzaId,
      participant: ctx.participant || ctx.participantPn || ctx.participantAlt || message.key.participant,
      fromMe: !!ctx.fromMe
    },
    message: ctx.quotedMessage,
    messageTimestamp: message.messageTimestamp
  };
  try {
    const buffer = await downloadMediaMessage(quoted, 'buffer', {}, {
      logger: sock.logger || console,
      reuploadRequest: sock.updateMediaMessage
    });
    const found = getMedia(ctx.quotedMessage);
    if (!found) {
      await sock.sendMessage(jid, { text: '⚠️ نوع الوسائط ده مش مدعوم في .عرض.' });
      return true;
    }
    const record = {
      kind: found.kind,
      caption: found.value.caption || '',
      mimetype: found.value.mimetype || '',
      fileName: found.value.fileName || '',
      ptt: !!found.value.ptt
    };
    // Save a successful fallback download for future .عرض requests.
    try {
      const dir = cacheDirectory();
      await fs.mkdir(dir, { recursive: true });
      const hash = createHash('sha256').update(cacheKey(jid, ctx.stanzaId)).digest('hex');
      const filePath = path.join(dir, hash + '.' + extensionFor(record.kind, record.mimetype));
      await fs.writeFile(filePath + '.tmp', buffer);
      await fs.rename(filePath + '.tmp', filePath);
      const db = getDB();
      db.mediaCache ||= {};
      db.mediaCache[cacheKey(jid, ctx.stanzaId)] = { ...record, filePath, createdAt: Date.now() };
      saveDB(db);
    } catch (cacheError) {
      console.error('Persist quoted media:', cacheError?.message || cacheError);
    }
    await sendPayload(sock, jid, record, buffer);
    return true;
  } catch (error) {
    console.error('Show media:', error?.message || error);
    await sock.sendMessage(jid, { text: '❌ الوسائط دي وصلت قبل تفعيل الحفظ أو لم تعد متاحة. الوسائط الجديدة هتتحفظ تلقائيًا.' });
    return true;
  }
}


const execFileAsync = promisify(execFile);

async function encodeAudioToOgg(inputPath, outputPath) {
  await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-i', inputPath, '-vn', '-t', '60', '-c:a', 'libopus',
    '-b:a', '48k', '-ac', '1', '-f', 'ogg', outputPath
  ], { timeout: 45000, maxBuffer: 1024 * 1024 });
  return fs.readFile(outputPath);
}

async function createAudioWaveSticker(inputPath, outputPath) {
  const waveformPath = path.join(path.dirname(outputPath), 'waveform.png');
  await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-t', '60', '-i', inputPath,
    '-filter_complex', '[0:a:0]aformat=channel_layouts=mono,showwavespic=s=480x220:colors=0x52e0b0:scale=sqrt[w];color=c=0x111827:s=512x512:d=1[bg];[bg][w]overlay=16:146,format=rgba[v]',
    '-map', '[v]', '-frames:v', '1', '-vcodec', 'png', waveformPath
  ], { timeout: 45000, maxBuffer: 1024 * 1024 });
  const label = Buffer.from('<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="24" y="26" width="464" height="92" rx="28" fill="#1f2937"/><circle cx="82" cy="72" r="22" fill="#52e0b0"/><path d="M77 60v24l20-12z" fill="#111827"/><text x="121" y="82" fill="#f9fafb" font-size="27" font-family="sans-serif">صوت واتساب</text></svg>');
  const sticker = await sharp(await fs.readFile(waveformPath))
    .composite([{ input: label, top: 0, left: 0 }])
    .webp({ quality: 82, effort: 5 }).toBuffer();
  if (sticker.length > 500 * 1024) throw new Error('AUDIO_STICKER_TOO_LARGE');
  return sticker;
}

export async function createAudioStickerAssets(input, directory) {
  if (!Buffer.isBuffer(input) || !input.length || !directory) throw new TypeError('audio buffer and temporary directory are required');
  const inputPath = path.join(directory, 'source-audio');
  const stickerPath = path.join(directory, 'sticker.webp');
  const audioPath = path.join(directory, 'audio.ogg');
  await fs.writeFile(inputPath, input);
  const sticker = await createAudioWaveSticker(inputPath, stickerPath);
  const audio = await encodeAudioToOgg(inputPath, audioPath);
  return { sticker, audio };
}

export async function createAudioFromVideoAsset(input, directory) {
  if (!Buffer.isBuffer(input) || !input.length || !directory) throw new TypeError('video buffer and temporary directory are required');
  const inputPath = path.join(directory, 'source-video');
  const outputPath = path.join(directory, 'extracted-audio.ogg');
  await fs.writeFile(inputPath, input);
  await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
    '-y', '-i', inputPath, '-vn', '-sn', '-dn', '-map', '0:a:0', '-t', '600',
    '-c:a', 'libopus', '-b:a', '64k', '-ac', '1', '-f', 'ogg', outputPath
  ], { timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
  return fs.readFile(outputPath);
}

export async function extractAudioFromVideo(sock, message) {
  const jid = message?.key?.remoteJid;
  const context = getContextInfo(message?.message);
  const found = getMedia(context?.quotedMessage);
  if (!jid || !context?.quotedMessage || !context?.stanzaId || !found || !['video', 'ptv'].includes(found.kind)) {
    await sock.sendMessage(jid, { text: '🎧 رد على فيديو بالأمر .استخراج_صوت أو .صوت_الفيديو لاستخراج مساره الصوتي.' });
    return true;
  }

  let directory;
  try {
    const cached = getDB().mediaCache?.[cacheKey(jid, context.stanzaId)];
    let input;
    if (['video', 'ptv'].includes(cached?.kind) && cached.filePath) {
      try { input = await fs.readFile(cached.filePath); } catch {}
    }
    if (!input) {
      const quoted = {
        key: {
          remoteJid: jid,
          id: context.stanzaId,
          participant: context.participant || context.participantPn || context.participantAlt || message.key.participant,
          fromMe: !!context.fromMe
        },
        message: context.quotedMessage,
        messageTimestamp: message.messageTimestamp
      };
      const downloaded = await downloadMediaMessage(quoted, 'buffer', {}, {
        logger: sock.logger || console,
        reuploadRequest: sock.updateMediaMessage
      });
      input = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
    }
    if (!input.length || input.length > 100 * 1024 * 1024) {
      await sock.sendMessage(jid, { text: '⚠️ حجم الفيديو كبير جدًا؛ الحد المدعوم لاستخراج الصوت 100 ميجابايت.' });
      return true;
    }
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-video-audio-'));
    const audio = await createAudioFromVideoAsset(input, directory);
    if (!audio.length) throw new Error('EMPTY_AUDIO_OUTPUT');
    await sock.sendMessage(jid, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: false });
  } catch (error) {
    console.error('Extract audio from video:', error?.message || error);
    const reason = String(error?.message || error);
    const messageText = error?.code === 'ENOENT'
      ? '❌ استخراج الصوت غير متاح لأن FFmpeg غير مثبت على الاستضافة.'
      : /matches no streams|does not contain any stream|Output file #0 does not contain any stream|EMPTY_AUDIO_OUTPUT/i.test(reason)
        ? '⚠️ الفيديو لا يحتوي على مسار صوتي قابل للاستخراج.'
        : '❌ تعذر استخراج الصوت من الفيديو. جرّب فيديو آخر بصيغة مدعومة.';
    await sock.sendMessage(jid, { text: messageText });
  } finally {
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
  return true;
}

export async function createVideoStickerAsset(input, directory) {
  if (!Buffer.isBuffer(input) || !input.length || !directory) throw new TypeError('video buffer and temporary directory are required');
  const inputPath = path.join(directory, 'source-video');
  const outputPath = path.join(directory, 'sticker.webp');
  await fs.writeFile(inputPath, input);
  // WebP stickers must stay below WhatsApp's 500 KiB limit. Retry with fewer
  // frames and stronger lossy compression rather than failing after one encode.
  const profiles = [
    { fps: 15, quality: 58 },
    { fps: 12, quality: 48 },
    { fps: 10, quality: 38 },
    { fps: 8, quality: 30 },
    { fps: 6, quality: 22 },
    { fps: 5, quality: 16 }
  ];
  let lastError = null;
  for (const profile of profiles) {
    await fs.rm(outputPath, { force: true }).catch(() => {});
    try {
      await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
        '-y', '-i', inputPath, '-t', '6', '-an', '-sn', '-dn',
        '-vf', `fps=${profile.fps},scale=512:512:force_original_aspect_ratio=decrease:flags=lanczos,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
        '-frames:v', String(profile.fps * 6), '-vcodec', 'libwebp', '-lossless', '0',
        '-compression_level', '6', '-q:v', String(profile.quality), '-loop', '0', '-preset', 'default',
        outputPath
      ], { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 });
      const sticker = await fs.readFile(outputPath);
      if (sticker.length >= 12 && sticker.toString('ascii', 0, 4) === 'RIFF' && sticker.toString('ascii', 8, 12) === 'WEBP' && sticker.length <= 500 * 1024) {
        return sticker;
      }
      lastError = new Error(sticker.length > 500 * 1024 ? 'STICKER_TOO_LARGE' : 'INVALID_WEBP_OUTPUT');
    } catch (error) {
      throw error;
    }
  }
  if (lastError?.message === 'STICKER_TOO_LARGE') throw lastError;
  throw lastError || new Error('VIDEO_STICKER_ENCODE_FAILED');
}

// صيغة ملصقات واتساب لا تحمل صوتًا؛ عند إدخال صوت نرسل موجة مرئية كملصق والصوت كرسالة منفصلة.
export function parseStickerTimeRange(value) {
  const normalized = String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const match = normalized.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:-|–|—|إلى|الى)\s*(\d+(?:\.\d+)?)(?=\s|$)/u);
  if (!match) return null;
  const start = Number(match[1]), end = Number(match[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 6) {
    return { error: '⚠️ حدد مقطعًا صحيحًا لا يتجاوز 6 ثوانٍ، مثل: .ملصق 10-16 (بالثواني).' };
  }
  return { start, duration: end - start };
}

export async function createVideoSticker(sock, message, commandText = '') {
  const jid = message?.key?.remoteJid;
  const ctx = getContextInfo(message?.message);
  const quotedMessage = ctx?.quotedMessage || message?.message;
  const found = getMedia(quotedMessage);
  const timeRange = parseStickerTimeRange(commandText);
  if (timeRange?.error) {
    await sock.sendMessage(jid, { text: timeRange.error }, { quoted: message });
    return true;
  }
  const isDirectMedia = !ctx?.quotedMessage && Boolean(getMedia(message?.message));
  if (!jid || !found || (!isDirectMedia && (!ctx?.quotedMessage || !ctx?.stanzaId))) {
    await sock.sendMessage(jid, { text: '🖼️ استخدم .ملصق بهذه الطرق:\n• رد على صورة أو فيديو أو ملصق أو صوت.\n• أرسل .ملصق في وصف الوسيط نفسه.\n• لاختيار مقطع فيديو: .ملصق 10-16 (بالثواني، بحد أقصى 6 ثوانٍ).\n• للصوت: سأرسل ملصق موجة مرئيًا ثم الصوت كرسالة منفصلة؛ واتساب لا يدعم صوتًا داخل ملف الملصق.' });
    return true;
  }
  if (!['image', 'video', 'ptv', 'sticker', 'audio'].includes(found.kind)) {
    await sock.sendMessage(jid, { text: '⚠️ النوع غير مدعوم. استخدم صورة أو فيديو أو ملصق أو صوت.' });
    return true;
  }
  const quoted = isDirectMedia ? message : {
    key: {
      remoteJid: jid,
      id: ctx.stanzaId,
      participant: ctx.participant || ctx.participantPn || ctx.participantAlt || message.key.participant,
      fromMe: !!ctx.fromMe
    },
    message: ctx.quotedMessage,
    messageTimestamp: message.messageTimestamp
  };
  let directory;
  try {
    const downloaded = await downloadMediaMessage(quoted, 'buffer', {}, {
      logger: sock.logger || console,
      reuploadRequest: sock.updateMediaMessage
    });
    const input = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
    if (!input.length || input.length > 80 * 1024 * 1024) {
      await sock.sendMessage(jid, { text: '⚠️ حجم الوسائط كبير جدًا. الحد الأقصى 80 ميجابايت. سيُقص الفيديو إلى أول 6 ثوانٍ قبل ضغطه.' });
      return true;
    }
    if (found.kind === 'sticker') {
      if (input.length > 500 * 1024) {
        await sock.sendMessage(jid, { text: '⚠️ الملصق الوارد أكبر من الحد المدعوم (500 كيلوبايت).' });
        return true;
      }
      await sock.sendMessage(jid, { sticker: input });
      return true;
    }
    if (found.kind === 'image') {
      let sticker = await sharp(input).rotate().resize(512, 512, {
        fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }
      }).webp({ quality: 82, effort: 5 }).toBuffer();
      if (sticker.length > 500 * 1024) {
        sticker = await sharp(input).rotate().resize(512, 512, {
          fit: 'inside', withoutEnlargement: true
        }).webp({ quality: 58, effort: 6 }).toBuffer();
      }
      if (sticker.length > 500 * 1024) {
        await sock.sendMessage(jid, { text: '⚠️ الصورة كبيرة أو معقدة جدًا لإنشاء ملصق مناسب. جرّب صورة أخرى.' });
        return true;
      }
      await sock.sendMessage(jid, { sticker });
      return true;
    }
    if (found.kind === 'audio') {
      directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-audio-sticker-'));
      const { sticker, audio } = await createAudioStickerAssets(input, directory);
      await sock.sendMessage(jid, { sticker });
      await sock.sendMessage(jid, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true });
      return true;
    }
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-sticker-'));
    const inputPath = path.join(directory, 'source.mp4');
    const outputPath = path.join(directory, 'sticker.webp');
    await fs.writeFile(inputPath, input);
    const clipStart = timeRange?.start || 0;
    const clipDuration = timeRange?.duration || 6;
    let sticker = null;
    const profiles = [
      { fps: 15, size: 512, quality: 55 },
      { fps: 12, size: 448, quality: 48 },
      { fps: 10, size: 384, quality: 42 },
      { fps: 8, size: 320, quality: 35 }
    ];
    for (const profile of profiles) {
      await fs.rm(outputPath, { force: true }).catch(() => {});
      const ffmpegArgs = ['-y'];
      if (clipStart > 0) ffmpegArgs.push('-ss', String(clipStart));
      ffmpegArgs.push('-i', inputPath, '-t', String(clipDuration), '-an',
        '-vf', 'fps=' + profile.fps + ',scale=' + profile.size + ':' + profile.size + ':force_original_aspect_ratio=decrease:flags=lanczos,pad=' + profile.size + ':' + profile.size + ':(ow-iw)/2:(oh-ih)/2:color=0x00000000,format=yuva420p',
        '-vcodec', 'libwebp', '-lossless', '0', '-q:v', String(profile.quality), '-loop', '0',
        '-preset', 'default', '-an', outputPath);
      await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', ffmpegArgs, { timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
      sticker = await fs.readFile(outputPath);
      if (sticker.length <= 500 * 1024) break;
    }
    if (!sticker || sticker.length > 500 * 1024) {
      await sock.sendMessage(jid, { text: '⚠️ تعذر ضغط الفيديو إلى حجم ملصق مناسب. جرّب فيديو أقصر.' });
      return true;
    }
    await sock.sendMessage(jid, { sticker });
    // WhatsApp stickers cannot contain audio; send the video's audio separately when available.
    const audioPath = path.join(directory, 'audio.ogg');
    try {
      await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
        '-y', '-i', inputPath, '-vn', '-t', '6', '-c:a', 'libopus',
        '-b:a', '64k', '-ac', '1', audioPath
      ], { timeout: 30000, maxBuffer: 1024 * 1024 });
      const audio = await fs.readFile(audioPath);
      if (audio.length) await sock.sendMessage(jid, { audio, mimetype: 'audio/ogg; codecs=opus', ptt: true });
    } catch {
      // Videos without an audio stream still produce a valid animated sticker.
    }
    return true;
  } catch (error) {
    console.error('Media sticker:', error?.stack || error?.message || error);
    const missing = error?.code === 'ENOENT';
    await sock.sendMessage(jid, { text: missing
      ? '❌ تحويل الفيديو غير متاح على الاستضافة حاليًا لأن FFmpeg غير مثبت.'
      : '❌ تعذر تحويل الوسائط إلى ملصق. جرّب صورة أو فيديو أقصر بصيغة مدعومة.' });
    return true;
  } finally {
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
