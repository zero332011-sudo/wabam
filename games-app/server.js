import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { commandPreviewGroups, hiddenOtherPreview } from './command-previews.js';
import { createLudoState, getLegalLudoMoves, rollLudo, moveLudoToken } from './public/ludo-engine.js';
import { createSpyGame, createGuessGame, getRoomGameView, applySpyAction, applyGuessAction } from './room-games.js';
import { requestWebWhatsAppPairing, getWebWhatsAppPairingStatus, finishWebWhatsAppPairing, resendWebWhatsAppPairing, cancelWebWhatsAppPairing, unlinkWhatsApp, listWhatsAppInstances, startWhatsAppNumber, stopWhatsAppNumber, restartWhatsAppNumber, setPrimaryWhatsApp, stopWhatsApp, restartWhatsApp } from '../src/process-manager.js';
import { DAILY_WHATSAPP_LINK_LIMIT, getDailyLinkUsage, recordSuccessfulWhatsAppLink } from '../src/install-account-policy.js';
import { SON_COMMAND_CATALOG } from '../whatsapp-bot/commands/main/commandCatalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');
const port = Number(process.env.PORT || 8080);
const host = '0.0.0.0';
const botToken = String(process.env.BOT_TOKEN || '').trim();
const maxAuthAgeSeconds = 24 * 60 * 60;
const dataRoot = path.resolve(process.env.WABAM_DATA_DIR || process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(root, '..', 'data'));
const roomsFile = path.join(dataRoot, 'games', 'rooms.json');
const usersFile = path.join(dataRoot, 'games', 'users.json');
const sessionsFile = path.join(dataRoot, 'games', 'sessions.json');
const linksFile = path.join(dataRoot, 'games', 'links.json');
const botThemeFile = path.join(dataRoot, 'shared', 'bot-theme.json');
const legacyBotThemeFile = path.join(dataRoot, 'games', 'bot-theme.json');
const developerContactFile = path.join(dataRoot, 'shared', 'developer-contact.json');
let links = [];
let users = {};
const sessions = new Map();
const googleOAuthStates = new Map();
const pendingInstallByAccount = new Map();
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const authAttempts = new Map();
const webInstallAttempts = new Map();
const rooms = new Map();
const ROOM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ROOM_MEMBERS = 8;
const MAX_ROOM_MESSAGES = 200;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPY_WORDS = ['السفينة','المدرسة','المطار','المستشفى','الحديقة','المكتبة','المطعم','الملعب','القطار','القمر','المتحف','المخبز'];
const ROOM_GAMES = new Set(['ludo', 'chess', 'xo', 'duel', 'guess', 'spy', 'yugioh']);
const guessImageDir = path.resolve(root, '..', 'whatsapp-bot', 'anime', 'images');
const YUGIOH_PAGE_SIZE = 24;
const YUGIOH_CACHE_TTL_MS = 48 * 60 * 60 * 1000;
const YUGIOH_CACHE_MAX_FILES = 250;
const YUGIOH_IMAGE_CACHE_MAX_FILES = 100;
const YUGIOH_IMAGE_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const yugiohCacheDir = path.join(dataRoot, 'games', 'yugioh-cache');
const yugiohImageCacheDir = path.join(dataRoot, 'games', 'yugioh-images');
const yugiohInflight = new Map();

function verifyTelegramInitData(initData) {
  if (!botToken || !initData || typeof initData !== 'string') return null;
  const params = new URLSearchParams(initData);
  const receivedHash = params.get('hash');
  const authDate = Number(params.get('auth_date'));
  if (!receivedHash || !Number.isFinite(authDate)) return null;
  if (Math.abs(Math.floor(Date.now() / 1000) - authDate) > maxAuthAgeSeconds) return null;
  params.delete('hash');
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => key + '=' + value).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const left = Buffer.from(calculatedHash, 'hex'), right = Buffer.from(receivedHash, 'hex');
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const user = JSON.parse(params.get('user') || 'null');
    if (!user || !Number.isSafeInteger(user.id)) return null;
    return { id: user.id, first_name: String(user.first_name || ''), username: String(user.username || ''), isOwner: user.id === Number(process.env.OWNER_TELEGRAM_ID) };
  } catch { return null; }
}

