import { getDB, getUser, saveDB } from '../database/db.js';
import { ranks } from '../config/settings.js';
import { isDeveloper } from '../utils/permissions.js';

export function getProfile(jid) {
  return getUser(jid);
}

export async function sendProfile(sock, message, target) {
  const jid = message.key.remoteJid;
  const who = target || message.key.participant || jid;
  const user = getUser(who);
  let picture;
  try { picture = await sock.profilePictureUrl(who, 'image'); } catch {}
  const developer = isDeveloper(who);
  let whatsappId = user.whatsappId || (String(who).endsWith('@lid') ? who : '');
  if (!whatsappId) {
    try { whatsappId = await sock.signalRepository?.lidMapping?.getLIDForPN?.(who) || ''; } catch {}
  }
  const caption = [
    '👤 ═══ معلومات العضو ═══',
    '🏷️ اللقب: ' + (user.nickname || 'عضو جديد'),
    '📱 الرقم: ' + (user.whatsappNumber ? '+' + user.whatsappNumber : (String(who).endsWith('@s.whatsapp.net') ? '+' + who.split('@')[0].split(':')[0] : 'غير متاح')),
    '🆔 معرف واتساب: ' + (whatsappId || 'غير متاح'),
    '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[user.rank] || 'غير محددة')),
    '🛡️ الصفة: ' + (developer ? 'المطور' : 'عضو'),
    '🏦 البنك: ' + Number(user.bank || 0) + ' جنيه',
    '👛 المحفظة: ' + Number(user.wallet || 0) + ' جنيه',
    '⭐ نقاط الخبرة: ' + Number(user.xp || 0),
    '⚠️ التحذيرات: ' + Number(user.warnings || 0)
  ].join('\n');
  await sock.sendMessage(jid, picture
    ? { image: { url: picture }, caption }
    : { text: caption }, { quoted: message });
}

export function updateNickname(jid, nickname) {
  const db = getDB();
  db.users[jid] ||= { jid, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
  db.users[jid].nickname = nickname;
  saveDB(db);
}
