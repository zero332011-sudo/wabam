import { config } from '../config/settings.js';
import { getDB, saveDB, getUser } from '../database/db.js';
import { jidNumber } from './helpers.js';

function normalizeEgyptianJidNumber(value) {
  let number = jidNumber(value);
  if (number.startsWith('0020')) number = number.slice(2);
  else if (number.startsWith('0')) number = '20' + number.slice(1);
  else if (number && !number.startsWith('20') && number.length === 10) number = '20' + number;
  return number;
}

export function rememberOwnerIdentity(message) {
  const key = message?.key || {};
  const directChatJid = String(key.remoteJid || '').endsWith('@g.us') ? null : key.remoteJid;
  const candidates = [key.participant, key.participantAlt, key.participantPn, key.remoteJidAlt, key.senderPn, key.senderLid, directChatJid]
    .filter(x => typeof x === 'string' && x.includes('@'));
  const trustedNumbers = [config.owner, config.developerNumber].filter(Boolean);
  const matchesDeveloperId = id => Boolean(config.developerId) && jidNumber(id) === config.developerId;
  const trustedPhoneIdentity = candidates.some(id => trustedNumbers.includes(normalizeEgyptianJidNumber(id)));
  const trustedDeveloperLid = candidates.some(matchesDeveloperId);
  if (!trustedPhoneIdentity && !trustedDeveloperLid) return;
  const db = getDB();
  db.ownerJids ||= [];
  db.developerJids ||= [];
  for (const id of candidates) {
    if (trustedNumbers.includes(normalizeEgyptianJidNumber(id))) {
      if (!db.ownerJids.includes(id)) db.ownerJids.push(id);
      if (!db.developerJids.includes(id)) db.developerJids.push(id);
    } else if (trustedDeveloperLid || !db.developerJids.includes(id)) {
      if (!db.developerJids.includes(id)) db.developerJids.push(id);
    }
  }
  saveDB(db);
}
export function isOwner(jid) {
  const db = getDB();
  return (!!config.owner && normalizeEgyptianJidNumber(jid) === config.owner) || (!!config.ownerJid && String(jid || '') === config.ownerJid) || (db.ownerJids || []).includes(jid);
}
export function isDeveloper(jid) {
  const db = getDB();
  const identity = String(jid || '');
  return isOwner(identity) ||
    (!!config.developerId && jidNumber(identity) === config.developerId) ||
    (!!config.developerNumber && normalizeEgyptianJidNumber(identity) === config.developerNumber) ||
    (db.developerJids || []).includes(identity) ||
    (db.ownerJids || []).includes(identity) ||
    db.developers.some(x => normalizeEgyptianJidNumber(x) === normalizeEgyptianJidNumber(identity) || x === identity);
}
export function hasRankPermission(jid) {
  return isDeveloper(jid) || Number(getUser(jid).rank) >= 43;
}
export function isBotManager(jid) {
  // XP ranks are progression labels, not trusted authorization grants.
  return isDeveloper(jid);
}
