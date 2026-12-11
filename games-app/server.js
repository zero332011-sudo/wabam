import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 8080);
const host = '0.0.0.0';
const botToken = String(process.env.BOT_TOKEN || '').trim();
const maxAuthAgeSeconds = 24 * 60 * 60;

function verifyTelegramInitData(initData) {
  if (!botToken || !initData || typeof initData !== 'string') return null;
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  if (!receivedHash || !Number.isFinite(authDate)) return null;
  if (Math.abs(Math.floor(Date.now() / 1000) - authDate) > maxAuthAgeSeconds) return null;

  params.delete('hash');
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => key + '=' + value)
    .join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const left = Buffer.from(calculatedHash, 'hex');
  const right = Buffer.from(receivedHash, 'hex');
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;

  try {
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !Number.isSafeInteger(user.id)) return null;
    return { id: user.id, first_name: String(user.first_name || ''), username: String(user.username || ''), isOwner: user.id === Number(process.env.OWNER_TELEGRAM_ID) };
  } catch {
    return null;
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
  if (url.pathname === '/health') return sendJson(res, 200, { ok: true, service: 'wabam-games' });

  if (url.pathname === '/api/session' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 32_000) req.destroy();
    });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const user = verifyTelegramInitData(payload.initData);
        if (!user) return sendJson(res, 401, { ok: false, error: 'افتح الألعاب من زر WABAM داخل تيليجرام.' });
        return sendJson(res, 200, { ok: true, user });
      } catch {
        return sendJson(res, 400, { ok: false, error: 'طلب غير صالح.' });
      }
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false });
  const requested = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.resolve(publicDir, requested);
  if (!file.startsWith(publicDir + path.sep)) return sendJson(res, 403, { ok: false });
  fs.readFile(file, (error, data) => {
    if (error) return sendJson(res, 404, { ok: false, error: 'الصفحة غير موجودة.' });
    res.writeHead(200, {
      'content-type': mimeTypes[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff'
    });
    if (req.method === 'HEAD') return res.end();
    res.end(data);
  });
});

server.listen(port, host, () => {
  console.log('WABAM Games Mini App listening on http://' + host + ':' + port);
  if (!botToken) console.warn('BOT_TOKEN is missing; Telegram WebApp authentication will reject sessions.');
});
