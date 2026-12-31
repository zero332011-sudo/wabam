import fs from 'node:fs';
import path from 'node:path';

const dataRoot = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
const file = path.resolve(process.env.DB_FILE || path.join(dataRoot, 'database', 'data.json'));
const dir = path.dirname(file);
const defaults = () => ({
  schemaVersion: 5,
  users: {}, groups: {}, developers: [], ownerJids: [], botName: '', messageStats: {}, welcomedPrivate: [], packageInvites: {}, welcomeProfiles: {}, onboardingScans: {}, communityGroups: { primary: null, welcome: null },
  communityAwards: { lastDailyRun: '', lastWeeklyRun: '', dailySent: {}, weeklySent: {} },
  muted: {}, blockedWords: [], blockedEmojis: [], anime: {},
  games: {}, marriages: {}, transfers: [], mediaCache: {}, youtubeSearches: {}, islamicSessions: {}, storeItems: [], timezoneSessions: {}, sonTeams: [], sonServices: [], sonServiceOrders: [], sonServicePackages: [], sonServiceSubscriptions: [], sonServiceInvoices: [], sonServiceRefunds: [], sonServiceCoupons: [], sonEvents: [], sonKnowledgeArticles: [], sonKnowledgeCategories: [], sonKnowledgeSuggestions: [], sonKnowledgeFaq: [], sonQualityReviews: [], sonQualityStandards: [], sonQualitySchedules: [], sonContacts: [], sonContactGroups: [], sonSavedMessages: [], sonMessageTemplates: [], sonOutgoingMessageLogs: [], sonTranslations: [], sonTranslationGlossary: []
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
    ...base, ...safeData, schemaVersion: 5,
    users, groups, sonTeams: Array.isArray(data.sonTeams) ? data.sonTeams : [],
    sonServices: Array.isArray(data.sonServices) ? data.sonServices : [],
    sonServiceOrders: Array.isArray(data.sonServiceOrders) ? data.sonServiceOrders : [],
    sonServicePackages: Array.isArray(data.sonServicePackages) ? data.sonServicePackages : [],
    sonServiceSubscriptions: Array.isArray(data.sonServiceSubscriptions) ? data.sonServiceSubscriptions : [],
    sonServiceInvoices: Array.isArray(data.sonServiceInvoices) ? data.sonServiceInvoices : [],
    sonServiceRefunds: Array.isArray(data.sonServiceRefunds) ? data.sonServiceRefunds : [],
    sonServiceCoupons: Array.isArray(data.sonServiceCoupons) ? data.sonServiceCoupons : [],
    sonEvents: Array.isArray(data.sonEvents) ? data.sonEvents : [],
    sonKnowledgeArticles: Array.isArray(data.sonKnowledgeArticles) ? data.sonKnowledgeArticles : [],
    sonKnowledgeCategories: Array.isArray(data.sonKnowledgeCategories) ? data.sonKnowledgeCategories : [],
    sonKnowledgeSuggestions: Array.isArray(data.sonKnowledgeSuggestions) ? data.sonKnowledgeSuggestions : [],
    sonKnowledgeFaq: Array.isArray(data.sonKnowledgeFaq) ? data.sonKnowledgeFaq : [],
    sonQualityReviews: Array.isArray(data.sonQualityReviews) ? data.sonQualityReviews : [],
    sonQualityStandards: Array.isArray(data.sonQualityStandards) ? data.sonQualityStandards : [],
    sonQualitySchedules: Array.isArray(data.sonQualitySchedules) ? data.sonQualitySchedules : [],
    sonContacts: Array.isArray(data.sonContacts) ? data.sonContacts : [],
    sonContactGroups: Array.isArray(data.sonContactGroups) ? data.sonContactGroups : [],
    sonSavedMessages: Array.isArray(data.sonSavedMessages) ? data.sonSavedMessages : [],
    sonMessageTemplates: Array.isArray(data.sonMessageTemplates) ? data.sonMessageTemplates : [],
    sonOutgoingMessageLogs: Array.isArray(data.sonOutgoingMessageLogs) ? data.sonOutgoingMessageLogs : [],
    sonTranslations: Array.isArray(data.sonTranslations) ? data.sonTranslations : [],
    sonTranslationGlossary: Array.isArray(data.sonTranslationGlossary) ? data.sonTranslationGlossary : [],
    developers: data.developers || [], ownerJids: data.ownerJids || [],
    botName: data.botName || '', messageStats: Number(data.schemaVersion || 1) < 5 ? {} : (data.messageStats || {}), welcomedPrivate: data.welcomedPrivate || [],
    packageInvites: data.packageInvites || {},
    communityGroups: {
      primary: data.communityGroups?.primary && typeof data.communityGroups.primary.id === 'string' ? data.communityGroups.primary : null,
      welcome: data.communityGroups?.welcome && typeof data.communityGroups.welcome.id === 'string' ? data.communityGroups.welcome : null
    },
    communityAwards: { ...base.communityAwards, ...(data.communityAwards || {}) },
    muted: data.muted || {}, anime: data.anime || {}, games: data.games || {},
    blockedWords: data.blockedWords || [], blockedEmojis: data.blockedEmojis || [],
    marriages: data.marriages || {},
    transfers: data.transfers || [], islamicSessions: data.islamicSessions || {}, storeItems: Array.isArray(data.storeItems) ? data.storeItems : [], timezoneSessions: data.timezoneSessions || {},
    mediaCache: Object.fromEntries(Object.entries(data.mediaCache || {}).filter(([, record]) =>
      record && typeof record.filePath === 'string' && ['image', 'video', 'ptv', 'audio', 'document', 'sticker'].includes(record.kind)))
  };
}