function sendJson(res, status, value) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
  res.end(JSON.stringify(value));
}
function readBotTheme() {
  try {
    const shared = JSON.parse(fs.readFileSync(botThemeFile, 'utf8'));
    if (shared && typeof shared === 'object' && !Array.isArray(shared)) return shared;
  } catch {}
  try {
    const legacy = JSON.parse(fs.readFileSync(legacyBotThemeFile, 'utf8'));
    if (legacy && typeof legacy === 'object' && !Array.isArray(legacy)) {
      fs.mkdirSync(path.dirname(botThemeFile), { recursive: true });
      const temp = botThemeFile + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(legacy, null, 2), { mode: 0o600 });
      fs.renameSync(temp, botThemeFile);
      return legacy;
    }
  } catch {}
  return {};
}
function normalizePublicContactNumber(value) {
  let number = String(value || '').replace(/[٠-٩۰-۹]/g, digit => {
    const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
    return String(arabic >= 0 ? arabic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
  }).replace(/[^\d]/g, '');
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0') && number.length >= 10 && number.length <= 11) number = '20' + number.slice(1);
  return /^\d{8,15}$/.test(number) ? number : '';
}
function readPublicDeveloperContact() {
  let saved = {};
  try {
    const value = JSON.parse(fs.readFileSync(developerContactFile, 'utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) saved = value;
  } catch {}
  const number = normalizePublicContactNumber(saved.number) ||
    normalizePublicContactNumber(process.env.CONTACT_NUMBER) || normalizePublicContactNumber(process.env.DEVELOPER_NUMBER);
  let telegramUrl = '';
  const rawTelegramUrl = String(process.env.TELEGRAM_BOT_URL || '').trim();
  try {
    const parsed = new URL(rawTelegramUrl);
    if (parsed.protocol === 'https:' && parsed.hostname === 't.me' && /^\/[A-Za-z0-9_]{5,32}\/?$/.test(parsed.pathname)) telegramUrl = parsed.href;
  } catch {}
  return { number, available: Boolean(number), displayNumber: number ? '+' + number : '', telegramUrl };
}
function normalizeAnimeNodes(value) {
  const nodes = Array.isArray(value) ? value : value && typeof value === 'object'
    ? Object.entries(value).map(([name, item]) => Array.isArray(item) ? { name, episodes: item, children: [] } : { name, ...(item || {}) })
    : [];
  return nodes.map(node => {
    const normalized = { ...node };
    normalized.children = normalizeAnimeNodes(node?.children || node?.sections);
    return normalized;
  });
}
function normalizeAnimeLibrary(value) {
  const library = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  if (!Array.isArray(library.sections)) {
    if (library.sections && typeof library.sections === 'object') {
      library.sections = Object.entries(library.sections).map(([name, section]) => ({ name, ...(section && typeof section === 'object' ? section : {}) }));
    } else {
      const legacyAnimes = Object.entries(library).filter(([, anime]) => anime && typeof anime === 'object' && !Array.isArray(anime) && ('sections' in anime || 'episodes' in anime || 'image' in anime || 'imageUrl' in anime));
      library.sections = legacyAnimes.length ? [{ name: 'الأنميات السابقة', description: 'محتوى محفوظ قبل تنظيم الأقسام الرئيسية.', animes: legacyAnimes.map(([name, anime]) => ({ name, ...anime })) }] : [];
    }
  }
  const normalizeCategories = categories => (categories || []).map(category => {
    const normalized = { ...category };
    normalized.animes = (category.animes || category.items || []).map(anime => ({
      ...anime,
      episodes: Array.isArray(anime.episodes) ? anime.episodes : [],
      sections: normalizeAnimeNodes(anime.sections)
    }));
    normalized.children = normalizeCategories(category.children || category.sections || []);
    return normalized;
  });
  library.sections = normalizeCategories(library.sections);
  return library;
}
function resolveIndexPath(nodes, value) {
  const indexes = Array.isArray(value) ? value : String(value ?? '').split('/').filter(Boolean).map(Number);
  if (!indexes.length) return null;
  let list = nodes, current = null;
  for (const index of indexes) {
    if (!Number.isInteger(index) || index < 0 || !Array.isArray(list) || index >= list.length) return null;
    current = list[index];
    list = current.children;
  }
  return current;
}
function yugiohPageCachePath(query, offset) {
  const key = crypto.createHash('sha256').update(query.trim().toLocaleLowerCase('en-US') + ':' + offset).digest('hex');
  return path.join(yugiohCacheDir, key + '.json');
}
function readYugiohPageCache(query, offset, allowExpired = false) {
  try {
    const file = yugiohPageCachePath(query, offset), saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!saved?.cachedAt || (!allowExpired && Date.now() - saved.cachedAt > YUGIOH_CACHE_TTL_MS)) return null;
    return saved;
  } catch { return null; }
}
function writeYugiohPageCache(query, offset, payload) {
  fs.mkdirSync(yugiohCacheDir, { recursive: true });
  const file = yugiohPageCachePath(query, offset), temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ cachedAt: Date.now(), payload }), { mode: 0o600 });
  fs.renameSync(temp, file);
  const files = fs.readdirSync(yugiohCacheDir).filter(name => name.endsWith('.json'))
    .map(name => ({ name, mtime: fs.statSync(path.join(yugiohCacheDir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const stale of files.slice(YUGIOH_CACHE_MAX_FILES)) fs.rmSync(path.join(yugiohCacheDir, stale.name), { force: true });
}
function trimYugiohImageCache() {
  let files;
  try {
    files = fs.readdirSync(yugiohImageCacheDir)
      .filter(name => /^\d+(?:-small)?\.jpg$/.test(name))
      .map(name => ({ name, ...fs.statSync(path.join(yugiohImageCacheDir, name)) }))
      .filter(file => file.isFile())
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch { return; }
  let totalBytes = 0;
  let kept = 0;
  for (const file of files) {
    if (kept >= YUGIOH_IMAGE_CACHE_MAX_FILES || totalBytes + file.size > YUGIOH_IMAGE_CACHE_MAX_BYTES) {
      try { fs.rmSync(path.join(yugiohImageCacheDir, file.name), { force: true }); } catch {}
      continue;
    }
    kept++;
    totalBytes += file.size;
  }
}
function yugiohCardView(card) {
  const imageId = Number(card.card_images?.[0]?.id || card.id);
  const image = Number.isSafeInteger(imageId) && imageId > 0 ? '/api/yugioh/card-image/' + imageId : null;
  return {
    id: card.id, name: card.name, type: card.type, frameType: card.frameType, desc: card.desc,
    atk: card.atk, def: card.def, level: card.level, race: card.race, attribute: card.attribute,
    scale: card.scale, linkval: card.linkval, linkmarkers: card.linkmarkers, archetype: card.archetype,
    banlist_info: card.banlist_info, image, imageSmall: image ? image + '?size=small' : null
  };
}
async function getYugiohPage(query, offset) {
  const cached = readYugiohPageCache(query, offset);
  if (cached) return { ...cached.payload, cached: true };
  const key = yugiohPageCachePath(query, offset);
  if (yugiohInflight.has(key)) return yugiohInflight.get(key);
  const request = (async () => {
    try {
      const upstream = new URL('https://db.ygoprodeck.com/api/v7/cardinfo.php');
      if (query) upstream.searchParams.set('fname', query);
      upstream.searchParams.set('num', String(YUGIOH_PAGE_SIZE));
      upstream.searchParams.set('offset', String(offset));
      const response = await fetch(upstream, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
      const data = await response.json();
      if (!response.ok && !data?.error) throw new Error('Card API returned HTTP ' + response.status);
      const payload = {
        cards: (Array.isArray(data.data) ? data.data : []).slice(0, YUGIOH_PAGE_SIZE).map(yugiohCardView),
        totalRows: Number(data.meta?.total_rows) || 0,
        offset,
        pageSize: YUGIOH_PAGE_SIZE,
        hasMore: Number(data.meta?.rows_remaining) > 0,
        source: 'YGOPRODeck'
      };
      writeYugiohPageCache(query, offset, payload);
      return { ...payload, cached: false };
    } catch (error) {
      const stale = readYugiohPageCache(query, offset, true);
      if (stale) return { ...stale.payload, cached: true, stale: true };
      throw error;
    } finally { yugiohInflight.delete(key); }
  })();
  yugiohInflight.set(key, request);
  return request;
}
function readBody(req, limit = 16_000) {
  return new Promise((resolve, reject) => {
    let body = '', failed = false;
    req.on('data', chunk => {
      if (failed) return;
      body += chunk;
      if (body.length > limit) { failed = true; reject(Object.assign(new Error('الطلب أكبر من الحد المسموح.'), { status: 413 })); req.destroy(); }
    });
    req.on('end', () => {
      if (failed) return;
      try { resolve(JSON.parse(body || '{}')); }
      catch { reject(Object.assign(new Error('صيغة الطلب غير صحيحة.'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function safeName(value) { return String(value || 'لاعب').trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 32) || 'لاعب'; }
function normalizeAccountName(value) { return safeName(value).toLocaleLowerCase('en-US'); }
function accountKeyForUser(user) {
  if (user?.role === 'developer') return '__developer__';
  return String(user?.accountKey || normalizeAccountName(user?.name || ''));
}
function accountRecordForUser(user) {
  const key = accountKeyForUser(user);
  if (!key) return null;
  if (!users[key] && user?.role === 'developer') users[key] = { name: 'SON Developer', createdAt: new Date().toISOString() };
  return users[key] || null;
}
function dailyUsageForUser(user) { return getDailyLinkUsage(accountRecordForUser(user)); }
function googleRedirectUri(req) {
  const configured = String(process.env.GOOGLE_REDIRECT_URI || '').trim();
  if (configured) return configured;
  const rawBase = String(process.env.PUBLIC_BASE_URL || '').trim();
  const base = rawBase.endsWith('/') ? rawBase.slice(0, -1) : rawBase;
  return base ? base + '/api/auth/google/callback' : '';
}
function redirectInstall(res, error = '', returnTo = '/install.html') {
  const target = returnTo === '/' ? '/' : '/install.html';
  const suffix = error ? '?auth_error=' + encodeURIComponent(error) : '';
  res.writeHead(302, { location: target + suffix, 'cache-control': 'no-store' });
  res.end();
}
function loadUsers() {
  try { const saved = JSON.parse(fs.readFileSync(usersFile, 'utf8')); if (saved && typeof saved === 'object' && !Array.isArray(saved)) users = saved; }
  catch (error) { if (error.code !== 'ENOENT') console.error('Could not load game accounts:', error.message); }
}
function loadLinks() {
  try { const saved = JSON.parse(fs.readFileSync(linksFile, 'utf8')); if (Array.isArray(saved)) links = saved.filter(item => item && typeof item.id === 'string' && typeof item.url === 'string').slice(0, 100); }
  catch (error) { if (error.code !== 'ENOENT') console.error('Could not load developer links:', error.message); }
}
function persistLinks() {
  fs.mkdirSync(path.dirname(linksFile), { recursive: true });
  const temp = linksFile + '.tmp'; fs.writeFileSync(temp, JSON.stringify(links), { mode: 0o600 }); fs.renameSync(temp, linksFile);
}
function persistUsers() {
  fs.mkdirSync(path.dirname(usersFile), { recursive: true });
  const temp = usersFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(users), { mode: 0o600 });
  fs.renameSync(temp, usersFile);
}
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function loadSessions() {
  try { const saved = JSON.parse(fs.readFileSync(sessionsFile, 'utf8')); for (const item of saved || []) if (item?.hash && item.expiresAt > Date.now()) sessions.set(item.hash, item); }
  catch (error) { if (error.code !== 'ENOENT') console.error('Could not load login sessions:', error.message); }
}
function persistSessions() {
  fs.mkdirSync(path.dirname(sessionsFile), { recursive: true });
  const now = Date.now();
  for (const [hash, item] of sessions) if (item.expiresAt <= now) sessions.delete(hash);
  const temp = sessionsFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify([...sessions.values()]), { mode: 0o600 });
  fs.renameSync(temp, sessionsFile);
}
function cookieValue(req, name) {
  const header = String(req.headers.cookie || '');
  for (const part of header.split(';')) { const index = part.indexOf('='); if (index < 0) continue; if (part.slice(0,index).trim() === name) return decodeURIComponent(part.slice(index+1).trim()); }
  return '';
}
function currentSession(req) {
  const token = cookieValue(req, 'son_session'); if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = tokenHash(token), session = sessions.get(hash);
  if (!session || session.expiresAt <= Date.now()) { sessions.delete(hash); return null; }
  return { hash, session };
}
function createSession(res, user) {
  const token = crypto.randomBytes(32).toString('hex'), hash = tokenHash(token);
  sessions.set(hash, { hash, user, createdAt: Date.now(), expiresAt: Date.now() + SESSION_TTL_MS });
  persistSessions();
  res.setHeader('Set-Cookie', 'son_session=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + Math.floor(SESSION_TTL_MS/1000));
  return hash;
}
function clearSession(req, res) {
  const current = currentSession(req); if (current) sessions.delete(current.hash);
  persistSessions();
  res.setHeader('Set-Cookie', 'son_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
}
function authRateLimited(key) {
  const now = Date.now(), previous = authAttempts.get(key) || [];
  const recent = previous.filter(time => now - time < 15 * 60 * 1000);
  authAttempts.set(key, recent);
  return recent.length >= 10;
}
function recordAuthFailure(key) {
  const now = Date.now(), previous = authAttempts.get(key) || [];
  const recent = previous.filter(time => now - time < 15 * 60 * 1000);
  recent.push(now);
  authAttempts.set(key, recent);
}
function clearAuthFailures(key) {
  authAttempts.delete(key);
}
function clientAddress(req) { return req.socket?.remoteAddress || 'unknown'; }
function sameOriginRequest(req) {
  const origin = String(req.headers.origin || '');
  if (!origin) return true;
  try { return new URL(origin).host === String(req.headers.host || ''); } catch { return false; }
}
function webInstallRateLimited(key) {
  const now = Date.now();
  const recent = (webInstallAttempts.get(key) || []).filter(time => now - time < 10 * 60_000);
  if (recent.length >= 4) { webInstallAttempts.set(key, recent); return true; }
  recent.push(now);
  webInstallAttempts.set(key, recent);
  return false;
}
function passwordRecord(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, record) {
  try {
    const actual = crypto.scryptSync(password, record.salt, 64);
    const expected = Buffer.from(record.hash, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch { return false; }
}
function validPeerId(value) { return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(value); }
function issueRoomToken(room, peerId) {
  const token = crypto.randomBytes(32).toString('hex'), member = room.members.get(peerId);
  member.tokenHash = tokenHash(token); return token;
}
function verifyRoomToken(room, peerId, token) {
  const member = room.members.get(peerId), supplied = tokenHash(typeof token === 'string' ? token : ''), expected = String(member?.tokenHash || '');
  const left = Buffer.from(supplied, 'hex'), right = Buffer.from(expected, 'hex');
  return Boolean(member && /^[a-f0-9]{64}$/.test(String(token || '')) && left.length === right.length && right.length === 32 && crypto.timingSafeEqual(left, right));
}
function cleanYugiohCard(card) {
  if (!card || typeof card !== 'object') throw new Error('بطاقة غير صالحة.');
  const id = Number(card.id), name = String(card.name || '').trim().slice(0, 100);
  const type = String(card.type || '').slice(0, 80);
  if (!Number.isSafeInteger(id) || id <= 0 || !name || !/(Monster|Spell|Trap)/i.test(type)) throw new Error('بيانات البطاقة غير مكتملة.');
  const image = '/api/yugioh/card-image/' + id;
  return { id, name, type, atk: Math.max(0, Math.min(100000, Number(card.atk) || 0)),
    def: Math.max(0, Math.min(100000, Number(card.def) || 0)), image };
}
function shuffleYugioh(cards) {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
function roomYugiohView(state, peerId) {
  if (!state) return null;
  const view = { gameType: 'yugioh', status: state.status, phase: state.phase, players: state.players, revision: state.revision || 0 };
  if (state.status === 'setup') {
    view.submittedPeerIds = Object.keys(state.submittedDecks || {});
    return view;
  }
  const myIndex = state.players.findIndex(player => player.peerId === peerId);
  view.turn = state.turn; view.lp = state.lp; view.monsters = state.monsters; view.spells = state.spells;
  view.grave = state.grave; view.summoned = state.summoned; view.attacked = state.attacked;
  view.winnerId = state.winnerId; view.log = (state.log || []).slice(-30);
  view.myIndex = myIndex; view.myHand = myIndex >= 0 ? state.hands[myIndex] : [];
  view.handCounts = state.hands.map(hand => hand.length);
  view.deckCounts = state.decks.map(deck => deck.length);
  return view;
}
function createYugiohMatch(state) {
  const hands = [], decks = [];
  state.players.forEach(player => {
    const deck = shuffleYugioh(state.submittedDecks[player.peerId] || []);
    hands.push(deck.splice(0, 5)); decks.push(deck);
  });
  return { gameType: 'yugioh', status: 'playing', phase: 'MAIN', players: state.players,
    lp: [4000, 4000], hands, decks, monsters: [Array(5).fill(null), Array(5).fill(null)],
    spells: [Array(5).fill(null), Array(5).fill(null)], grave: [[], []], turn: 0,
    summoned: [false, false], attacked: [false, false], winnerId: null, log: ['بدأت المبارزة. لكل لاعب 4000 نقطة حياة.'], revision: 1 };
}
function yugiohLog(state, message) { state.log.push(message); if (state.log.length > 40) state.log = state.log.slice(-40); }
function applyYugiohAction(state, peerId, action, body) {
  if (!state || state.gameType !== 'yugioh' || state.status !== 'playing') throw Object.assign(new Error('لا توجد مبارزة يوغي جارية.'), { status: 409 });
  const playerIndex = state.players.findIndex(player => player.peerId === peerId);
  if (playerIndex < 0) throw Object.assign(new Error('أنت لست لاعبًا في هذه المبارزة.'), { status: 403 });
  if (playerIndex !== state.turn) throw Object.assign(new Error('ليس دورك الآن؛ انتظر الخصم.'), { status: 403 });
  const opponent = 1 - playerIndex;
  if (action === 'yugioh-summon' || action === 'yugioh-set') {
    const handIndex = Number(body.handIndex), slot = Number(body.slot);
    if (!Number.isInteger(handIndex) || handIndex < 0 || handIndex >= state.hands[playerIndex].length ||
        !Number.isInteger(slot) || slot < 0 || slot > 4) throw new Error('اختر بطاقة ومكانًا صالحين.');
    const card = state.hands[playerIndex][handIndex];
    if (action === 'yugioh-summon') {
      if (!/Monster/i.test(card.type) || state.summoned[playerIndex] || state.monsters[playerIndex][slot]) throw new Error('لا يمكن استدعاء هذه البطاقة في هذا المكان.');
      state.monsters[playerIndex][slot] = card; state.summoned[playerIndex] = true;
      yugiohLog(state, 'استدعى ' + state.players[playerIndex].name + ' الوحش ' + card.name + '.');
    } else {
      if (!/(Spell|Trap)/i.test(card.type) || state.spells[playerIndex][slot]) throw new Error('هذه ليست بطاقة سحر أو فخ أو المكان مشغول.');
      state.spells[playerIndex][slot] = card;
      yugiohLog(state, 'وضع ' + state.players[playerIndex].name + ' بطاقة سحر أو فخ.');
    }
    state.hands[playerIndex].splice(handIndex, 1);
  } else if (action === 'yugioh-attack') {
    const slot = Number(body.slot), attacker = state.monsters[playerIndex][slot];
    if (!Number.isInteger(slot) || slot < 0 || slot > 4 || !attacker || state.attacked[playerIndex]) throw new Error('لا توجد ضربة متاحة بهذا الوحش.');
    const target = state.monsters[opponent].findIndex(Boolean);
    if (target < 0) {
      state.lp[opponent] -= attacker.atk;
      yugiohLog(state, attacker.name + ' هاجم نقاط حياة الخصم مباشرة.');
    } else {
      const defender = state.monsters[opponent][target], diff = attacker.atk - defender.atk;
      if (diff > 0) { state.lp[opponent] -= diff; state.grave[opponent].push(defender); state.monsters[opponent][target] = null; }
      else if (diff < 0) { state.lp[playerIndex] -= -diff; state.grave[playerIndex].push(attacker); state.monsters[playerIndex][slot] = null; }
      else { state.grave[playerIndex].push(attacker); state.grave[opponent].push(defender); state.monsters[playerIndex][slot] = null; state.monsters[opponent][target] = null; }
      yugiohLog(state, attacker.name + ' هاجم وحش الخصم.');
    }
    state.attacked[playerIndex] = true;
    if (state.lp[opponent] <= 0) { state.status = 'finished'; state.phase = 'finished'; state.winnerId = peerId; }
    else if (state.lp[playerIndex] <= 0) { state.status = 'finished'; state.phase = 'finished'; state.winnerId = state.players[opponent].peerId; }
  } else if (action === 'yugioh-end-turn') {
    state.turn = opponent; state.summoned[opponent] = false; state.attacked[opponent] = false;
    if (state.decks[opponent].length) state.hands[opponent].push(state.decks[opponent].pop());
    else { state.status = 'finished'; state.phase = 'finished'; state.winnerId = state.players[playerIndex].peerId; }
    yugiohLog(state, 'انتهى دور ' + state.players[playerIndex].name + '.');
  } else throw new Error('حركة يوغي غير معروفة.');
  state.revision = (state.revision || 0) + 1;
  return state;
}
function roomGameView(state, peerId) {
  if (state?.gameType === 'yugioh') return roomYugiohView(state, peerId);
  if (['spy', 'guess'].includes(state?.gameType)) return getRoomGameView(state, peerId);
  if (state?.gameType === 'ludo') return { ...state, legalMoves: getLegalLudoMoves(state, peerId) };
  if (state?.gameType === 'duel') { const view = { ...state, submittedPeerIds: Object.keys(state.actions || {}) }; delete view.actions; return view; }
  return state || null;
}
function migrateSavedLudoState(state) {
  if (!state || state.gameType === 'ludo') return state || null;
  if (!Array.isArray(state.players) || state.players.length < 2 || state.players.length > 4 ||
      !Number.isInteger(state.turnIndex) || state.turnIndex < 0 || state.turnIndex >= state.players.length ||
      state.players.some(player => !validPeerId(player?.peerId) || !Number.isInteger(player.position) || player.position < -1 || player.position > 57)) return null;
  try {
    const migrated = createLudoState(state.players.map(player => ({ peerId: player.peerId })));
    migrated.currentPlayerIndex = state.turnIndex;
    state.players.forEach((player, index) => {
      migrated.players[index].name = safeName(player.name);
      migrated.players[index].tokens[0] = player.position;
    });
    migrated.gameType = 'ludo';
    migrated.status = state.status === 'finished' || state.winnerId ? 'finished' : 'playing';
    migrated.gameOver = migrated.status === 'finished';
    migrated.winnerPeerId = state.winnerId || null;
    migrated.revision = Math.max(1, Number(state.revision) || 1);
    return migrated;
  } catch { return null; }
}
function roomSnapshot(room, viewerPeerId = '') {
  return { code: room.code, ownerId: room.ownerId, createdAt: room.createdAt, game: room.game || 'ludo', gameState: roomGameView(room.gameState, viewerPeerId),
    members: [...room.members.values()].map(({ peerId, name, online, joinedAt, role }) => ({ peerId, name, online, joinedAt, role: role || 'player' })),
    messages: room.messages.slice(-MAX_ROOM_MESSAGES), match: room.match || null };
}
function persistRooms() {
  fs.mkdirSync(path.dirname(roomsFile), { recursive: true });
  const data = [...rooms.values()].map(room => ({
    code: room.code, ownerId: room.ownerId, createdAt: room.createdAt, updatedAt: room.updatedAt,
    members: [...room.members.values()].map(({ peerId, name, joinedAt, role, tokenHash }) => ({ peerId, name, joinedAt, role: role || 'player', tokenHash, online: false })),
    messages: room.messages.slice(-MAX_ROOM_MESSAGES), match: room.match || null, game: room.game || 'ludo', gameState: room.gameState || null
  }));
  const temp = roomsFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(data));
  fs.renameSync(temp, roomsFile);
}
function loadRooms() {
  try {
    const data = JSON.parse(fs.readFileSync(roomsFile, 'utf8'));
    if (!Array.isArray(data)) return;
    for (const saved of data) {
      if (!/^[A-HJ-NP-Z2-9]{6}$/.test(saved?.code || '')) continue;
      const room = { code: saved.code, ownerId: saved.ownerId || '', createdAt: saved.createdAt || new Date().toISOString(),
        updatedAt: Number(saved.updatedAt) || Date.now(), members: new Map(), messages: Array.isArray(saved.messages) ? saved.messages.slice(-MAX_ROOM_MESSAGES) : [], match: saved.match || null, game: ROOM_GAMES.has(saved.game) ? saved.game : 'ludo', gameState: saved.game === 'ludo' ? migrateSavedLudoState(saved.gameState) : (saved.gameState || null), clients: new Set() };
      for (const member of saved.members || []) if (validPeerId(member.peerId)) room.members.set(member.peerId, { ...member, online: false });
      rooms.set(room.code, room);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Could not load saved game rooms:', error.message);
  }
}
function emit(room, event, targetPeerId = '') {
  for (const client of room.clients) {
    if (targetPeerId && client.peerId !== targetPeerId) continue;
    const visibleEvent = event.type === 'game' && event.gameState
      ? { ...event, gameState: roomGameView(event.gameState, client.peerId) }
      : event;
    try { client.res.write('data: ' + JSON.stringify(visibleEvent) + '\n\n'); } catch {}
  }
}
function emitPresence(room) {
  emit(room, { type: 'presence', members: [...room.members.values()].map(({ peerId, name, online, role }) => ({ peerId, name, online, role: role || 'player' })) });
}
function findRoom(code) { return rooms.get(String(code || '').toUpperCase()); }
function makeRoomCode() {
  let code;
  do { code = Array.from({ length: 6 }, () => ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
function roomSeatCapacity(game) {
  if (game === 'ludo') return 4;
  if (['chess', 'xo', 'duel', 'yugioh'].includes(game)) return 2;
  return MAX_ROOM_MEMBERS;
}
function isRoomGamePlaying(state) {
  if (!state) return false;
  if (state.status) return state.status === 'playing';
  if (state.phase) return state.phase !== 'finished';
  return state.gameOver !== true;
}
function touch(room) { room.updatedAt = Date.now(); }
function cleanupRooms() {
  const now = Date.now();
  let changed = false;
  for (const [code, room] of rooms) {
    const hasOnline = [...room.members.values()].some(member => member.online);
    if (!hasOnline && now - room.updatedAt > ROOM_TTL_MS) { rooms.delete(code); changed = true; }
  }
  if (changed) persistRooms();
}
loadRooms();
loadUsers();
loadSessions();
loadLinks();

const mimeTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.m4v': 'video/mp4', '.mov': 'video/quicktime' };
const uploadMimeTypes = {
  image: new Map([['image/jpeg','.jpg'],['image/png','.png'],['image/webp','.webp']]),
  video: new Map([['video/mp4','.mp4'],['video/webm','.webm'],['video/quicktime','.mov'],['video/x-m4v','.m4v']])
};
function saveIncomingUpload(req, kind) {
  return new Promise((resolve, reject) => {
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = uploadMimeTypes[kind]?.get(mime);
    if (!ext) return reject(Object.assign(new Error('نوع الملف غير مدعوم.'), { status: 415 }));
    const limit = kind === 'image' ? 12 * 1024 * 1024 : 500 * 1024 * 1024;
    const uploadDir = path.join(dataRoot, 'anime-uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    const filename = crypto.randomUUID() + ext;
    const destination = path.join(uploadDir, filename);
    const output = fs.createWriteStream(destination, { flags: 'wx', mode: 0o600 });
    let size = 0, failed = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit && !failed) {
        failed = true; req.unpipe(output); output.destroy(); req.resume();
        fs.rm(destination, { force: true }, () => {});
        reject(Object.assign(new Error(kind === 'image' ? 'حجم الصورة يتجاوز 12 ميجابايت.' : 'حجم الفيديو يتجاوز 500 ميجابايت.'), { status: 413 }));
      }
    });
    output.on('error', error => { if (!failed) { failed = true; fs.rm(destination, {force:true},()=>{}); reject(error); } });
    output.on('finish', () => {
      if (failed) return;
      if (!size) { fs.rm(destination, {force:true},()=>{}); return reject(Object.assign(new Error('الملف فارغ.'), {status:400})); }
      resolve({ filename, size, mime });
    });
    req.on('error', error => { if (!failed) { failed=true; output.destroy(); fs.rm(destination,{force:true},()=>{}); reject(error); } });
    req.pipe(output);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '600' });
    return res.end();
  }
  const url = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
  if (url.pathname === '/health') return sendJson(res, 200, { ok: true, service: 'wabam-games', rooms: rooms.size });

  if (url.pathname === '/api/son-menu/catalog' && req.method === 'GET') {
    res.setHeader('cache-control', 'public, max-age=300');
    return sendJson(res, 200, { ok: true, sections: SON_COMMAND_CATALOG.map(section => ({ id: section.id, title: section.title, commands: Array.isArray(section.commands) ? section.commands : [] })) });
  }

  if (url.pathname === '/api/anime/upload' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current || !['developer', 'publisher'].includes(current.session.user?.role)) return sendJson(res, 403, { ok: false, error: 'رفع ملفات الأنمي متاح لحساب المطور أو الناشر.' });
    const kind = url.searchParams.get('kind') === 'image' ? 'image' : url.searchParams.get('kind') === 'video' ? 'video' : '';
    if (!kind) return sendJson(res, 400, { ok: false, error: 'حدد نوع الملف.' });
    try {
      const saved = await saveIncomingUpload(req, kind);
      const forwardedProtocol = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
      const protocol = forwardedProtocol ? (forwardedProtocol + ':') : (req.socket.encrypted ? 'https:' : 'http:');
      const publicBase = String(process.env.PUBLIC_BASE_URL || (protocol + '//' + (req.headers.host || 'son.fadehost.app')));
      return sendJson(res, 201, { ok: true, url: publicBase + '/uploads/anime/' + saved.filename, size: saved.size, mime: saved.mime });
    } catch (error) {
      if (!res.headersSent) return sendJson(res, error.status || 500, { ok: false, error: error.message || 'تعذر حفظ الملف.' });
      return;
    }
  }

  const animeUpload = url.pathname.match(/^\/uploads\/anime\/([a-f0-9-]+\.(?:jpg|png|webp|mp4|webm|mov|m4v))$/i);
  if (animeUpload && (req.method === 'GET' || req.method === 'HEAD')) {
    const filename = animeUpload[1];
    const file = path.join(dataRoot, 'anime-uploads', filename);
    return fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) return sendJson(res, 404, { ok: false, error: 'الملف غير موجود.' });
      res.writeHead(200, { 'content-type': mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': stat.size, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  }

  if (url.pathname === '/api/anime/library' && req.method === 'POST') {
    try {
      const body = await readBody(req, 20_000);
      const current = currentSession(req);
      const role = current?.session?.user?.role;
      if (!current || !['developer', 'publisher'].includes(role)) return sendJson(res, 403, { ok: false, error: 'يجب تسجيل الدخول بحساب المطور أو الناشر أولًا.' });
      if (role === 'publisher' && !['add-episode','add-episodes'].includes(body.action)) return sendJson(res, 403, { ok: false, error: 'الناشر يستطيع إرسال الحلقات للمراجعة فقط. إدارة المكتبة للمطور.' });
      const libraryFile = path.join(dataRoot, 'shared', 'anime-library.json');
      let library = {};
      try { library = JSON.parse(fs.readFileSync(libraryFile, 'utf8')); } catch {}
      library = normalizeAnimeLibrary(library);
      const sectionByPath = value => resolveIndexPath(library.sections, value);
      const targetSection = body => {
        if (body.categoryPath !== undefined) return sectionByPath(body.categoryPath);
        if (body.sectionPath !== undefined) return sectionByPath(body.sectionPath);
        const index = Number(body.sectionIndex);
        return Number.isInteger(index) && index >= 0 && index < library.sections.length ? library.sections[index] : null;
      };
      const targetAnime = body => {
        const section = targetSection(body), animeIndex = Number(body.animeIndex);
        if (!section || !Number.isInteger(animeIndex) || animeIndex < 0) return null;
        if (!Array.isArray(section.animes)) section.animes = Array.isArray(section.items) ? section.items : [];
        return section.animes[animeIndex] || null;
      };
      const targetAnimeSection = (anime, value) => resolveIndexPath(anime?.sections || [], value);
      if (body.action === 'add-subsection') {
        const parent = sectionByPath(body.parentPath);
        const name = String(body.section?.name || '').trim().slice(0, 60);
        if (!parent || name.length < 2) return sendJson(res, 400, { ok: false, error: 'اختر قسمًا أبًا صحيحًا واكتب اسم القسم الفرعي.' });
        parent.children ||= [];
        parent.children.push({ name, description: String(body.section?.description || '').slice(0, 300), animes: [], children: [] });
      } else if (body.action === 'add-section') {
        const name = String(body.section?.name || '').trim().slice(0, 60);
        if (name.length < 2) return sendJson(res, 400, { ok: false, error: 'اسم القسم يجب أن يكون حرفين على الأقل.' });
        library.sections.push({ name, description: String(body.section?.description || '').slice(0, 300), animes: [], children: [] });
      } else if (body.action === 'add-anime') {
        const section = targetSection(body), anime = body.anime || {};
        const name = String(anime.name || '').trim().slice(0, 100);
        if (!section || !name) return sendJson(res, 400, { ok: false, error: 'اختر قسمًا صحيحًا واكتب اسم الأنمي.' });
        if (!Array.isArray(section.animes)) section.animes = Array.isArray(section.items) ? section.items : [];
        const imageUrl = String(anime.imageUrl || '').trim();
        if (imageUrl && !imageUrl.startsWith('/uploads/anime/')) { try { const parsed = new URL(imageUrl); if (!['https:','http:'].includes(parsed.protocol)) throw new Error(); } catch { return sendJson(res, 400, { ok: false, error: 'رابط الصورة غير صالح.' }); } }
        if (section.animes.some(item => String(item.name || '').trim().toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) return sendJson(res, 409, { ok: false, error: 'يوجد أنمي بهذا الاسم داخل القسم المحدد بالفعل.' });
        const yearValue = anime.year === null || anime.year === undefined || anime.year === '' ? Number.NaN : Number(anime.year);
        const ratingValue = anime.rating === null || anime.rating === undefined || anime.rating === '' ? Number.NaN : Number(anime.rating);
        const genres = (Array.isArray(anime.genres) ? anime.genres : String(anime.genres || '').split(/[،,]/))
          .map(value => String(value || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12);
        section.animes.push({
          name,
          englishName: String(anime.englishName || '').trim().slice(0, 120),
          year: Number.isInteger(yearValue) && yearValue >= 1950 && yearValue <= 2100 ? yearValue : null,
          status: ['مستمر','منتهي','مكتمل'].includes(String(anime.status || '')) ? String(anime.status) : 'مستمر',
          genres,
          rating: Number.isFinite(ratingValue) && ratingValue >= 0 && ratingValue <= 10 ? Math.round(ratingValue * 10) / 10 : null,
          description: String(anime.description || '').slice(0, 500),
          imageUrl,
          episodes: [],
          sections: []
        });
      } else if (body.action === 'update-anime') {
        const section = targetSection(body), index = Number(body.animeIndex), anime = body.anime || {};
        const existing = section && Array.isArray(section.animes) ? section.animes[index] : null;
        const name = String(anime.name || '').trim().slice(0, 100);
        if (!existing || !name) return sendJson(res, 400, { ok: false, error: 'اختر أنميًا صحيحًا واكتب اسمه.' });
        if (section.animes.some((item, itemIndex) => itemIndex !== index && String(item.name || '').trim().toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) return sendJson(res, 409, { ok: false, error: 'يوجد أنمي آخر بهذا الاسم داخل القسم المحدد.' });
        const imageInput = String(anime.imageUrl || '').trim();
        if (imageInput && !imageInput.startsWith('/uploads/anime/')) { try { const parsed = new URL(imageInput); if (!['https:','http:'].includes(parsed.protocol)) throw new Error(); } catch { return sendJson(res, 400, { ok: false, error: 'رابط الصورة غير صالح.' }); } }
        const yearValue = anime.year === null || anime.year === undefined || anime.year === '' ? Number.NaN : Number(anime.year);
        const ratingValue = anime.rating === null || anime.rating === undefined || anime.rating === '' ? Number.NaN : Number(anime.rating);
        const genres = (Array.isArray(anime.genres) ? anime.genres : String(anime.genres || '').split(/[،,]/))
          .map(value => String(value || '').trim().slice(0, 40)).filter(Boolean).slice(0, 12);
        Object.assign(existing, {
          name,
          englishName: String(anime.englishName || '').trim().slice(0, 120),
          year: Number.isInteger(yearValue) && yearValue >= 1950 && yearValue <= 2100 ? yearValue : null,
          status: ['مستمر','منتهي','مكتمل'].includes(String(anime.status || '')) ? String(anime.status) : 'مستمر',
          genres,
          rating: Number.isFinite(ratingValue) && ratingValue >= 0 && ratingValue <= 10 ? Math.round(ratingValue * 10) / 10 : null,
          description: String(anime.description || '').slice(0, 500),
          imageUrl: imageInput || existing.imageUrl || ''
        });
      } else if (body.action === 'delete-anime') {
        const section = targetSection(body), index = Number(body.animeIndex);
        if (!section || !Array.isArray(section.animes) || !Number.isInteger(index) || index < 0 || index >= section.animes.length) return sendJson(res, 404, { ok: false, error: 'الأنمي المحدد غير موجود.' });
        section.animes.splice(index, 1);
      } else if (body.action === 'delete-episode') {
        const anime = targetAnime(body), number = String(body.episodeNumber || '').trim();
        if (!anime || !number) return sendJson(res, 400, { ok: false, error: 'اختر الأنمي أو القسم واكتب رقم الحلقة.' });
        const animeSection = body.animeSectionPath !== undefined && String(body.animeSectionPath) !== '' ? targetAnimeSection(anime, body.animeSectionPath) : null;
        if (body.animeSectionPath !== undefined && String(body.animeSectionPath) !== '' && !animeSection) return sendJson(res, 400, { ok: false, error: 'القسم المحدد للحلقة غير موجود.' });
        const episodeTarget = animeSection || anime;
        episodeTarget.episodes ||= [];
        const episodeIndex = episodeTarget.episodes.findIndex(item => String(item.number) === number);
        if (episodeIndex < 0) return sendJson(res, 404, { ok: false, error: 'لم يتم العثور على الحلقة بهذا الرقم.' });
        episodeTarget.episodes.splice(episodeIndex, 1);
      } else if (body.action === 'add-anime-section') {
        const anime = targetAnime(body), name = String(body.section?.name || '').trim().slice(0, 60);
        if (!anime || name.length < 2) return sendJson(res, 400, { ok: false, error: 'اختر أنميًا صحيحًا واكتب اسم القسم بداخله.' });
        anime.sections ||= [];
        if (anime.sections.some(item => String(item.name || '').trim().toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) return sendJson(res, 409, { ok: false, error: 'يوجد قسم بهذا الاسم داخل الأنمي بالفعل.' });
        anime.sections.push({ name, description: String(body.section?.description || '').slice(0, 300), episodes: [], children: [] });
      } else if (body.action === 'add-anime-subsection') {
        const anime = targetAnime(body), parent = targetAnimeSection(anime, body.animeSectionPath);
        const name = String(body.section?.name || '').trim().slice(0, 60);
        if (!anime || !parent || name.length < 2) return sendJson(res, 400, { ok: false, error: 'اختر قسمًا صحيحًا داخل أنمي واكتب اسم القسم المتداخل.' });
        parent.children ||= [];
        if (parent.children.some(item => String(item.name || '').trim().toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar'))) return sendJson(res, 409, { ok: false, error: 'يوجد قسم بهذا الاسم داخل القسم المحدد بالفعل.' });
        parent.children.push({ name, description: String(body.section?.description || '').slice(0, 300), episodes: [], children: [] });
      } else if (body.action === 'add-episodes') {
        const anime = targetAnime(body), startNumber = Number(body.startNumber), count = Number(body.count);
        if (!anime || !body.animeSectionPath || String(body.animeSectionPath).trim() === '' || !Number.isInteger(startNumber) || startNumber < 1 || !Number.isInteger(count) || count < 1 || count > 500 || startNumber + count - 1 > 100000) return sendJson(res, 400, { ok: false, error: 'بيانات نطاق الحلقات غير صحيحة؛ العدد من 1 إلى 500.' });
        const animeSection = body.animeSectionPath !== undefined && String(body.animeSectionPath) !== '' ? targetAnimeSection(anime, body.animeSectionPath) : null;
        if (body.animeSectionPath !== undefined && String(body.animeSectionPath) !== '' && !animeSection) return sendJson(res, 400, { ok: false, error: 'القسم المحدد غير موجود داخل الأنمي.' });
        if (!animeSection) return sendJson(res, 400, { ok:false, error:'اختر قسمًا داخل الأنمي أو قسمًا متداخلًا لإضافة الحلقات.' });
        const episodeTarget = animeSection;
        const validBase = value => { const input=String(value||'').trim(); if(!input)return ''; try { const parsed=new URL(input.replace(/\{number\}|\{n\}/g,'1')); return ['https:','http:'].includes(parsed.protocol)?input:''; } catch { return ''; } };
        const qualityEntries = Object.entries(body.qualities && typeof body.qualities==='object' ? body.qualities : {});
        if (!qualityEntries.length || qualityEntries.length > 12) return sendJson(res, 400, { ok:false, error:'أضف جودة واحدة على الأقل، وبحد أقصى 12 جودة.' });
        const normalized = [];
        const seen = new Set();
        for (const [rawName, rawBase] of qualityEntries) {
          const name=String(rawName||'').trim().slice(0,20), base=validBase(rawBase);
          if(!name||!base||seen.has(name.toLocaleLowerCase('ar'))) return sendJson(res,400,{ok:false,error:'اسم الجودة أو رابط بدايتها غير صالح أو مكرر.'});
          seen.add(name.toLocaleLowerCase('ar')); normalized.push([name,base]);
        }
        const buildUrl=(base,number)=>base.includes('{number}')?base.replaceAll('{number}',String(number)):base.includes('{n}')?base.replaceAll('{n}',String(number)):base+String(number);
        const episodes=Array.from({length:count},(_,index)=>{const number=String(startNumber+index),qualities={};for(const [name,base] of normalized)qualities[name]=buildUrl(base,number);return {number,title:'',duration:'',thumbnailUrl:'',languages:{original:{url:'',qualities}},addedAt:new Date().toISOString()};});
        if (current.session.user.role === 'publisher') {
          const pendingFile=path.join(dataRoot,'shared','anime-pending-episodes.json');let pending=[];try{const saved=JSON.parse(fs.readFileSync(pendingFile,'utf8'));if(Array.isArray(saved))pending=saved;}catch{}
          const categoryPath=Array.isArray(body.categoryPath)?body.categoryPath:String(body.categoryPath||'').split('/').filter(Boolean).map(Number);
          const animeSectionPath=Array.isArray(body.animeSectionPath)?body.animeSectionPath:(body.animeSectionPath?String(body.animeSectionPath).split('/').filter(Boolean).map(Number):[]);
          for(const episode of episodes)pending.push({id:crypto.randomUUID(),categoryPath,animeIndex:Number(body.animeIndex),targetLabel:String(body.targetLabel||'').slice(0,300),animeSectionPath,episode,submittedAt:new Date().toISOString(),submittedBy:current.session.user.name||'SON Publisher'});
          fs.mkdirSync(path.dirname(pendingFile),{recursive:true});const pendingTemp=pendingFile+'.tmp';fs.writeFileSync(pendingTemp,JSON.stringify(pending,null,2),{mode:0o600});fs.renameSync(pendingTemp,pendingFile);
          return sendJson(res,200,{ok:true,pending:true,count:episodes.length,message:'تم إرسال مجموعة الحلقات للمراجعة.'});
        }
        episodeTarget.episodes ||= [];
        const byNumber=new Map(episodeTarget.episodes.map(item=>[String(item.number),item]));
        for(const episode of episodes)byNumber.set(episode.number,episode);
        episodeTarget.episodes=[...byNumber.values()].sort((a,b)=>Number(a.number)-Number(b.number));
      } else if (body.action === 'add-episode') {
        const anime = targetAnime(body);
        const number = String(body.episode?.number || '').trim().slice(0, 12);
        if (!anime || !number || !body.animeSectionPath || String(body.animeSectionPath).trim() === '') return sendJson(res, 400, { ok: false, error: 'اختر قسمًا داخل الأنمي واكتب رقم الحلقة.' });
        const animeSection = body.animeSectionPath !== undefined && String(body.animeSectionPath) !== '' ? targetAnimeSection(anime, body.animeSectionPath) : null;
        if (!animeSection) return sendJson(res, 400, { ok: false, error: 'القسم المحدد للحلقة غير موجود داخل الأنمي.' });
        const episodeTarget = animeSection;
        episodeTarget.episodes ||= [];
        const validMediaUrl = value => {
          const input = String(value || '').trim();
          if (!input) return '';
          if (input.startsWith('/uploads/anime/')) return input;
          try { const parsed = new URL(input); return ['https:','http:'].includes(parsed.protocol) ? parsed.href : ''; } catch { return ''; }
        };
        const incomingLanguages = body.episode?.languages;
        const languages = {};
        if (incomingLanguages && typeof incomingLanguages === 'object') {
          for (const key of ['arabic','original','dubbed','english']) {
            const source = incomingLanguages[key] || {};
            const urlValue = String(source.url || '').trim();
            const url = validMediaUrl(urlValue);
            if (urlValue && !url) return sendJson(res, 400, { ok: false, error: 'رابط النسخة ' + (key === 'arabic' ? 'العربية' : 'الأصلية') + ' غير صالح.' });
            const qualities = {};
            for (const quality of ['144p','240p','360p','480p','540p','720p','1080p','1440p','2160p']) {
              const value = String(source.qualities?.[quality] || '').trim();
              if (!value) continue;
              const valid = validMediaUrl(value);
              if (!valid) return sendJson(res, 400, { ok: false, error: 'رابط جودة ' + quality + ' غير صالح.' });
              qualities[quality] = valid;
            }
            if (url || Object.keys(qualities).length) languages[key] = { url, qualities };
          }
        } else {
          const legacyUrl = String(body.episode?.url || '').trim();
          const legacyUrlValid = validMediaUrl(legacyUrl);
          if (legacyUrl && !legacyUrlValid) return sendJson(res, 400, { ok: false, error: 'رابط الحلقة غير صالح.' });
          const legacyQualities = {};
          for (const quality of ['144p','240p','360p','480p','540p','720p','1080p','1440p','2160p']) {
            const value = String(body.episode?.qualities?.[quality] || '').trim();
            if (!value) continue;
            const valid = validMediaUrl(value);
            if (valid) legacyQualities[quality] = valid;
          }
          if (legacyUrlValid || Object.keys(legacyQualities).length) languages.original = { url: legacyUrlValid, qualities: legacyQualities };
        }
        if (!Object.keys(languages).length) return sendJson(res, 400, { ok: false, error: 'أضف رابطًا أو ملفًا للنسخة العربية أو الأصلية على الأقل.' });
        const thumbnailInput = String(body.episode?.thumbnailUrl || '').trim();
        const thumbnailUrl = validMediaUrl(thumbnailInput);
        if (thumbnailInput && !thumbnailUrl) return sendJson(res, 400, { ok: false, error: 'رابط صورة الحلقة غير صالح.' });
        const title = String(body.episode?.title || '').trim().slice(0, 160);
        const episode = { number, title, duration: String(body.episode?.duration || '').trim().slice(0, 40), thumbnailUrl, languages, addedAt: new Date().toISOString() };
        if (current.session.user.role === 'publisher') {
          const pendingFile = path.join(dataRoot, 'shared', 'anime-pending-episodes.json');
          let pending = [];
          try { const saved = JSON.parse(fs.readFileSync(pendingFile, 'utf8')); if (Array.isArray(saved)) pending = saved; } catch {}
          const requestId = crypto.randomUUID();
          pending.push({
            id: requestId,
            categoryPath: Array.isArray(body.categoryPath) ? body.categoryPath : String(body.categoryPath || '').split('/').filter(Boolean).map(Number),
            animeIndex: Number(body.animeIndex),
            targetLabel: String(body.targetLabel || '').slice(0, 300),
            animeSectionPath: Array.isArray(body.animeSectionPath) ? body.animeSectionPath : (body.animeSectionPath ? String(body.animeSectionPath).split('/').filter(Boolean).map(Number) : []),
            episode,
            submittedAt: new Date().toISOString(),
            submittedBy: current.session.user.name || 'SON Publisher'
          });
          fs.mkdirSync(path.dirname(pendingFile), { recursive: true });
          const pendingTemp = pendingFile + '.tmp';
          fs.writeFileSync(pendingTemp, JSON.stringify(pending, null, 2), { mode: 0o600 });
          fs.renameSync(pendingTemp, pendingFile);
          return sendJson(res, 200, { ok: true, pending: true, requestId, message: 'تم إرسال الحلقة للمراجعة، وهي الآن بانتظار موافقة المشرف.' });
        }
        const existing = episodeTarget.episodes.findIndex(item => String(item.number) === number);
        if (existing >= 0) episodeTarget.episodes[existing] = episode; else episodeTarget.episodes.push(episode);
        episodeTarget.episodes.sort((a,b) => Number(a.number) - Number(b.number));
      } else return sendJson(res, 400, { ok: false, error: 'عملية غير معروفة.' });
      fs.mkdirSync(path.dirname(libraryFile), { recursive: true });
      const temp = libraryFile + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(library, null, 2), { mode: 0o600 });
      fs.renameSync(temp, libraryFile);
      return sendJson(res, 200, { ok: true, library });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر حفظ المكتبة.' }); }
  }

  if (url.pathname === '/api/anime/pending' && req.method === 'GET') {
    const current = currentSession(req);
    if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'مراجعة الحلقات متاحة للمشرف فقط.' });
    const pendingFile = path.join(dataRoot, 'shared', 'anime-pending-episodes.json');
    try {
      const pending = JSON.parse(fs.readFileSync(pendingFile, 'utf8'));
      return sendJson(res, 200, { ok: true, pending: Array.isArray(pending) ? pending : [] });
    } catch { return sendJson(res, 200, { ok: true, pending: [] }); }
  }

  if (url.pathname === '/api/anime/pending/review' && req.method === 'POST') {
    try {
      const current = currentSession(req);
      if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'اعتماد الحلقات متاح للمشرف فقط.' });
      const body = await readBody(req, 20_000);
      const action = body.action === 'approve' ? 'approve' : body.action === 'reject' ? 'reject' : '';
      const id = String(body.id || '');
      if (!action || !/^[a-f0-9-]{36}$/i.test(id)) return sendJson(res, 400, { ok: false, error: 'طلب المراجعة غير صالح.' });
      const pendingFile = path.join(dataRoot, 'shared', 'anime-pending-episodes.json');
      let pending = [];
      try { const saved = JSON.parse(fs.readFileSync(pendingFile, 'utf8')); if (Array.isArray(saved)) pending = saved; } catch {}
      const index = pending.findIndex(item => item.id === id);
      if (index < 0) return sendJson(res, 404, { ok: false, error: 'الحلقة غير موجودة في قائمة الانتظار.' });
      const request = pending[index];
      if (action === 'approve') {
        const libraryFile = path.join(dataRoot, 'shared', 'anime-library.json');
        let library = {};
        try { library = JSON.parse(fs.readFileSync(libraryFile, 'utf8')); } catch {}
        library = normalizeAnimeLibrary(library);
        const category = resolveIndexPath(library.sections, request.categoryPath);
        const animeIndex = Number(request.animeIndex);
        const anime = category && Array.isArray(category.animes) ? category.animes[animeIndex] : null;
        const animeSection = anime && Array.isArray(request.animeSectionPath) && request.animeSectionPath.length
          ? resolveIndexPath(anime.sections || [], request.animeSectionPath) : null;
        const episodeTarget = animeSection || anime;
        if (!episodeTarget) return sendJson(res, 409, { ok: false, error: 'مكان الحلقة لم يعد موجودًا. لم يتم اعتمادها.' });
        episodeTarget.episodes ||= [];
        const episode = { ...request.episode, approvedAt: new Date().toISOString(), approvedBy: current.session.user.name || 'SON Developer' };
        const existing = episodeTarget.episodes.findIndex(item => String(item.number) === String(episode.number));
        if (existing >= 0) episodeTarget.episodes[existing] = episode; else episodeTarget.episodes.push(episode);
        episodeTarget.episodes.sort((a,b) => Number(a.number) - Number(b.number));
        fs.mkdirSync(path.dirname(libraryFile), { recursive: true });
        const libraryTemp = libraryFile + '.tmp';
        fs.writeFileSync(libraryTemp, JSON.stringify(library, null, 2), { mode: 0o600 });
        fs.renameSync(libraryTemp, libraryFile);
      }
      pending.splice(index, 1);
      fs.mkdirSync(path.dirname(pendingFile), { recursive: true });
      const pendingTemp = pendingFile + '.tmp';
      fs.writeFileSync(pendingTemp, JSON.stringify(pending, null, 2), { mode: 0o600 });
      fs.renameSync(pendingTemp, pendingFile);
      return sendJson(res, 200, { ok: true, action, remaining: pending.length });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر مراجعة الحلقة.' }); }
  }

  if (url.pathname === '/api/anime/library' && req.method === 'GET') {
    const libraryFile = path.join(dataRoot, 'shared', 'anime-library.json');
    try {
      const library = normalizeAnimeLibrary(JSON.parse(fs.readFileSync(libraryFile, 'utf8')));
      res.setHeader('cache-control', 'private, max-age=60');
      return sendJson(res, 200, { ok: true, library: library && typeof library === 'object' ? library : {} });
    } catch { return sendJson(res, 200, { ok: true, library: { sections: [] } }); }
  }
  const guessRoundImage = url.pathname.match(/^\/api\/guess-round-image\/([a-f0-9]{32})$/);
  if (guessRoundImage && req.method === 'GET') {
    const gameRoom = [...rooms.values()].find(item => item.gameState?.gameType === 'guess' && item.gameState.secret?.imageKey === guessRoundImage[1]);
    const imageName = gameRoom?.gameState?.secret?.imageFile;
    if (!imageName || path.basename(imageName) !== imageName || !/\.(jpe?g|png|webp)$/i.test(imageName)) return sendJson(res, 404, { ok: false, error: 'صورة الجولة غير متاحة.' });
    const imagePath = path.join(guessImageDir, imageName);
    return fs.readFile(imagePath, (error, data) => {
      if (error) return sendJson(res, 404, { ok: false, error: 'صورة الجولة غير متاحة.' });
      const ext = path.extname(imagePath).toLowerCase();
      res.writeHead(200, { 'content-type': ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg', 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff' });
      res.end(data);
    });
  }
  if (url.pathname === '/api/yugioh/cards' && req.method === 'GET') {
    const query = String(url.searchParams.get('q') || '').trim().slice(0, 80);
    const offset = Number(url.searchParams.get('offset') || 0);
    if (query.length === 1) return sendJson(res, 400, { ok: false, error: 'اكتب حرفين على الأقل أو اترك البحث فارغًا لتصفح كل البطاقات.' });
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100_000 || offset % YUGIOH_PAGE_SIZE !== 0) return sendJson(res, 400, { ok: false, error: 'رقم صفحة البطاقات غير صالح.' });
    try { return sendJson(res, 200, { ok: true, ...(await getYugiohPage(query, offset)) }); }
    catch { return sendJson(res, 502, { ok: false, error: 'قاعدة البطاقات غير متاحة الآن ولا توجد نسخة محفوظة لهذه الصفحة.' }); }
  }
  const yugiohImageMatch = url.pathname.match(/^\/api\/yugioh\/card-image\/(\d+)$/);
  if (yugiohImageMatch && req.method === 'GET') {
    const imageId = Number(yugiohImageMatch[1]);
    if (!Number.isSafeInteger(imageId) || imageId <= 0 || imageId > 100_000_000) return sendJson(res, 400, { ok: false });
    const small = url.searchParams.get('size') === 'small';
    const cacheFile = path.join(yugiohImageCacheDir, imageId + (small ? '-small' : '') + '.jpg');
    const sendImage = buffer => { res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=2592000', 'x-content-type-options': 'nosniff' }); res.end(buffer); };
    try { return sendImage(fs.readFileSync(cacheFile)); } catch {}
    try {
      const upstream = 'https://images.ygoprodeck.com/images/cards' + (small ? '_small' : '') + '/' + imageId + '.jpg';
      const response = await fetch(upstream, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) return sendJson(res, 404, { ok: false, error: 'صورة البطاقة غير متاحة.' });
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length > 4_000_000) return sendJson(res, 413, { ok: false, error: 'حجم صورة البطاقة أكبر من المسموح.' });
      fs.mkdirSync(yugiohImageCacheDir, { recursive: true });
      fs.writeFileSync(cacheFile + '.tmp', buffer, { mode: 0o600 }); fs.renameSync(cacheFile + '.tmp', cacheFile);
      trimYugiohImageCache();
      return sendImage(buffer);
    } catch { return sendJson(res, 502, { ok: false, error: 'تعذر تحميل صورة البطاقة.' }); }
  }


  if (url.pathname === '/api/whatsapp/install/request' && req.method === 'POST') {
    if (!sameOriginRequest(req)) return sendJson(res, 403, { ok: false, error: 'مصدر الطلب غير موثوق.' });
    const current = currentSession(req);
    if (!current || !['player', 'developer'].includes(current.session.user?.role)) {
      return sendJson(res, 401, { ok: false, error: 'يجب تسجيل الدخول إلى حساب SON قبل ربط رقم واتساب.' });
    }
    const accountKey = accountKeyForUser(current.session.user);
    const account = accountRecordForUser(current.session.user);
    if (!account) return sendJson(res, 401, { ok: false, error: 'حساب SON غير موجود. سجّل الدخول مرة أخرى.' });
    const usage = getDailyLinkUsage(account);
    if (usage.remaining <= 0) return sendJson(res, 429, { ok: false, error: 'وصلت إلى الحد اليومي: 3 أرقام مرتبطة بنجاح. تتجدد الحصة حسب توقيت القاهرة، والأيام غير المستخدمة لا تُرحّل.' });
    const pending = pendingInstallByAccount.get(accountKey);
    if (pending && pending.expiresAt > Date.now()) return sendJson(res, 409, { ok: false, error: 'لديك عملية ربط قيد التنفيذ. أكملها أولًا أو انتظر انتهاء صلاحيتها.' });
    if (pending) pendingInstallByAccount.delete(accountKey);
    if (webInstallRateLimited(clientAddress(req))) return sendJson(res, 429, { ok: false, error: 'طلبات ربط كثيرة من هذا الاتصال. انتظر 10 دقائق قبل المحاولة التالية.' });
    try {
      const body = await readBody(req, 4_000);
      const requestId = crypto.randomUUID();
      const started = await requestWebWhatsAppPairing(body.number, requestId, current.hash, config);
      pendingInstallByAccount.set(accountKey, { requestId, expiresAt: Date.now() + 10 * 60_000 });
      return sendJson(res, 202, { ok: true, requestId, number: started.number, status: started.status, usage });
    } catch (error) {
      return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر بدء طلب الربط.' });
    }
  }

  if (url.pathname === '/api/whatsapp/install/status' && req.method === 'GET') {
    const current = currentSession(req);
    if (!current) return sendJson(res, 401, { ok: false, error: 'ابدأ طلب التنصيب من هذه الصفحة أولاً.' });
    const requestId = String(url.searchParams.get('id') || '');
    const status = await getWebWhatsAppPairingStatus(requestId, current.hash, config);
    if (!status) return sendJson(res, 404, { ok: false, error: 'طلب الربط غير موجود في جلستك.' });
    if (status.status === 'expired') {
      const key = accountKeyForUser(current.session.user);
      if (pendingInstallByAccount.get(key)?.requestId === requestId) pendingInstallByAccount.delete(key);
    }
    return sendJson(res, 200, { ok: true, ...status });
  }

  if (url.pathname === '/api/whatsapp/install/role' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current) return sendJson(res, 401, { ok: false, error: 'جلسة التنصيب غير موجودة. ابدأ طلبًا جديدًا.' });
    if (!sameOriginRequest(req)) return sendJson(res, 403, { ok: false, error: 'مصدر الطلب غير موثوق.' });
    try {
      const body = await readBody(req, 4_000);
      if (body.role === 'bot' && current.session.user?.role !== 'developer') {
        return sendJson(res, 403, { ok: false, error: 'تعيين الرقم الأساسي محجوز للمطور؛ يمكنك ربط رقمك كرقم إضافي.' });
      }
      if (!['player', 'developer'].includes(current.session.user?.role)) return sendJson(res, 403, { ok: false, error: 'يلزم حساب SON فعّال لإكمال الربط.' });
      const accountKey = accountKeyForUser(current.session.user);
      const account = accountRecordForUser(current.session.user);
      if (!account) return sendJson(res, 401, { ok: false, error: 'تعذر تحديد حساب SON الحالي.' });
      const usage = getDailyLinkUsage(account);
      if (usage.remaining <= 0) return sendJson(res, 429, { ok: false, error: 'انتهت حصتك اليومية قبل إكمال الربط. لم يتم حفظ الرقم.' });
      const result = await finishWebWhatsAppPairing(body.requestId, current.hash, body.role, config);
      recordSuccessfulWhatsAppLink(account, result.number);
      account.updatedAt = new Date().toISOString();
      persistUsers();
      if (pendingInstallByAccount.get(accountKey)?.requestId === body.requestId) pendingInstallByAccount.delete(accountKey);
      return sendJson(res, 200, { ok: true, number: result.number, role: result.role, usage: getDailyLinkUsage(account) });
    } catch (error) {
      return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر حفظ اختيار الرقم.' });
    }
  }

  if (url.pathname === '/api/whatsapp/install/resend' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current || !['player', 'developer'].includes(current.session.user?.role)) return sendJson(res, 401, { ok: false, error: 'سجّل الدخول إلى حساب SON أولًا.' });
    if (!sameOriginRequest(req)) return sendJson(res, 403, { ok: false, error: 'مصدر الطلب غير موثوق.' });
    try {
      const body = await readBody(req, 4_000);
      const result = await resendWebWhatsAppPairing(String(body.requestId || ''), current.hash, config);
      return sendJson(res, 200, { ok: true, ...result });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر إعادة إرسال الكود.' }); }
  }

  if (url.pathname === '/api/whatsapp/install/cancel' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current || !['player', 'developer'].includes(current.session.user?.role)) return sendJson(res, 401, { ok: false, error: 'سجّل الدخول إلى حساب SON أولًا.' });
    if (!sameOriginRequest(req)) return sendJson(res, 403, { ok: false, error: 'مصدر الطلب غير موثوق.' });
    try {
      const body = await readBody(req, 4_000);
      const result = await cancelWebWhatsAppPairing(String(body.requestId || ''), current.hash, config);
      const key = accountKeyForUser(current.session.user);
      if (pendingInstallByAccount.get(key)?.requestId === body.requestId) pendingInstallByAccount.delete(key);
      return sendJson(res, 200, { ok: true, ...result });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر إلغاء طلب الربط.' }); }
  }

  if (url.pathname === '/api/whatsapp/install/linked' && req.method === 'GET') {
    const current = currentSession(req);
    if (!current || !['player', 'developer'].includes(current.session.user?.role)) return sendJson(res, 401, { ok: false, error: 'سجّل الدخول إلى حساب SON أولًا.' });
    const all = listWhatsAppInstances(config);
    const isDeveloper = current.session.user.role === 'developer';
    const account = accountRecordForUser(current.session.user);
    const ownedNumbers = new Set(Array.isArray(account?.whatsappNumbers) ? account.whatsappNumbers : []);
    const instances = (isDeveloper ? all : all.filter(item => ownedNumbers.has(item.number)))
      .map(item => ({ number: item.number, primary: item.primary, running: item.running, enabled: item.enabled }));
    return sendJson(res, 200, {
      ok: true, canControl: isDeveloper,
      primaryNumber: instances.find(item => item.primary)?.number || '',
      instances, usage: getDailyLinkUsage(account)
    });
  }

  if (url.pathname === '/api/whatsapp/install/control' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'التحكم في أرقام واتساب متاح للمطور فقط.' });
    if (!sameOriginRequest(req)) return sendJson(res, 403, { ok: false, error: 'مصدر الطلب غير موثوق.' });
    try {
      const body = await readBody(req, 4_000);
      const action = String(body.action || '');
      const number = String(body.number || '');
      let affected = 0;
      if (action === 'startAll') {
        for (const item of listWhatsAppInstances(config)) { await startWhatsAppNumber(item.number, config); affected++; }
      } else if (action === 'stopAll') {
        affected = await stopWhatsApp() ? listWhatsAppInstances(config).length : 0;
      } else if (action === 'restartAll') {
        affected = await restartWhatsApp(config);
      } else if (/^[0-9]{7,15}$/.test(number) && action === 'start') {
        await startWhatsAppNumber(number, config); affected = 1;
      } else if (/^[0-9]{7,15}$/.test(number) && action === 'stop') {
        await stopWhatsAppNumber(number, config); affected = 1;
      } else if (/^[0-9]{7,15}$/.test(number) && action === 'restart') {
        await restartWhatsAppNumber(number, config); affected = 1;
      } else if (/^[0-9]{7,15}$/.test(number) && action === 'primary') {
        await setPrimaryWhatsApp(number, config); affected = 1;
      } else if (/^[0-9]{7,15}$/.test(number) && action === 'unlink') {
        await unlinkWhatsApp(number, config);
        const account = accountRecordForUser(current.session.user);
        if (Array.isArray(account?.whatsappNumbers)) account.whatsappNumbers = account.whatsappNumbers.filter(item => item !== number);
        if (account) { account.updatedAt = new Date().toISOString(); persistUsers(); }
        affected = 1;
      } else {
        return sendJson(res, 400, { ok: false, error: 'طلب تحكم غير صالح.' });
      }
      return sendJson(res, 200, { ok: true, affected, instances: listWhatsAppInstances(config).map(item => ({ number: item.number, primary: item.primary, running: item.running, enabled: item.enabled })) });
    } catch (error) {
      return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر تنفيذ التحكم.' });
    }
  }

  if (url.pathname === '/api/auth/google' && req.method === 'GET') {
    const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    const redirectUri = googleRedirectUri(req);
    const returnTo = url.searchParams.get('next') === '/' ? '/' : '/install.html';
    if (!clientId || !String(process.env.GOOGLE_CLIENT_SECRET || '').trim() || !redirectUri) return redirectInstall(res, 'google_not_configured', returnTo);
    const state = crypto.randomBytes(32).toString('hex');
    const verifier = crypto.randomBytes(32).toString('base64url');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    googleOAuthStates.set(state, { verifier, returnTo, createdAt: Date.now(), expiresAt: Date.now() + 10 * 60_000 });
    for (const [key, value] of googleOAuthStates) if (value.expiresAt <= Date.now()) googleOAuthStates.delete(key);
    const target = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.searchParams.set('client_id', clientId);
    target.searchParams.set('redirect_uri', redirectUri);
    target.searchParams.set('response_type', 'code');
    target.searchParams.set('scope', 'openid email profile');
    target.searchParams.set('state', state);
    target.searchParams.set('code_challenge', challenge);
    target.searchParams.set('code_challenge_method', 'S256');
    target.searchParams.set('prompt', 'select_account');
    res.writeHead(302, { location: target.href, 'cache-control': 'no-store' });
    return res.end();
  }

  if (url.pathname === '/api/auth/google/callback' && req.method === 'GET') {
    const state = String(url.searchParams.get('state') || '');
    const pending = googleOAuthStates.get(state);
    googleOAuthStates.delete(state);
    if (!pending || pending.expiresAt <= Date.now()) return redirectInstall(res, 'google_login_failed');
    if (!url.searchParams.get('code')) return redirectInstall(res, 'google_login_failed', pending.returnTo);
    try {
      const clientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
      const redirectUri = googleRedirectUri(req);
      const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code: String(url.searchParams.get('code')), client_id: clientId, client_secret: clientSecret,
          redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: pending.verifier
        }), signal: AbortSignal.timeout(15_000)
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok || !tokens.id_token) throw new Error('Google token exchange failed.');
      const verifyResponse = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(tokens.id_token), { signal: AbortSignal.timeout(15_000) });
      const identity = await verifyResponse.json();
      const validIssuer = ['accounts.google.com', 'https://accounts.google.com'].includes(identity.iss);
      const verifiedEmail = identity.email_verified === true || identity.email_verified === 'true';
      if (!verifyResponse.ok || identity.aud !== clientId || !validIssuer || Number(identity.exp) * 1000 <= Date.now() ||
          !verifiedEmail || !identity.sub || !identity.email) throw new Error('Google identity could not be verified.');
      let accountKey = Object.keys(users).find(key => users[key]?.googleSub === String(identity.sub));
      if (!accountKey) {
        const baseName = safeName(identity.name || String(identity.email).split('@')[0]);
        let candidate = baseName;
        let suffix = 1;
        while (users[normalizeAccountName(candidate)]) {
          candidate = safeName(baseName.slice(0, 25) + ' ' + suffix++);
        }
        accountKey = normalizeAccountName(candidate);
        users[accountKey] = { name: candidate, email: String(identity.email).toLowerCase(), googleSub: String(identity.sub), createdAt: new Date().toISOString() };
        persistUsers();
      }
      const account = users[accountKey];
      createSession(res, { name: account.name, role: 'player', accountKey, authProvider: 'google' });
      return redirectInstall(res, '', pending.returnTo);
    } catch (error) {
      console.warn('Google sign-in failed:', error?.message || error);
      return redirectInstall(res, 'google_login_failed', pending.returnTo);
    }
  }

  if (url.pathname === '/api/auth/developer' && req.method === 'POST') {
    try {
      const body = await readBody(req, 256_000);
      const password = typeof body.password === 'string' ? body.password : '';
      const configuredPassword = String(process.env.DEV_LOGIN_PASSWORD || '').trim();
      const ip = clientAddress(req);
      const rateLimitKey = ip + ':developer';
      if (!configuredPassword) return sendJson(res, 503, { ok: false, error: 'حساب المطور غير مُعدّ. أضف DEV_LOGIN_PASSWORD في إعدادات الاستضافة.' });
      if (authRateLimited(rateLimitKey)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة غير صحيحة. انتظر 15 دقيقة ثم حاول مجددًا.' });
      const supplied = Buffer.from(password, 'utf8');
      const expected = Buffer.from(configuredPassword, 'utf8');
      const valid = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
      if (!valid) { recordAuthFailure(rateLimitKey); return sendJson(res, 401, { ok: false, error: 'رقم المطور غير صحيح.' }); }
      clearAuthFailures(rateLimitKey);
      const user = { name: 'SON Developer', role: 'developer', accountKey: '__developer__' }; createSession(res, user);
      return sendJson(res, 200, { ok: true, user });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر تنفيذ الطلب.' }); }
  }

  if (url.pathname === '/api/auth/publisher' && req.method === 'POST') {
    try {
      const body = await readBody(req, 256_000);
      const password = typeof body.password === 'string' ? body.password : '';
      const configuredPassword = String(process.env.PUBLISHER_LOGIN_PASSWORD || '').trim();
      const ip = clientAddress(req);
      const rateLimitKey = ip + ':publisher';
      if (!configuredPassword) return sendJson(res, 503, { ok: false, error: 'حساب الناشر غير مُعدّ. أضف PUBLISHER_LOGIN_PASSWORD في إعدادات الاستضافة.' });
      if (authRateLimited(rateLimitKey)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة غير صحيحة. انتظر 15 دقيقة ثم حاول مجددًا.' });
      const supplied = Buffer.from(password, 'utf8');
      const expected = Buffer.from(configuredPassword, 'utf8');
      const valid = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
      if (!valid) { recordAuthFailure(rateLimitKey); return sendJson(res, 401, { ok: false, error: 'كلمة سر الناشر غير صحيحة.' }); }
      clearAuthFailures(rateLimitKey);
      const user = { name: 'SON Publisher', role: 'publisher' }; createSession(res, user);
      return sendJson(res, 200, { ok: true, user });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر تنفيذ الطلب.' }); }
  }

  if ((url.pathname === '/api/auth/register' || url.pathname === '/api/auth/login') && req.method === 'POST') {
    try {
      const body = await readBody(req, 4_000);
      const rawName = String(body.name || '').trim();
      const name = safeName(rawName);
      const password = typeof body.password === 'string' ? body.password : '';
      const normalized = normalizeAccountName(name);
      const ip = clientAddress(req);
      const rateLimitKey = ip + ':' + normalized;
      if (rawName.length < 2 || rawName.length > 32 || /[\u0000-\u001f<>]/.test(rawName)) return sendJson(res, 400, { ok: false, error: 'الاسم يجب أن يكون من حرفين إلى 32 حرفًا.' });
      if (password.length < 8 || password.length > 128) return sendJson(res, 400, { ok: false, error: 'كلمة السر يجب أن تكون من 8 إلى 128 حرفًا.' });
      if (authRateLimited(rateLimitKey)) return sendJson(res, 429, { ok: false, error: 'محاولات كثيرة غير صحيحة. انتظر 15 دقيقة ثم حاول مجددًا.' });
      if (url.pathname.endsWith('/register')) {
        if (users[normalized]) return sendJson(res, 409, { ok: false, error: 'الاسم مستخدم بالفعل. اختر اسمًا آخر أو سجّل الدخول.' });
        users[normalized] = { name, ...passwordRecord(password), createdAt: new Date().toISOString() };
        persistUsers();
        clearAuthFailures(rateLimitKey);
        const user = { name: users[normalized].name, role: 'player', accountKey: normalized, authProvider: 'password' }; createSession(res, user);
        return sendJson(res, 201, { ok: true, user });
      }
      const account = users[normalized];
      if (!account || !verifyPassword(password, account)) {
        recordAuthFailure(rateLimitKey);
        return sendJson(res, 401, { ok: false, error: 'الاسم أو كلمة السر غير صحيحة.' });
      }
      clearAuthFailures(rateLimitKey);
      const user = { name: account.name, role: 'player', accountKey: normalized, authProvider: account.googleSub ? 'google' : 'password' }; createSession(res, user);
      return sendJson(res, 200, { ok: true, user });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر تنفيذ الطلب.' }); }
  }

  if (url.pathname === '/api/auth/guest' && req.method === 'POST') {
    let body;
    try { body = await readBody(req); } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name || name.length > 32 || /[\u0000-\u001f<>]/.test(name)) return sendJson(res, 400, { ok: false, error: 'اكتب اسمًا صالحًا من 1 إلى 32 حرفًا.' });
    const user = { name, role: 'guest' };
    createSession(res, user);
    return sendJson(res, 200, { ok: true, user });
  }

  if (url.pathname === '/api/auth/me' && req.method === 'GET') {
    const current = currentSession(req);
    if (!current) return sendJson(res, 401, { ok: false, error: 'لا توجد جلسة دخول محفوظة.' });
    return sendJson(res, 200, { ok: true, user: current.session.user });
  }
  if (url.pathname === '/api/auth/logout' && req.method === 'POST') {
    clearSession(req, res);
    return sendJson(res, 200, { ok: true });
  }
  if (url.pathname === '/api/bot/simulator' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, groups: commandPreviewGroups, hiddenOtherPreview });
  }
  if (url.pathname === '/api/bot/contact' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, ...readPublicDeveloperContact() });
  }
  if (url.pathname === '/api/developer/command-previews' && req.method === 'GET') {
    const current = currentSession(req);
    if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'معاينة الأوامر متاحة لحساب المطور فقط.' });
    return sendJson(res, 200, { ok: true, groups: commandPreviewGroups, hiddenOtherPreview });
  }

  if (url.pathname === '/api/bot/theme' && req.method === 'GET') {
    const theme = readBotTheme();
    return sendJson(res, 200, { ok: true, theme });
  }
  if (url.pathname === '/api/bot/theme' && req.method === 'POST') {
    const current = currentSession(req);
    if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'تعديل شكل البوت متاح لحساب المطور فقط.' });
    try {
      const body = await readBody(req, 4_000);
      const validColor = value => /^#[0-9a-f]{6}$/i.test(String(value || ''));
      const theme = {
        botName: String(body.botName || 'SON Bot').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 32) || 'SON Bot',
        accent: validColor(body.accent) ? body.accent : '#5bd6a2',
        botBubble: validColor(body.botBubble) ? body.botBubble : '#24344b',
        userBubble: validColor(body.userBubble) ? body.userBubble : '#285c50',
        buttonRadius: Math.max(6, Math.min(24, Number(body.buttonRadius) || 12)),
        messageHeader: String(body.messageHeader || '').replace(/[<>\u0000-\u001f]/g, '').slice(0, 180),
        messageFooter: String(body.messageFooter || '').replace(/[<>\u0000-\u001f]/g, '').slice(0, 180),
        applyLiveFormatting: body.applyLiveFormatting !== false,
        commandLabels: body.commandLabels && typeof body.commandLabels === 'object' && !Array.isArray(body.commandLabels)
          ? Object.fromEntries(Object.entries(body.commandLabels).slice(0, 120).map(([key, value]) => [String(key).slice(0, 60), String(value || '').replace(/[<>\\u0000-\\u001f]/g, '').slice(0, 60)]))
          : {},
        responses: body.responses && typeof body.responses === 'object' && !Array.isArray(body.responses)
          ? Object.fromEntries(Object.entries(body.responses).slice(0, 120).map(([key, value]) => [String(key).slice(0, 60), String(value || '').replace(/[<>\\u0000-\\u001f]/g, '').slice(0, 2000)]))
          : {},
        commandOrder: body.commandOrder && typeof body.commandOrder === 'object' && !Array.isArray(body.commandOrder)
          ? Object.fromEntries(Object.entries(body.commandOrder).slice(0, 2).map(([mode, list]) => [mode, Array.isArray(list) ? list.slice(0, 120).map(value => String(value).slice(0, 60)) : []]))
          : {}
      };
      fs.mkdirSync(path.dirname(botThemeFile), { recursive: true });
      const temp = botThemeFile + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(theme, null, 2), { mode: 0o600 });
      fs.renameSync(temp, botThemeFile);
      return sendJson(res, 200, { ok: true, theme });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر حفظ شكل البوت.' }); }
  }

  if (url.pathname === '/api/links' && req.method === 'GET') return sendJson(res, 200, { ok: true, links });
  if (url.pathname === '/api/links' && req.method === 'POST') {
    try {
      const current = currentSession(req);
      if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'إدارة الروابط متاحة لحساب المطور فقط.' });
      const body = await readBody(req, 4_000);
      const title = String(body.title || '').trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 48);
      const author = String(body.author || '').trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 32);
      let parsed; try { parsed = new URL(String(body.url || '').trim()); } catch {}
      if (title.length < 2 || author.length < 2 || !parsed || !['https:', 'http:'].includes(parsed.protocol)) return sendJson(res, 400, { ok: false, error: 'أدخل اسمًا واسم مطور ورابط HTTP أو HTTPS صحيحًا.' });
      const entry = { id: crypto.randomUUID(), title, author, url: parsed.href, createdAt: new Date().toISOString() };
      links.unshift(entry); links = links.slice(0, 100); persistLinks();
      return sendJson(res, 201, { ok: true, link: entry, links });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر حفظ الرابط.' }); }
  }
  if (url.pathname.startsWith('/api/links/') && req.method === 'PATCH') {
    try {
      const current = currentSession(req);
      if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'إدارة الروابط متاحة لحساب المطور فقط.' });
      const id = decodeURIComponent(url.pathname.slice('/api/links/'.length)), existing = links.find(item => item.id === id);
      if (!existing) return sendJson(res, 404, { ok: false, error: 'الرابط غير موجود.' });
      const body = await readBody(req, 4_000);
      const title = String(body.title || '').trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 48);
      const author = String(body.author || '').trim().replace(/[\u0000-\u001f<>]/g, '').slice(0, 32);
      let parsed; try { parsed = new URL(String(body.url || '').trim()); } catch {}
      if (title.length < 2 || author.length < 2 || !parsed || !['https:', 'http:'].includes(parsed.protocol)) return sendJson(res, 400, { ok: false, error: 'بيانات الرابط غير صحيحة.' });
      Object.assign(existing, { title, author, url: parsed.href, updatedAt: new Date().toISOString() }); persistLinks();
      return sendJson(res, 200, { ok: true, links });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'تعذر تعديل الرابط.' }); }
  }
  if (url.pathname.startsWith('/api/links/') && req.method === 'DELETE') {
    const current = currentSession(req);
    if (!current || current.session.user?.role !== 'developer') return sendJson(res, 403, { ok: false, error: 'إدارة الروابط متاحة لحساب المطور فقط.' });
    const id = decodeURIComponent(url.pathname.slice('/api/links/'.length)), previousLength = links.length;
    links = links.filter(item => item.id !== id);
    if (links.length === previousLength) return sendJson(res, 404, { ok: false, error: 'الرابط غير موجود.' });
    persistLinks(); return sendJson(res, 200, { ok: true, links });
  }

  if (url.pathname === '/api/session' && req.method === 'POST') {
    try {
      const payload = await readBody(req, 32_000);
      const user = verifyTelegramInitData(payload.initData);
      if (!user) return sendJson(res, 401, { ok: false, error: 'افتح الألعاب من زر WABAM داخل تيليجرام.' });
      return sendJson(res, 200, { ok: true, user });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message || 'طلب غير صالح.' }); }
  }

  if (url.pathname === '/api/rooms/create' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      if (!validPeerId(body.peerId)) return sendJson(res, 400, { ok: false, error: 'معرّف اللاعب غير صالح.' });
      cleanupRooms();
      const code = makeRoomCode(), now = new Date().toISOString();
      const selectedGame = ['ludo','chess','xo','duel','guess','spy','yugioh'].includes(body.game) ? body.game : 'ludo';
      const room = { code, ownerId: body.peerId, createdAt: now, updatedAt: Date.now(), members: new Map(), messages: [], game: selectedGame, gameState: null, clients: new Set() };
      room.members.set(body.peerId, { peerId: body.peerId, name: safeName(body.name), role: 'player', online: true, joinedAt: now });
      const memberToken = issueRoomToken(room, body.peerId);
      rooms.set(code, room); persistRooms();
      return sendJson(res, 201, { ok: true, room: roomSnapshot(room, body.peerId), memberToken });
    } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
  }

  const roomMatch = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})(?:\/(events|join|messages|signal|leave|close|match|reactions|game))?$/);
  if (roomMatch) {
    const code = roomMatch[1], action = roomMatch[2] || 'state', room = findRoom(code);
    if (!room) return sendJson(res, 404, { ok: false, error: 'الغرفة غير موجودة أو انتهت صلاحيتها.' });

    if (action === 'join' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        if (!validPeerId(body.peerId)) return sendJson(res, 400, { ok: false, error: 'معرّف اللاعب غير صالح.' });
        const requestedRole = body.role === 'viewer' ? 'viewer' : 'player';
        const existing = room.members.get(body.peerId);
        if (existing && !verifyRoomToken(room, body.peerId, body.token)) {
          return sendJson(res, 403, { ok: false, error: 'لا يمكن استعادة هوية هذا العضو دون رمز جلسته السابق.' });
        }
        // Once a match starts, every new arrival is a spectator automatically.
        // Existing members keep their current role until the match is over.
        const matchPlaying = room.match?.status === 'playing' || isRoomGamePlaying(room.gameState);
        const role = existing
          ? (matchPlaying ? (existing.role || 'player') : requestedRole)
          : (matchPlaying ? 'viewer' : requestedRole);
        const playerSeats = [...room.members.values()].filter(member => (member.role || 'player') === 'player').length;
        if (existing && role === 'player' && (existing.role || 'player') !== 'player' && playerSeats >= roomSeatCapacity(room.game)) return sendJson(res, 409, { ok: false, error: 'وصلت الغرفة إلى عدد مقاعد اللاعبين المسموح لهذه اللعبة.' });
        if (!existing && role === 'player' && playerSeats >= roomSeatCapacity(room.game)) return sendJson(res, 409, { ok: false, error: 'وصلت الغرفة إلى عدد مقاعد اللاعبين المسموح لهذه اللعبة.' });
        const member = existing || { peerId: body.peerId, joinedAt: new Date().toISOString() };
        if (room.match?.status === 'playing' && existing && (member.role || 'player') !== role) return sendJson(res, 409, { ok: false, error: 'لا يمكن تغيير دورك أثناء المباراة.' });
        member.name = safeName(body.name || member.name); member.role = role; member.online = true;
        room.members.set(body.peerId, member);
        const memberToken = existing ? body.token : issueRoomToken(room, body.peerId);
        touch(room); persistRooms(); emitPresence(room);
        return sendJson(res, 200, { ok: true, room: roomSnapshot(room, body.peerId), memberToken });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    const peerId = url.searchParams.get('peerId') || '';
    if (action === 'events' && req.method === 'GET') {
      if (!validPeerId(peerId) || !verifyRoomToken(room, peerId, url.searchParams.get('token'))) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة. انضم مرة أخرى.' });
      room.members.get(peerId).online = true; touch(room); persistRooms();
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', 'access-control-allow-origin': '*' });
      res.write('retry: 2500\n\n');
      const client = { peerId, res }; room.clients.add(client);
      res.write('data: ' + JSON.stringify({ type: 'snapshot', room: roomSnapshot(room, peerId) }) + '\n\n');
      const heartbeat = setInterval(() => { try { res.write(': keep-alive\n\n'); } catch {} }, 20_000);
      res.on('close', () => {
        clearInterval(heartbeat); room.clients.delete(client);
        const member = room.members.get(peerId);
        const anotherTabIsConnected = [...room.clients].some(item => item.peerId === peerId);
        if (member && !anotherTabIsConnected) { member.online = false; touch(room); persistRooms(); emitPresence(room); }
      });
      return;
    }

    if (action === 'match' && (req.method === 'POST' || req.method === 'GET')) {
      try {
        if (req.method === 'GET') return sendJson(res, 200, { ok: true, match: room.match || null });
        const body = await readBody(req);
        if (!room.members.has(body.peerId) || !room.members.get(body.peerId).online || !verifyRoomToken(room, body.peerId, body.token)) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة. انضم مرة أخرى.' });
        if (body.action === 'start') {
          if (body.peerId !== room.ownerId) return sendJson(res, 403, { ok: false, error: 'صاحب الغرفة فقط يستطيع بدء البطولة.' });
          if (room.match?.status === 'playing') return sendJson(res, 409, { ok: false, error: 'هناك مواجهة جارية بالفعل.' });
          const players = [...room.members.values()].filter(member => member.online && (member.role || 'player') === 'player').map(member => member.peerId);
          const playersPerMatch = Number(body.playersPerMatch) === 3 ? 3 : 2;
          if (playersPerMatch === 3 && room.game === 'chess') return sendJson(res, 400, { ok: false, error: 'الشطرنج التقليدي يدعم لاعبين فقط. اختر اللودو أو لعبة جماعية للمواجهة الثلاثية.' });
          if (players.length < playersPerMatch) return sendJson(res, 400, { ok: false, error: playersPerMatch === 3 ? 'المواجهة الثلاثية تحتاج ثلاثة لاعبين على الأقل؛ المشاهدون لا يدخلون المباراة.' : 'تحتاج الغرفة إلى لاعبين اثنين على الأقل؛ المشاهدون لا يدخلون المباراة.' });
          for (let i = players.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [players[i], players[j]] = [players[j], players[i]]; }
          room.match = { status: 'playing', playersPerMatch, current: players.slice(0, playersPerMatch), queue: players.slice(playersPerMatch), history: [], round: 1, championId: null, turnId: players[0] };
        } else if (body.action === 'pass-turn') {
          const match = room.match;
          if (!match || match.status !== 'playing' || !match.current?.includes(body.peerId)) return sendJson(res, 409, { ok: false, error: 'لا توجد مباراة نشطة لك.' });
          if (match.turnId !== body.peerId) return sendJson(res, 403, { ok: false, error: 'ليس دورك الآن.' });
          const currentIndex = match.current.indexOf(body.peerId);
          match.turnId = match.current[(currentIndex + 1) % match.current.length];
        } else if (body.action === 'winner') {
          if (body.peerId !== room.ownerId) return sendJson(res, 403, { ok: false, error: 'صاحب الغرفة فقط يستطيع تسجيل الفائز.' });
          const match = room.match;
          if (!match || match.status !== 'playing' || !match.current?.includes(body.winnerId)) return sendJson(res, 409, { ok: false, error: 'لا توجد مواجهة نشطة بهذا اللاعب.' });
          const loserIds = match.current.filter(id => id !== body.winnerId);
          match.history.push({ winnerId: body.winnerId, loserId: loserIds[0] || null, loserIds, round: match.round });
          const nextOpponents = match.queue.splice(0, Math.max(1, (match.playersPerMatch || 2) - 1));
          if (nextOpponents.length) { match.current = [body.winnerId, ...nextOpponents]; match.round += 1; match.turnId = match.current[0]; }
          else { match.current = []; match.status = 'finished'; match.championId = body.winnerId; match.turnId = null; }
        } else return sendJson(res, 400, { ok: false, error: 'إجراء بطولة غير صالح.' });
        touch(room); persistRooms(); emit(room, { type: 'tournament', match: room.match });
        return sendJson(res, 200, { ok: true, match: room.match });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'game' && req.method === 'POST') {
      try {
        const body = await readBody(req, 64_000), member = room.members.get(body.peerId);
        if (!member || !member.online || !verifyRoomToken(room, body.peerId, body.token)) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة.' });
        if (body.action === 'select') {
          if (body.peerId !== room.ownerId) return sendJson(res, 403, { ok: false, error: 'صاحب الغرفة فقط يختار اللعبة.' });
          if ((member.role || 'player') !== 'player') return sendJson(res, 403, { ok: false, error: 'المشاهد لا يستطيع تغيير إعدادات اللعبة.' });
          if (isRoomGamePlaying(room.gameState)) return sendJson(res, 409, { ok: false, error: 'لا يمكن تغيير اللعبة أثناء المباراة.' });
          if (!['ludo','chess','xo','duel','guess','spy','yugioh'].includes(body.game)) return sendJson(res, 400, { ok: false, error: 'اللعبة غير مدعومة داخل الغرف حتى الآن.' });
          const seatedPlayers = [...room.members.values()].filter(item => (item.role || 'player') === 'player').length;
          if (seatedPlayers > roomSeatCapacity(body.game)) return sendJson(res, 409, { ok: false, error: 'عدد اللاعبين الحالي يتجاوز سعة اللعبة المختارة. غيّر بعض الأعضاء إلى مشاهدين أولًا.' });
          room.game = body.game; room.gameState = null;
        } else if (body.action === 'start') {
          if (body.peerId !== room.ownerId) return sendJson(res, 403, { ok: false, error: 'صاحب الغرفة فقط يبدأ اللعبة.' });
          if ((member.role || 'player') !== 'player') return sendJson(res, 403, { ok: false, error: 'المشاهد لا يستطيع بدء اللعبة.' });
          if (isRoomGamePlaying(room.gameState)) return sendJson(res, 409, { ok: false, error: 'هناك مباراة جارية بالفعل.' });
          const players = [...room.members.values()].filter(item => item.online && (item.role || 'player') === 'player');
          if (players.length > roomSeatCapacity(room.game)) return sendJson(res, 400, { ok: false, error: 'عدد اللاعبين يتجاوز سعة اللعبة المختارة.' });
          if (room.game === 'yugioh') {
             const setup = room.gameState;
             if (!setup || setup.gameType !== 'yugioh' || setup.status !== 'setup' || setup.players.length !== 2 ||
                 players.length !== 2 || setup.players.some(player => !players.some(online => online.peerId === player.peerId)) ||
                 setup.players.some(player => !Array.isArray(setup.submittedDecks?.[player.peerId]) || setup.submittedDecks[player.peerId].length < 10)) {
               return sendJson(res, 409, { ok: false, error: 'يجب على اللاعبين تجهيز مجموعة من 10 بطاقات على الأقل وإرسالها قبل بدء المبارزة.' });
             }
             room.gameState = createYugiohMatch(setup);
           } else if (room.game === 'chess') {
            if (players.length !== 2) return sendJson(res, 400, { ok: false, error: 'الشطرنج يحتاج لاعبين اثنين بالضبط.' });
            room.gameState = { status: 'playing', players: players.map((item,index) => ({ peerId:item.peerId,name:item.name,color:index===0?'white':'black' })), turn:'white', board:['rnbqkbnr','pppppppp','........','........','........','........','PPPPPPPP','RNBQKBNR'], selected:null, winnerId:null, revision:1 };
          } else if (room.game === 'xo') {
            if (players.length !== 2) return sendJson(res, 400, { ok: false, error: 'إكس أو تحتاج لاعبين اثنين بالضبط.' });
            room.gameState = { gameType:'xo', status:'playing', players:players.map((item,index)=>({peerId:item.peerId,name:item.name,mark:index===0?'X':'O'})), board:Array(9).fill(''), turn:'X', winnerId:null, revision:1 };
          } else if (room.game === 'duel') {
            if (players.length !== 2) return sendJson(res, 400, { ok:false, error:'المبارزة تحتاج لاعبين اثنين بالضبط.' });
            room.gameState = { gameType:'duel', status:'playing', players:players.map(item=>({peerId:item.peerId,name:item.name})), hp:[20,20], actions:{}, round:1, winnerId:null, revision:1 };
          } else if (room.game === 'ludo') {
            const ludoPlayers=players.slice(0,4);
            if (ludoPlayers.length < 2) return sendJson(res, 400, { ok: false, error: 'تحتاج لودو إلى لاعبين على الأقل.' });
            const ludoState=createLudoState(ludoPlayers);
            room.gameState = { ...ludoState, gameType:'ludo', status:'playing', players:ludoState.players.map((player,index)=>({...player,name:ludoPlayers[index].name})), revision:1 };
          } else if (room.game === 'spy') {
            if (players.length < 4) return sendJson(res, 400, { ok: false, error: 'الجاسوس يحتاج أربعة لاعبين على الأقل.' });
            if (players.length > 8) return sendJson(res, 400, { ok: false, error: 'الجاسوس يسمح بثمانية لاعبين كحد أقصى.' });
            const spyPeerId = players[crypto.randomInt(players.length)].peerId;
            room.gameState = createSpyGame(players.map(item=>({peerId:item.peerId,name:item.name})), { spyPeerId, word:SPY_WORDS[crypto.randomInt(SPY_WORDS.length)] });
          } else if (room.game === 'guess') {
            if (players.length < 2) return sendJson(res, 400, { ok: false, error: 'خمن تحتاج لاعبين على الأقل.' });
            let imageFiles=[]; try { imageFiles=fs.readdirSync(guessImageDir).filter(name=>/\.(jpe?g|png|webp)$/i.test(name)); } catch {}
            if (!imageFiles.length) return sendJson(res, 503, { ok:false, error:'لا توجد صور متاحة لبدء جولة خمن.' });
            const imageFile=imageFiles[crypto.randomInt(imageFiles.length)], imageKey=crypto.randomBytes(16).toString('hex');
            room.gameState = createGuessGame(players.map(item=>({peerId:item.peerId,name:item.name})), { answer:path.basename(imageFile,path.extname(imageFile)), imageUrl:'/api/guess-round-image/'+imageKey });
            room.gameState.secret.imageFile=imageFile; room.gameState.secret.imageKey=imageKey;
          } else return sendJson(res, 400, { ok:false,error:'المزامنة الجماعية لهذه اللعبة غير مفعّلة بعد.' });
        } else if (body.action === 'yugioh-rematch') {
           if (room.game !== 'yugioh' || !room.gameState || room.gameState.status !== 'finished' ||
               !room.gameState.players.some(player => player.peerId === body.peerId) || (member.role || 'player') !== 'player') {
             return sendJson(res, 409, { ok: false, error: 'لا يمكن إعادة المبارزة الآن.' });
           }
           room.gameState = { gameType:'yugioh', status:'setup', phase:'deck',
             players:room.gameState.players, submittedDecks:{}, revision:(room.gameState.revision || 0) + 1 };
         } else if (body.action === 'yugioh-deck') {
           if (room.game !== 'yugioh' || (member.role || 'player') !== 'player') return sendJson(res, 403, { ok: false, error: 'إرسال المجموعة متاح للاعبين في غرفة يوغي فقط.' });
           const players = [...room.members.values()].filter(item => item.online && (item.role || 'player') === 'player');
           if (players.length !== 2) return sendJson(res, 409, { ok: false, error: 'يوغي تحتاج لاعبين اثنين في الغرفة.' });
           if (room.gameState?.status === 'playing') return sendJson(res, 409, { ok: false, error: 'المبارزة بدأت بالفعل.' });
           if (!Array.isArray(body.deck) || body.deck.length < 10 || body.deck.length > 30) return sendJson(res, 400, { ok: false, error: 'المجموعة يجب أن تحتوي من 10 إلى 30 بطاقة.' });
           const cards = body.deck.map(cleanYugiohCard);
           if (!room.gameState || room.gameState.gameType !== 'yugioh' || room.gameState.status !== 'setup') {
             room.gameState = { gameType:'yugioh', status:'setup', phase:'deck', players:players.map(item=>({peerId:item.peerId,name:item.name})), submittedDecks:{}, revision:1 };
           }
           const currentPlayer = room.gameState.players.find(item => item.peerId === body.peerId);
           if (!currentPlayer) return sendJson(res, 403, { ok: false, error: 'لا يوجد مقعد لك في هذه المباراة.' });
           room.gameState.submittedDecks[body.peerId] = cards;
           room.gameState.revision = (room.gameState.revision || 0) + 1;
         } else if (typeof body.action === 'string' && body.action.startsWith('yugioh-')) {
           room.gameState = applyYugiohAction(room.gameState, body.peerId, body.action, body);
         } else if (body.action === 'move') {
          const game=room.gameState;
          if(room.game!=='chess'||!game||game.status!=='playing') return sendJson(res,409,{ok:false,error:'ابدأ مباراة شطرنج أولًا.'});
          const player=game.players.find(item=>item.peerId===body.peerId);
          if(!player||player.color!==game.turn) return sendJson(res,403,{ok:false,error:'ليس دورك الآن؛ انتظر حركة الخصم.'});
          const from=body.from,to=body.to;
          if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||from>63||to<0||to>63||from===to) return sendJson(res,400,{ok:false,error:'حركة غير صالحة.'});
          const board=game.board.map(row=>row.split(''));
          const fr=Math.floor(from/8),fc=from%8,tr=Math.floor(to/8),tc=to%8,piece=board[fr][fc],target=board[tr][tc];
          const isWhite=piece>='A'&&piece<='Z', own=game.turn==='white';
          if(piece==='.'||isWhite!==own||(target!=='.'&&((target>='A'&&target<='Z')===own))) return sendJson(res,403,{ok:false,error:'يمكنك تحريك قطعك فقط وفي دورك.'});
          const dr=tr-fr,dc=tc-fc,kind=piece.toLowerCase(),absR=Math.abs(dr),absC=Math.abs(dc);
          let valid=false;
          if(kind==='p'){
            const dir=own?-1:1,startRow=own?6:1;
            valid=(dc===0&&dr===dir&&target==='.')||(dc===0&&dr===2*dir&&fr===startRow&&target==='.'&&board[fr+dir][fc]==='.')||(absC===1&&dr===dir&&target!=='.');
          } else if(kind==='n') valid=(absR===2&&absC===1)||(absR===1&&absC===2);
          else if(kind==='k') valid=absR<=1&&absC<=1;
          else if((kind==='b'&&absR===absC)||(kind==='r'&&(dr===0||dc===0))||(kind==='q'&&(absR===absC||dr===0||dc===0))){
            const sr=Math.sign(dr),sc=Math.sign(dc);let rr=fr+sr,cc=fc+sc;valid=true;
            while(rr!==tr||cc!==tc){if(board[rr][cc]!=='.'){valid=false;break;}rr+=sr;cc+=sc;}
          }
          if(!valid)return sendJson(res,400,{ok:false,error:'حركة القطعة غير صحيحة.'});
          board[tr][tc]=piece;board[fr][fc]='.';
          if(kind==='p'&&(tr===0||tr===7))board[tr][tc]=own?'Q':'q';
          game.board=board.map(row=>row.join(''));game.turn=own?'black':'white';game.revision+=1;
          if(target.toLowerCase()==='k'){game.status='finished';game.winnerId=body.peerId;}
        } else if (body.action === 'duel') {
          const game = room.gameState;
          if (room.game !== 'duel' || !game || game.status !== 'playing') return sendJson(res,409,{ok:false,error:'ابدأ مباراة المبارزة أولًا.'});
          const playerIndex = game.players.findIndex(item => item.peerId === body.peerId);
          if (playerIndex < 0) return sendJson(res,403,{ok:false,error:'أنت لست لاعبًا في هذه المباراة.'});
          const choice = body.duelAction;
          if (!['attack','defend','heal'].includes(choice)) return sendJson(res,400,{ok:false,error:'اختر هجومًا أو دفاعًا أو علاجًا.'});
          if (game.actions[body.peerId]) return sendJson(res,409,{ok:false,error:'سجلت حركتك في هذه الجولة بالفعل.'});
          game.actions[body.peerId] = choice;
          if (game.players.every(item => game.actions[item.peerId])) {
            const first = game.actions[game.players[0].peerId], second = game.actions[game.players[1].peerId];
            const damage = (move, defense) => move === 'attack' ? (defense === 'defend' ? 2 : 5) : 0;
            const healing = move => move === 'heal' ? 3 : 0;
            game.hp[0] = Math.min(20, game.hp[0] + healing(first) - damage(second, first));
            game.hp[1] = Math.min(20, game.hp[1] + healing(second) - damage(first, second));
            if (game.hp.some(value => value <= 0)) { game.status='finished'; game.winnerId=game.hp[0]===game.hp[1]?null:(game.hp[0]>game.hp[1]?game.players[0].peerId:game.players[1].peerId); }
            else { game.round += 1; game.actions = {}; }
          }
          game.revision += 1;
        } else if (body.action === 'xo-move') {
          const game = room.gameState;
          if (room.game !== 'xo' || !game || game.status !== 'playing') return sendJson(res, 409, { ok:false, error:'ابدأ مباراة إكس أو أولًا.' });
          const player = game.players.find(item => item.peerId === body.peerId);
          if (!player || player.mark !== game.turn) return sendJson(res, 403, { ok:false, error:'ليس دورك الآن.' });
          if (!Number.isInteger(body.index) || body.index < 0 || body.index > 8 || game.board[body.index] !== '') return sendJson(res, 400, { ok:false, error:'اختر خانة فارغة وصحيحة.' });
          game.board[body.index] = player.mark;
          const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
          const won = lines.some(line => line.every(index => game.board[index] === player.mark));
          if (won) { game.status = 'finished'; game.winnerId = player.peerId; }
          else if (game.board.every(Boolean)) { game.status = 'finished'; game.winnerId = null; }
          else game.turn = player.mark === 'X' ? 'O' : 'X';
          game.revision += 1;
        } else if (body.action === 'move-token') {
          if (room.game !== 'ludo' || !room.gameState || room.gameState.gameOver) return sendJson(res,409,{ok:false,error:'ابدأ مباراة لودو أولًا.'});
          room.gameState=moveLudoToken(room.gameState,body.peerId,body.tokenIndex);
          room.gameState.status=room.gameState.gameOver?'finished':'playing'; room.gameState.revision=(room.gameState.revision||0)+1;
        } else if (body.action === 'roll') {
          if (room.game !== 'ludo' || !room.gameState || room.gameState.gameOver) return sendJson(res, 409, { ok: false, error: 'ابدأ مباراة لودو أولًا.' });
          room.gameState=rollLudo(room.gameState,body.peerId,crypto.randomInt(1,7));
          room.gameState.status=room.gameState.gameOver?'finished':'playing'; room.gameState.revision=(room.gameState.revision||0)+1;
        } else if (body.action === 'spy') {
          if (room.game !== 'spy' || !room.gameState) return sendJson(res,409,{ok:false,error:'ابدأ لعبة الجاسوس أولًا.'});
          room.gameState=applySpyAction(room.gameState,body.peerId,body.spyAction);
        } else if (body.action === 'guess') {
          if (room.game !== 'guess' || !room.gameState) return sendJson(res,409,{ok:false,error:'ابدأ لعبة خمن أولًا.'});
          room.gameState=applyGuessAction(room.gameState,body.peerId,{type:'guess',text:body.text});
        } else return sendJson(res, 400, { ok: false, error: 'إجراء لعبة غير صالح.' });
        touch(room); persistRooms(); emit(room, { type: 'game', game: room.game, gameState: room.gameState });
        return sendJson(res, 200, { ok: true, game: room.game, gameState: roomGameView(room.gameState, body.peerId) });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'reactions' && req.method === 'POST') {
      try {
        const body = await readBody(req, 2_000), member = room.members.get(body.peerId);
        if (!verifyRoomToken(room, body.peerId, body.token)) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة.' });
        const allowed = new Set(['😀','😂','😍','🔥','👏','🎉','❤️','👍','😎','🤝','🏆','⚔️','😮','🥳','💯']);
        if (!member || !member.online) return sendJson(res, 403, { ok: false, error: 'انضم للغرفة أولاً.' });
        if (!allowed.has(body.emoji)) return sendJson(res, 400, { ok: false, error: 'الإيموجي غير مسموح.' });
        emit(room, { type: 'reaction', peerId: member.peerId, name: member.name, role: member.role || 'player', emoji: body.emoji });
        return sendJson(res, 200, { ok: true });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'messages' && req.method === 'POST') {
      try {
        const body = await readBody(req, 4_000), member = room.members.get(body.peerId);
        if (!member || !member.online || !verifyRoomToken(room, body.peerId, body.token)) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة لإرسال الرسائل.' });
        const text = String(body.text || '').trim().slice(0, 1000);
        if (!text) return sendJson(res, 400, { ok: false, error: 'اكتب رسالة أولاً.' });
        const now = Date.now();
        if (now - Number(member.lastMessageAt || 0) < 500) return sendJson(res, 429, { ok: false, error: 'انتظر لحظة قبل إرسال رسالة أخرى.' });
        member.lastMessageAt = now;
        const message = { id: crypto.randomUUID(), peerId: member.peerId, name: member.name, text, sentAt: new Date(now).toISOString() };
        room.messages.push(message); room.messages = room.messages.slice(-MAX_ROOM_MESSAGES); touch(room); persistRooms();
        emit(room, { type: 'message', message });
        return sendJson(res, 201, { ok: true, message });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'signal' && req.method === 'POST') {
      try {
        const body = await readBody(req, 64_000);
        const sender = room.members.get(body.from);
        if (!sender || !sender.online || !verifyRoomToken(room, body.from, body.token) || !room.members.has(body.to) || body.from === body.to) return sendJson(res, 403, { ok: false, error: 'جلسة الاتصال أو طرف الصوت غير صالح.' });
        if (!['description', 'candidate'].includes(body.kind)) return sendJson(res, 400, { ok: false, error: 'نوع إشارة غير صالح.' });
        if ((sender.role || 'player') === 'viewer' && body.kind === 'description' && /a=(sendrecv|sendonly)/.test(String(body.payload?.sdp || ''))) return sendJson(res, 403, { ok: false, error: 'المشاهد لا يستطيع إرسال الميكروفون.' });
        emit(room, { type: 'signal', from: body.from, to: body.to, kind: body.kind, payload: body.payload }, body.to);
        return sendJson(res, 202, { ok: true });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'leave' && req.method === 'POST') {
      try {
        const body = await readBody(req), member = room.members.get(body.peerId);
        if (!member || !verifyRoomToken(room, body.peerId, body.token)) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة.' });
        member.online = false; touch(room); persistRooms(); emitPresence(room);
        return sendJson(res, 200, { ok: true });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'close' && req.method === 'POST') {
      try {
        const body = await readBody(req);
        if (!verifyRoomToken(room, body.peerId, body.token) || body.peerId !== room.ownerId) return sendJson(res, 403, { ok: false, error: 'صاحب الغرفة فقط يستطيع إغلاقها.' });
        for (const client of room.clients) { try { client.res.end(); } catch {} }
        rooms.delete(code); persistRooms();
        return sendJson(res, 200, { ok: true });
      } catch (error) { return sendJson(res, error.status || 400, { ok: false, error: error.message }); }
    }

    if (action === 'state' && req.method === 'GET') {
      const viewer = url.searchParams.get('peerId') || '';
      if (!validPeerId(viewer) || !verifyRoomToken(room, viewer, url.searchParams.get('token'))) return sendJson(res, 403, { ok: false, error: 'جلسة الغرفة غير صالحة.' });
      return sendJson(res, 200, { ok: true, room: roomSnapshot(room, viewer) });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false });
  let requested;
  try { requested = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, ''); }
  catch { return sendJson(res, 400, { ok: false }); }
  const file = path.resolve(publicDir, requested);
  if (!file.startsWith(publicDir + path.sep)) return sendJson(res, 403, { ok: false });
  fs.readFile(file, (error, data) => {
    if (error) return sendJson(res, 404, { ok: false, error: 'الصفحة غير موجودة.' });
    res.writeHead(200, { 'content-type': mimeTypes[path.extname(file)] || 'application/octet-stream', 'cache-control': path.extname(file) === '.html' ? 'no-cache' : 'public, max-age=86400, immutable', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
    if (req.method === 'HEAD') return res.end();
    res.end(data);
  });
});

server.listen(port, host, () => {
  console.log('WABAM Games Mini App listening on http://' + host + ':' + port);
  console.log('Persistent game rooms loaded:', rooms.size);
  if (!botToken) console.warn('BOT_TOKEN is missing; Telegram WebApp authentication will reject sessions.');
});
