import {getDB,saveDB} from '../database/db.js';
import {isDeveloper,isOwner} from '../utils/permissions.js';
import {getTargetJid, getMentioned, getRepliedJid, jidNumber} from '../utils/helpers.js';

async function isGroupAdmin(sock, jid, sender) {
  if (isDeveloper(sender)) return true;
  if (!jid.endsWith('@g.us')) return false;
  try {
    const metadata = await sock.groupMetadata(jid);
    const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\\D/g, '');
    const senderDigits = digits(sender);
    const member = (metadata.participants || []).find(item =>
      [item.id, item.phoneNumber, item.lid].filter(Boolean).some(id =>
        id === sender || (senderDigits && digits(id) === senderDigits)
      )
    );
    return ['admin', 'superadmin'].includes(member?.admin);
  } catch { return false; }
}

export async function adminCommand(sock,m,text) {
  const jid=m.key.remoteJid,s=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.senderPn||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
  const trimmed = String(text || '').trim();
  const parts=trimmed.split(/\\s+/);
  const command=parts[0];

  if (command === '.مشرف' || trimmed.startsWith('.الغاء مشرف')) {
    if (!jid.endsWith('@g.us')) { await sock.sendMessage(jid,{text:'استخدم الأمر داخل الجروب.'}); return true; }
    if (!(await isGroupAdmin(sock, jid, s))) { await sock.sendMessage(jid,{text:'⛔ الأمر متاح لمشرفي الجروب فقط.'}); return true; }
    const target=getTargetJid(m);
    if(!target){await sock.sendMessage(jid,{text:'اعمل منشن للشخص أو رد على رسالته.'});return true;}
    let participant=target;
    if (String(participant).endsWith('@lid')) {
      try { participant = await sock.signalRepository?.lidMapping?.getPNForLID?.(participant) || participant; } catch {}
    }
    const action = command === '.مشرف' ? 'promote' : 'demote';
    try {
      await sock.groupParticipantsUpdate(jid,[participant],action);
      await sock.sendMessage(jid,{text:action==='promote'?'✅ تم ترقية العضو إلى مشرف.':'✅ تم إرجاع المشرف إلى عضو عادي.',mentions:[target]});
    } catch(error) {
      console.error('Group admin role update:', error?.message || error);
      await sock.sendMessage(jid,{text:'❌ تعذر تغيير الصلاحية. تأكد أن البوت مشرف وأن العضو موجود في الجروب.'});
    }
    return true;
  }

  if (trimmed === '.تعديل الوصف' || trimmed.startsWith('.تعديل الوصف ')) {
    if (!jid.endsWith('@g.us')) { await sock.sendMessage(jid,{text:'استخدم الأمر داخل الجروب.'}); return true; }
    if (!(await isGroupAdmin(sock, jid, s))) { await sock.sendMessage(jid,{text:'⛔ تعديل وصف الجروب متاح لمشرفيه فقط.'}); return true; }
    const nextDescription = trimmed.slice('.تعديل الوصف'.length).trim();
    try {
      if (!nextDescription) {
        const metadata = await sock.groupMetadata(jid);
        await sock.sendMessage(jid,{text:'📝 الوصف الحالي للجروب:\\n\\n' + (metadata.desc || metadata.description || 'لا يوجد وصف حالي.') + '\\n\\nلتغييره اكتب:\\n.تعديل الوصف الوصف الجديد'});
      } else {
        await sock.groupUpdateDescription(jid, nextDescription.slice(0, 2048));
        await sock.sendMessage(jid,{text:'✅ تم تحديث وصف الجروب.'});
      }
    } catch(error) {
      console.error('Group description update:', error?.message || error);
      await sock.sendMessage(jid,{text:'❌ تعذر قراءة الوصف أو تحديثه. تأكد من صلاحيات البوت.'});
    }
    return true;
  }

  if(command!=='.اضافه'||parts[1]!=='مطور') return false;
  if(!isDeveloper(s)){await sock.sendMessage(jid,{text:'⛔ إضافة المطورين للمطور الأساسي فقط.'});return true;}
  const target=getTargetJid(m);
  if(!target){await sock.sendMessage(jid,{text:'اعمل منشن للشخص أو رد على رسالته.'});return true;}
  if(isOwner(target)){await sock.sendMessage(jid,{text:'⛔ المطور الأساسي لا يمكن إضافته أو تعديل هويته من الأمر.'});return true;}
  const context = m.message?.extendedTextMessage?.contextInfo || m.message?.imageMessage?.contextInfo || m.message?.videoMessage?.contextInfo || {};
  const candidates = [...new Set([target, ...getMentioned(m), getRepliedJid(m), context.participantPn, context.participantAlt].filter(x => typeof x === 'string' && x.includes('@')) )];
  const number = candidates.map(jidNumber).find(n => n && n.length >= 8 && !n.startsWith('69033026138303'));
  const db=getDB();db.developers ||= [];
  for (const identity of candidates) if (!db.developers.includes(identity)) db.developers.push(identity);
  if (number && !db.developers.some(x => jidNumber(x) === number)) db.developers.push(number + '@s.whatsapp.net');
  const user = db.users[target] ||= { jid: target, nickname: 'عضو جديد', bank: 100, wallet: 0, hearts: 3, warnings: 0, xp: 0, xpMessageCount: 0 };
  user.rank = 50;
  saveDB(db);
  await sock.sendMessage(jid,{text:`👑 تمت إضافة @${target.split('@')[0]} مطورًا برتبة الإمبراطور.\n🆔 تم حفظ المعرف والرقم المتاحين.`,mentions:[target]});
  return true;
}