export function reloadDB() { cache = null; return getDB(); }

const backupFile = file + '.bak';

function writeAtomic(target, value) {
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, target);
}

export function getDB() {
  if (cache) return cache;
  let primaryError = null;
  try {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    cache = normalize(stored);
    const hasLegacyStickerData = ['blockedStickers', 'stickerArchive', 'newsletterArchive', 'newsletterRegistry', 'relayGroups']
      .some(key => Object.prototype.hasOwnProperty.call(stored, key)) ||
      Object.values(stored.mediaCache || {}).some(record => record?.kind === 'sticker');
    const needsMigration = Number(stored.schemaVersion || 1) < 5;
    if (cache.schemaVersion !== Number(stored.schemaVersion || 1) || hasLegacyStickerData) {
      writeAtomic(file, cache);
      // Keep the recovery copy clean too, so old activity logs cannot return
      // if the primary database later needs to be restored from its backup.
      if (needsMigration) writeAtomic(backupFile, cache);
    }
    return cache;
  } catch (error) {
    primaryError = error;
  }

  // Never replace an unreadable database with empty defaults: that can erase
  // every member, rank, wallet, group setting and game record on the next save.
  try {
    const backup = JSON.parse(fs.readFileSync(backupFile, 'utf8'));
    cache = normalize(backup);
    console.error('تم استرجاع قاعدة بيانات WABAM من النسخة الاحتياطية:', primaryError?.message || primaryError);
    writeAtomic(file, cache);
    writeAtomic(backupFile, cache);
    return cache;
  } catch (backupError) {
    if (primaryError?.code === 'ENOENT' && backupError?.code === 'ENOENT') {
      cache = defaults();
      writeAtomic(file, cache);
      return cache;
    }
    throw new Error('قاعدة بيانات WABAM أو نسختها الاحتياطية غير قابلة للقراءة؛ أوقفت الحفظ لحماية البيانات. السبب: ' +
      (primaryError?.message || primaryError) + ' | النسخة الاحتياطية: ' + (backupError?.message || backupError));
  }
}

export function saveDB(data) {
  const next = normalize(data);
  // Refresh the backup only from a valid existing database.
  try {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (current && typeof current === 'object' && !Array.isArray(current)) {
      const tempBackup = backupFile + '.tmp';
      fs.writeFileSync(tempBackup, JSON.stringify(current, null, 2));
      fs.renameSync(tempBackup, backupFile);
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      console.error('تعذر تحديث النسخة الاحتياطية؛ تم إيقاف الحفظ لحماية قاعدة البيانات:', error?.message || error);
      throw error;
    }
  }
  writeAtomic(file, next);
  cache = next;
}

function numberOf(jid) {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

export function getUser(jid) {
  const db = getDB();
  if (!db.users[jid]) {
    // WhatsApp may address the same phone through more than one phone JID
    // (for example @s.whatsapp.net and legacy @c.us). Reuse the existing
    // wallet/rank/profile instead of creating a second empty account.
    const identity = String(jid || '');
    if (/@(?:s\\.whatsapp\\.net|c\\.us)$/i.test(identity)) {
      const digits = numberOf(identity);
      const existing = digits && Object.entries(db.users).find(([key]) =>
        /@(?:s\\.whatsapp\\.net|c\\.us)$/i.test(String(key)) && numberOf(key) === digits
      );
      if (existing) return existing[1];
    }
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
