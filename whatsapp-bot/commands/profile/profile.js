import { getDB, getUser, saveDB } from '../../database/db.js';
import fs from 'node:fs/promises';
import { ranks } from '../../config/settings.js';
import { isDeveloper } from '../../utils/permissions.js';
import { getLocalClock, getUserTimeZone } from '../prayer/worldTime.js';
import { getOwnedProperties } from '../economy/store.js';

export function getProfile(jid) {
  return getUser(jid);
}

export async function sendProfile(sock, message, target) {
  const jid = message.key.remoteJid;
  const who = target || message.key.participant || jid;
  let phoneJid = who;
  if (String(who).endsWith('@lid')) {
    try {
      phoneJid = await sock.signalRepository?.lidMapping?.getPNForLID?.(who) || who;
    } catch {}
  }

  const user = getUser(who);
  const phoneUser = phoneJid !== who ? getUser(phoneJid) : null;
  const profile = phoneUser && Object.keys(phoneUser).length ? { ...user, ...phoneUser } : user;
  const developer = isDeveloper(who) || isDeveloper(phoneJid);

  let picture;
  let uploadedPicture = null;
  if (profile.profilePhotoPath) {
    try { uploadedPicture = await fs.readFile(profile.profilePhotoPath); }
    catch { uploadedPicture = null; }
  }
  for (const candidate of [...new Set([phoneJid, who])]) {
    if (uploadedPicture) break;
    try {
      picture = await sock.profilePictureUrl(candidate, 'image');
      if (picture) break;
    } catch {}
  }

  let whatsappId = profile.whatsappId || (String(who).endsWith('@lid') ? who : '');
  if (!whatsappId && String(phoneJid).endsWith('@s.whatsapp.net')) {
    try { whatsappId = await sock.signalRepository?.lidMapping?.getLIDForPN?.(phoneJid) || ''; } catch {}
  }

  const number = profile.whatsappNumber ||
    (String(phoneJid).endsWith('@s.whatsapp.net') ? phoneJid.split('@')[0].split(':')[0] : '');
  const ownedProperties = getOwnedProperties(profile);
  const propertyValue = ownedProperties.reduce((sum, item) => sum + item.value, 0);
  const caption = [
    '👤 ═══ معلومات العضو ═══',
    '🏷️ اللقب: ' + (profile.nickname || 'عضو جديد'),
    '📱 الرقم: ' + (number ? '+' + String(number).replace(/\D/g, '') : 'غير متاح من واتساب'),
    '🆔 معرف واتساب: ' + (whatsappId || 'غير متاح'),
    '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[profile.rank] || 'غير محددة')),
    '🛡️ الصفة: ' + (developer ? 'المطور' : 'عضو'),
    '🏦 البنك: ' + (developer ? '∞' : Number(profile.bank || 0) + ' جنيه'),
    '👛 المحفظة: ' + (developer ? '∞' : Number(profile.wallet || 0) + ' جنيه'),
    '⭐ نقاط الخبرة: ' + (developer ? '∞' : Number(profile.xp || 0)),
    '💬 الرسائل المسجلة: ' + Number(profile.xpMessageCount || 0),
    '🌍 التوقيت: ' + getUserTimeZone(profile).city + '، ' + getUserTimeZone(profile).countryName + ' — ' + getLocalClock(getUserTimeZone(profile).timezone),
    '🏠 الممتلكات: ' + (ownedProperties.map(item => item.emoji + ' ' + item.name + ' ×' + item.count).join('، ') || 'لا توجد'),
    '💎 قيمة الممتلكات: ' + propertyValue.toLocaleString('en-US') + ' ج',
    '⚠️ التحذيرات: ' + Number(profile.warnings || 0)
  ].join('\n');

  await sock.sendMessage(jid, uploadedPicture
    ? { image: uploadedPicture, caption }
    : picture ? { image: { url: picture }, caption } : { text: caption }, { quoted: message });
}

export function updateNickname(jid, nickname) {
  const db = getDB();
  db.users[jid] ||= { jid, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
  db.users[jid].nickname = nickname;
  saveDB(db);
}
