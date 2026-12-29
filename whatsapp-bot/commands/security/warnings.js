import { getDB, saveDB } from '../../database/db.js';
import { jidNumber } from '../../utils/helpers.js';

const identityValues = (jid, aliases = []) => [...new Set([jid, ...(Array.isArray(aliases) ? aliases : [aliases])]
  .filter(value => typeof value === 'string' && value.length))];
const sameIdentity = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const memberKey = jid => jidNumber(jid) || String(jid || '');

export function muteRecordKey(group, jid) {
  return JSON.stringify([String(group || ''), String(jid || '')]);
}

export function addWarning(group, jid) {
  const db = getDB();
  db.users[jid] ||= { jid, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
  const user = db.users[jid];
  db.groups[group] ||= {};
  const groupData = db.groups[group];
  groupData.warningCounts ||= {};
  const key = memberKey(jid);
  const warnings = Number(groupData.warningCounts[key] || 0) + 1;
  let muted = false;

  if (warnings >= 3) {
    groupData.warningCounts[key] = 0;
    db.muted[muteRecordKey(group, jid)] = {
      group, until: Date.now() + 30 * 60 * 1000, manual: false, aliases: [jid]
    };
    user.warnings = 0;
    muted = true;
  } else {
    groupData.warningCounts[key] = warnings;
    user.warnings = warnings;
  }

  saveDB(db);
  return { warnings: groupData.warningCounts[key], muted };
}

export function isMuted(jid, group, aliases = []) {
  const candidates = identityValues(jid, aliases);
  const db = getDB();
  let changed = false;
  for (const [key, mute] of Object.entries(db.muted || {})) {
    if (mute.group && mute.group !== group) continue;
    if (Number(mute.until) > 0 && Number(mute.until) <= Date.now()) {
      delete db.muted[key];
      changed = true;
      continue;
    }
    const stored = identityValues(key, mute.aliases || []);
    if (candidates.some(candidate => stored.some(alias => sameIdentity(candidate, alias)))) {
      if (changed) saveDB(db);
      return true;
    }
  }
  if (changed) saveDB(db);
  return false;
}

export function removeMute(jid, group) {
  const db = getDB();
  for (const [key, mute] of Object.entries(db.muted || {})) {
    if (group && mute.group !== group) continue;
    if (!group && mute.group) continue;
    const stored = identityValues(key, mute.aliases || []);
    if (stored.some(alias => sameIdentity(alias, jid))) delete db.muted[key];
  }
  saveDB(db);
}
