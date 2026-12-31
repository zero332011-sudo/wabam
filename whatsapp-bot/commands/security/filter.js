import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { addWarning, isMuted } from './warnings.js';
import { jidNumber } from '../../utils/helpers.js';

const DEFAULT_BLOCKED_WORDS = [
  'كسمك','كس امك','كسم امك','كسختك','كس اختك','ابن المتناكة','ابن المتناكه',
  'ابن الشرموطة','ابن الشرموطه','شرموط','شرموطة','شرموطه','متناك','متناكه',
  'قحبة','قحبه','يا عرص','عرص','يلعن دينك','يلعن ابوك','يلعن امك','خول',
  'منيوك','منيوكه','طيز','زب','كس','نيك','احا','خرا','وسخ',
  'يا غبي','غبي','حمار','حقير','تافه','قذر','يا فاشل','فاشل','اهبل','متخلف','يا كذاب','كذاب'
];
const spamWindows = new Map();
const LINK_PATTERN = /(?:https?:\/\/|www\.|(?:wa\.me|chat\.whatsapp\.com|whatsapp\.com\/(?:channel|invite)|t\.me|telegram\.me|discord\.gg|discord\.com\/invite|bit\.ly|tinyurl\.com)\b|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|info|biz|io|gg|me|co|app|dev|xyz|site|online|store|link|ly|eg|uk|us|tv|tech|ai)(?:[/:?#][^\s]*)?)/i;

const normalize = value => String(value || '').toLowerCase().normalize('NFKC')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[\u200B-\u200F\uFEFF]/g, '')
  .replace(/[\s\p{P}\p{S}_]+/gu, '');

function normalizedTokens(value) {
  return String(value || '').toLowerCase().normalize('NFKC')
    .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
    .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[\u200B-\u200F\uFEFF]/g, '')
    .split(/[^\p{L}\p{N}]+/u).map(normalize).filter(Boolean);
}

async function isGroupAdmin(sock, jid, memberJid) {
  try {
    const meta = await sock.groupMetadata(jid);
    const number = jidNumber(memberJid);
    return (meta.participants || []).some(p =>
      [p.id, p.lid, p.phoneNumber].some(id => id && (id === memberJid || (number && jidNumber(id) === number))) &&
      ['admin', 'superadmin'].includes(p.admin)
    );
  } catch (error) {
    console.warn('تعذر التحقق من صلاحية العضو أثناء فلتر الروابط:', error?.message || error);
    return false;
  }
}

async function handleLink(sock, m, jid, sender) {
  try {
    await sock.sendMessage(jid, { delete: m.key });
  } catch (error) {
    console.error('تعذر حذف الرابط؛ تأكد أن البوت مشرف:', error?.message || error);
  }

  const db = getDB();
  db.groups[jid] ||= {};
  const group = db.groups[jid];
  group.linkWarnings ||= {};
  const count = Math.min(3, Number(group.linkWarnings[sender] || 0) + 1);
  group.linkWarnings[sender] = count;
  saveDB(db);

  if (count < 3) {
    await sock.sendMessage(jid, {
      text: `🔗 ممنوع إرسال الروابط في المجموعة يا @${sender.split('@')[0]}.\n⚠️ الإنذار ${count}/3 — الإنذار الثالث يؤدي إلى الطرد.`,
      mentions: [sender]
    }, { quoted: m });
    return true;
  }

  try {
    await sock.groupParticipantsUpdate(jid, [sender], 'remove');
    delete group.linkWarnings[sender];
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `🚪 تم طرد @${sender.split('@')[0]} بعد 3 إنذارات بسبب إرسال الروابط.`,
      mentions: [sender]
    });
  } catch (error) {
    console.error('تعذر طرد عضو بعد 3 إنذارات روابط؛ تأكد أن البوت مشرف:', error?.message || error);
    await sock.sendMessage(jid, {
      text: `⛔ @${sender.split('@')[0]} وصل إلى 3/3 إنذارات روابط، لكن لم أستطع طرده. لازم يكون البوت مشرفًا. سيظل الإنذار الثالث محفوظًا وسأعيد محاولة الطرد عند تكرار المخالفة.`,
      mentions: [sender]
    });
  }
  return true;
}

