import { config } from '../config/settings.js';
import { getDB, saveDB, getUser } from '../database/db.js';
import { jidNumber } from './helpers.js';

export function rememberOwnerIdentity(message) {
  const key = message?.key || {};
  const candidates = [key.participant, key.participantAlt, key.participantPn, key.remoteJidAlt, key.senderPn, key.senderLid]
    .filter(x => typeof x === 'string' && x.includes('@'));
  const trustedNumbers = [config.owner, config.developerNumber].filter(Boolean);
  if (!candidates.some(x => trustedNumbers.includes(jidNumber(x)))) return;
  const db = getDB();
  db.ownerJids ||= [];
  db.developerJids ||= [];
  for (const id of candidates) {
    if (trustedNumbers.includes(jidNumber(id))) {
      if (!db.ownerJids.includes(id)) db.ownerJids.push(id);
      if (!db.developerJids.includes(id)) db.developerJids.push(id);
    } else if (!db.developerJids.includes(id)) {
      db.developerJids.push(id);
    }
  }
  saveDB(db);
}
export function isOwner(jid) {
  const db = getDB();
  return (!!config.owner && jidNumber(jid) === config.owner) || (db.ownerJids || []).includes(jid);
}
export function isDeveloper(jid) {
  const db = getDB();
  const identity = String(jid || '');
  return isOwner(identity) ||
    (!!config.developerId && jidNumber(identity) === config.developerId) ||
    (!!config.developerNumber && jidNumber(identity) === config.developerNumber) ||
    (db.developerJids || []).includes(identity) ||
    (db.ownerJids || []).includes(identity) ||
    db.developers.some(x => jidNumber(x) === jidNumber(identity) || x === identity);
}
export function hasRankPermission(jid) {
  return isDeveloper(jid) || Number(getUser(jid).rank) >= 43;
}
export function isBotManager(jid) {
  return hasRankPermission(jid);
}
