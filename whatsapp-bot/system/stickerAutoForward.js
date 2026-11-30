import { getDB, saveDB } from '../database/db.js';

const TARGET_GROUP_NAME = 'استيكر بصوت';
const inFlight = new Set();

function unwrap(message) {
  let current = message || {};
  for (let i = 0; i < 8; i++) {
    const wrapper = [
      'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
      'viewOnceMessageV2Extension', 'documentWithCaptionMessage'
    ].find(key => current[key]?.message);
    if (!wrapper) break;
    current = current[wrapper].message;
  }
  return current;
}

function isSticker(message) {
  return Boolean(unwrap(message?.message).stickerMessage);
}

async function resolveTarget(sock, db) {
  if (db.stickerForwardTargetJid) return db.stickerForwardTargetJid;
  if (typeof sock.groupFetchAllParticipating !== 'function') return null;

  const groups = await sock.groupFetchAllParticipating();
  const matches = Object.entries(groups || {}).filter(([, meta]) =>
    String(meta?.subject || '').trim().toLocaleLowerCase() === TARGET_GROUP_NAME.toLocaleLowerCase()
  );
  if (matches.length !== 1) {
    if (matches.length > 1) {
      console.error('Auto sticker forward: more than one group is named "' + TARGET_GROUP_NAME + '".');
    }
    return null;
  }

  db.stickerForwardTargetJid = matches[0][0];
  saveDB(db);
  console.log('🎴 Auto sticker forwarding target:', TARGET_GROUP_NAME, db.stickerForwardTargetJid);
  return db.stickerForwardTargetJid;
}

/**
 * Forward the original WhatsApp sticker message (not a downloaded/re-uploaded copy)
 * from any chat/channel the linked WhatsApp account receives into the target group.
 */
export async function autoForwardSticker(sock, message) {
  const sourceJid = message?.key?.remoteJid;
  const messageId = message?.key?.id;
  if (!sourceJid || !messageId || !message?.message || !isSticker(message)) return false;
  if (message.key.fromMe || sourceJid === 'status@broadcast') return false;

  const db = getDB();
  const forwardedKey = sourceJid + ':' + messageId;
  db.autoForwardedStickerIds ||= [];
  if (db.autoForwardedStickerIds.includes(forwardedKey)) return true;

  const lockKey = forwardedKey;
  if (inFlight.has(lockKey)) return true;
  inFlight.add(lockKey);

  try {
    const targetJid = await resolveTarget(sock, db);
    if (!targetJid) {
      console.warn('Auto sticker forward: join exactly one group named "' + TARGET_GROUP_NAME + '" so the bot can find the destination.');
      return false;
    }
    if (sourceJid === targetJid) return false;

    // Baileys forwards the original WAMessage, preserving WhatsApp's forwarded-message
    // presentation instead of downloading and sending the sticker as a new upload.
    await sock.sendMessage(targetJid, { forward: message, force: true });

    db.autoForwardedStickerIds.push(forwardedKey);
    if (db.autoForwardedStickerIds.length > 5000) {
      db.autoForwardedStickerIds.splice(0, db.autoForwardedStickerIds.length - 5000);
    }
    saveDB(db);
    console.log('🎴 Sticker forwarded:', sourceJid, '->', targetJid, messageId);
    return true;
  } catch (error) {
    console.error('Auto sticker forward failed:', sourceJid, messageId, error?.stack || error?.message || error);
    return false;
  } finally {
    inFlight.delete(lockKey);
  }
}
