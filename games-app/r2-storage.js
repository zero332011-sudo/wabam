import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import crypto from 'node:crypto';

const imageTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
]);

function r2Config() {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = String(process.env.R2_BUCKET || '').trim();
  const publicUrl = String(process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    throw Object.assign(new Error('تخزين الصور السحابي غير مُعد بعد. أضف إعدادات Cloudflare R2 إلى متغيرات الاستضافة.'), { status: 503 });
  }
  let parsed;
  try { parsed = new URL(publicUrl); } catch {}
  if (!parsed || parsed.protocol !== 'https:') {
    throw Object.assign(new Error('رابط R2_PUBLIC_URL يجب أن يكون رابط HTTPS صالحًا.'), { status: 503 });
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

let cachedClient;
let cachedEndpoint;
function clientFor(config) {
  const endpoint = 'https://' + config.accountId + '.r2.cloudflarestorage.com';
  if (!cachedClient || cachedEndpoint !== endpoint) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
    });
    cachedEndpoint = endpoint;
  }
  return cachedClient;
}

function readImageBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = error => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    req.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        req.resume();
        fail(Object.assign(new Error('حجم الصورة يتجاوز 12 ميجابايت.'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      if (!size) return fail(Object.assign(new Error('ملف الصورة فارغ.'), { status: 400 }));
      settled = true;
      resolve(Buffer.concat(chunks, size));
    });
    req.on('error', fail);
  });
}

export async function uploadImageToR2(req) {
  const config = r2Config();
  const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const extension = imageTypes.get(mime);
  if (!extension) throw Object.assign(new Error('يدعم تخزين الصور JPEG وPNG وWebP فقط.'), { status: 415 });

  const body = await readImageBody(req, 12 * 1024 * 1024);
  const key = 'anime-images/' + crypto.randomUUID() + extension;
  await clientFor(config).send(new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    Body: body,
    ContentType: mime,
    ContentLength: body.length,
    CacheControl: 'public, max-age=31536000, immutable'
  }));

  return { key, size: body.length, mime, url: config.publicUrl + '/' + key };
}