export async function filterMessage(sock, m, text) {
  const jid = m.key.remoteJid, sender = m.key.participant || jid;
  if (!jid.endsWith('@g.us') || isDeveloper(sender)) return false;
  if (isMuted(sender, jid, [m.key.participant, m.key.participantPn, m.key.participantAlt, m.key.senderPn, m.key.senderLid].filter(Boolean))) return true;

  const db = getDB();
  const group = db.groups?.[jid] || {};
  if (group.protectionEnabled === false) return false;
  const messageTypes = Object.keys(m.message || {});
  const isSticker = messageTypes.includes('stickerMessage');
  const isMedia = messageTypes.some(type => ['imageMessage','videoMessage','audioMessage','documentMessage'].includes(type));
  const isFile = messageTypes.includes('documentMessage');
  if (group.emergencyMode && !await isGroupAdmin(sock, jid, sender)) {
    try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
    return true;
  }
  if (group.filesLocked && isFile && !await isGroupAdmin(sock, jid, sender)) {
    try { await sock.sendMessage(jid, { delete: m.key }); } catch {}
    await sock.sendMessage(jid, { text: '🚫 إرسال الملفات مقفول في هذه المجموعة.' }, { quoted: m });
    return true;
  }
  if ((group.mediaLocked && isMedia) || (group.stickersLocked && isSticker)) {
    if (await isGroupAdmin(sock, jid, sender)) return false;
    try { await sock.sendMessage(jid, { delete: m.key }); }
    catch (error) { console.error('تعذر حذف الوسائط المقفولة؛ تأكد أن البوت مشرف:', error?.message || error); }
    await sock.sendMessage(jid, { text: group.stickersLocked && isSticker ? '🚫 الملصقات مقفولة في هذه المجموعة.' : '🚫 إرسال الوسائط مقفول في هذه المجموعة.', mentions: [sender] }, { quoted: m });
    return true;
  }
  const inviteLink = /(?:chat\\.whatsapp\\.com\\/|whatsapp\\.com\\/(?:channel|invite)\\/)/i.test(String(text || ''));
  const hasLink = (group.linkProtectionEnabled !== false && LINK_PATTERN.test(String(text || ''))) || (group.inviteProtectionEnabled && inviteLink);
  const tokens = normalizedTokens(text), compact = tokens.join('');
  const blocked = [...DEFAULT_BLOCKED_WORDS, ...(db.blockedWords || []), ...(group.wordFilterEnabled ? (group.blockedWords || []) : [])].map(normalize).filter(Boolean);
  const badWord = blocked.some(word => word.length <= 3 ? tokens.includes(word) : compact.includes(word));
  const badEmoji = (db.blockedEmojis || []).some(e => e && String(text || '').includes(e));
  let spam = false;
  if ((group.spamProtectionEnabled || group.repeatProtectionEnabled) && String(text || '').trim()) {
    const key = jid + ':' + sender;
    const now = Date.now(), value = normalize(text);
    const previous = spamWindows.get(key);
    const record = previous && previous.value === value && now - previous.firstAt <= 10000
      ? { value, firstAt: previous.firstAt, count: previous.count + 1 }
      : { value, firstAt: now, count: 1 };
    spamWindows.set(key, record);
    if (spamWindows.size > 3000) spamWindows.clear();
    spam = record.count >= 4;
  }
  if (!hasLink && !badWord && !badEmoji && !spam) return false;
  // افحص صلاحية المشرف فقط عند وجود مخالفة محتملة لتجنب طلب بيانات المجموعة مع كل رسالة.
  if (await isGroupAdmin(sock, jid, sender)) return false;
  if (hasLink) return handleLink(sock, m, jid, sender);
  if (spam) {
    try { await sock.sendMessage(jid, { delete: m.key }); }
    catch (error) { console.error('تعذر حذف السبام؛ تأكد أن البوت مشرف:', error?.message || error); }
    const result = addWarning(jid, sender);
    await sock.sendMessage(jid, { text: result.muted
      ? '🔇 @' + sender.split('@')[0] + ' تم كتمه 30 دقيقة بعد تكرار الرسائل.'
      : '⚠️ @' + sender.split('@')[0] + ' توقف عن تكرار الرسائل. الإنذار ' + result.warnings + '/3.', mentions:[sender] }, { quoted:m });
    return true;
  }

  // احذف رسالة الشتيمة أولًا، ثم طبّق نظام الإنذارات والكتم الحالي.
  try {
    await sock.sendMessage(jid, { delete: m.key });
  } catch (error) {
    console.error('تعذر حذف الرسالة المسيئة؛ تأكد أن البوت مشرف:', error?.message || error);
  }
  const result = addWarning(jid, sender);
  await sock.sendMessage(jid, {
    text: result.muted
      ? `🔇 @${sender.split('@')[0]} تم كتمه 30 دقيقة بعد 3 إنذارات.`
      : `⚠️ @${sender.split('@')[0]} ممنوع استخدام الشتائم أو المحتوى المحظور. الإنذار ${result.warnings}/3`,
    mentions: [sender]
  }, { quoted: m });
  return true;
}
