import fs from 'node:fs';
import path from 'node:path';

const dataRoot = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
const file = path.resolve(process.env.DB_FILE || path.join(dataRoot, 'database', 'data.json'));
const dir = path.dirname(file);
const defaults = () => ({
  schemaVersion: 4,
  users: {}, groups: {}, developers: [], ownerJids: [], botName: '', messageStats: {}, welcomedPrivate: [], packageInvites: {}, welcomeProfiles: {}, onboardingScans: {},
  communityAwards: { lastDailyRun: '', lastWeeklyRun: '', dailySent: {}, weeklySent: {} },
  muted: {}, blockedWords: [], blockedEmojis: [], anime: {},
  games: {}, marriages: {}, transfers: [], mediaCache: {}, islamicSessions: {}, storeItems: [], timezoneSessions: {}
});

fs.mkdirSync(dir, { recursive: true });
if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(defaults(), null, 2));
let cache = null;

function normalize(data = {}) {
  const base = defaults();
  // Drop legacy AI conversation history and usage counters when loading old databases.
  const { aiConversations: _legacyAiConversations, aiUsage: _legacyAiUsage, blockedStickers: _oldBlockedStickers, stickerArchive: _oldStickerArchive, newsletterArchive: _oldNewsletterArchive, newsletterRegistry: _oldNewsletterRegistry, relayGroups: _oldRelayGroups, ...safeData } = data;
  const users = data.users || {};
  const groups = data.groups || {};
  // Preserve group.aiEnabled: it is the persisted on/off switch for WABAM AI.
  // Removing it here caused every saveDB()/normalization pass to silently disable AI.
  // ترحيل الرتب القديمة من نظام 20 رتبة إلى نظام 50 رتبة مع الحفاظ على ترتيب الأعضاء.
  if (Number(data.schemaVersion || 1) < 2) {
    for (const user of Object.values(users)) {
      const oldRank = Number(user?.rank);
      if (Number.isInteger(oldRank) && oldRank >= 0 && oldRank <= 17) user.rank = oldRank === 17 ? 1 : oldRank === 16 ? 2 : 20 - oldRank;
      else user.rank = 1;
    }
  }
  if (Number(data.schemaVersion || 1) < 3) {
    for (const user of Object.values(users)) {
      const oldRank = Number(user?.rank);
      user.rank = Number.isInteger(oldRank) && oldRank > 0 && oldRank <= 20
        ? Math.max(1, Math.min(50, Math.round(oldRank * 2.5)))
        : 1;
    }
  }
  return {
    ...base, ...safeData, schemaVersion: 4,
    users, groups,
    developers: data.developers || [], ownerJids: data.ownerJids || [],
    botName: data.botName || '', messageStats: data.messageStats || {}, welcomedPrivate: data.welcomedPrivate || [],
    packageInvites: data.packageInvites || {},
    communityAwards: { ...base.communityAwards, ...(data.communityAwards || {}) },
    muted: data.muted || {}, anime: data.anime || {}, games: data.games || {},
    blockedWords: data.blockedWords || [], blockedEmojis: data.blockedEmojis || [],
    marriages: data.marriages || {},
    transfers: data.transfers || [], islamicSessions: data.islamicSessions || {}, storeItems: Array.isArray(data.storeItems) ? data.storeItems : [], timezoneSessions: data.timezoneSessions || {}, mediaCache: Object.fromEntries(Object.entries(data.mediaCache || {}).filter(([, record]) => record?.kind !== 'sticker'))
  };
}

export function reloadDB() { cache = null; return getDB(); }

export function getDB() {
  if (cache) return cache;
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    cache = normalize(stored);
    const hasLegacyStickerData = ['blockedStickers', 'stickerArchive', 'newsletterArchive', 'newsletterRegistry', 'relayGroups']
      .some(key => Object.prototype.hasOwnProperty.call(stored, key)) ||
      Object.values(stored.mediaCache || {}).some(record => record?.kind === 'sticker');
    if (cache.schemaVersion !== Number(stored.schemaVersion || 1) || hasLegacyStickerData) {
      fs.writeFileSync(file, JSON.stringify(cache, null, 2));
    }
  } catch (error) {
    console.error('تعذر قراءة قاعدة البيانات، سيتم استخدام بيانات افتراضية:', error);
    cache = defaults();
  }
  return cache;
}

export function saveDB(data) {
  cache = normalize(data);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
  fs.renameSync(tmp, file);
}

function numberOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function getUser(jid) {
  const db = getDB();
  if (!db.users[jid]) {
    const ownerNumber = String(process.env.OWNER_NUMBER || '').replace(/\D/g, '');
    let normalizedOwner = ownerNumber;
    if (normalizedOwner.startsWith('0020')) normalizedOwner = normalizedOwner.slice(2);
    else if (normalizedOwner.startsWith('0')) normalizedOwner = '20' + normalizedOwner.slice(1);
    else if (normalizedOwner && !normalizedOwner.startsWith('20')) normalizedOwner = '20' + normalizedOwner;
    const owner = (!!normalizedOwner && numberOf(jid) === normalizedOwner) || (db.ownerJids || []).includes(jid);
    const developerNumber = String(process.env.DEVELOPER_NUMBER || process.env.CONTACT_NUMBER || '01032219184').replace(/\D/g, '');
    let normalizedDeveloper = developerNumber;
    if (normalizedDeveloper.startsWith('0020')) normalizedDeveloper = normalizedDeveloper.slice(2);
    else if (normalizedDeveloper.startsWith('0')) normalizedDeveloper = '20' + normalizedDeveloper.slice(1);
    else if (normalizedDeveloper && !normalizedDeveloper.startsWith('20')) normalizedDeveloper = '20' + normalizedDeveloper;
    const configuredDeveloperId = String(process.env.DEVELOPER_ID || '69033026138303').replace(/\D/g, '');
    const developer = owner || numberOf(jid) === normalizedDeveloper || numberOf(jid) === configuredDeveloperId || db.developers.some(x => numberOf(x) === numberOf(jid));
    db.users[jid] = {
      jid, nickname: 'عضو جديد', rank: owner || developer ? 50 : 1,
      bank: developer ? 100 : 40, wallet: 0, hearts: 3, warnings: 0, xp: 0, xpMessageCount: 0
    };
    saveDB(db);
  }
  return db.users[jid];
}
