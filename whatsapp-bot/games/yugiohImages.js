// واتساب لا يحمّل صور الإنترنت داخل اللوحة، لذلك ينزّلها البوت ويصغرها ويضمّنها.
import sharp from 'sharp';

const cache = new Map();

async function thumbnail(id, fetchImpl) {
  if (cache.has(id)) return cache.get(id);
  try {
    const response = await fetchImpl(`https://images.ygoprodeck.com/images/cards_small/${id}.jpg`, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const small = await sharp(Buffer.from(await response.arrayBuffer())).resize({ width: 96 }).jpeg({ quality: 62 }).toBuffer();
    const uri = 'data:image/jpeg;base64,' + small.toString('base64');
    cache.set(id, uri);
    return uri;
  } catch {
    return null;
  }
}

export async function embedYugiohImages(html, fetchImpl = fetch) {
  // أرقام الكروت في ملف اللعبة: ['الاسم',الرقم,... أو image:الرقم
  const ids = [...new Set([...html.matchAll(/(?:['"],|image:)(\d{6,8})(?=[,}])/g)].map(match => match[1]))];
  const found = await Promise.all(ids.map(async id => [id, await thumbnail(id, fetchImpl)]));
  const images = Object.fromEntries(found.filter(([, uri]) => uri));
  if (ids.length > Object.keys(images).length) console.warn(`[SON_YUGIOH] تعذر تنزيل ${ids.length - Object.keys(images).length} من صور الكروت.`);
  return html.replace('</head>', () => `<script data-yg-images>window.YG_IMAGES=${JSON.stringify(images)};</script></head>`);
}
