import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { isGroupAdmin as checkGroupAdmin, isBotGroupAdmin } from '../../utils/groupAdmin.js';
import { getTargetJid, getMentioned, getRepliedJid, jidNumber } from '../../utils/helpers.js';
import fs from 'node:fs/promises';
import path from 'node:path';

const pendingDeveloperAdds = new Map();

async function isGroupAdmin(sock, jid, sender, message) {
  const key = message?.key || {};
  const aliases = [key.participant, key.participantAlt, key.participantPn, key.senderPn, key.senderLid, key.remoteJidAlt];
  return isDeveloper(sender) || await checkGroupAdmin(sock, jid, sender, aliases);
}

export async function adminCommand(sock,m,text) {
  const jid=m.key.remoteJid,s=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.senderPn||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
  const trimmed = String(text || '').trim();
  const parts=trimmed.split(/\s+/);
  const command=parts[0];

  if (command === '.مشرف' || trimmed.startsWith('.رفع مشرف') || trimmed.startsWith('.الغاء مشرف') || trimmed.startsWith('.تنزيل مشرف')) {
    if (!jid.endsWith('@g.us')) { await sock.sendMessage(jid,{text:'استخدم الأمر داخل الجروب.'}); return true; }
    if (!(await isGroupAdmin(sock, jid, s, m))) { await sock.sendMessage(jid,{text:'⛔ الأمر للمشرفين فقط.'},{quoted:m}); return true; }
    if (!(await isBotGroupAdmin(sock, jid))) { await sock.sendMessage(jid,{text:'⚠️ لازم يكون البوت مشرفًا في المجموعة لتنفيذ هذا الأمر.'},{quoted:m}); return true; }
    const target=getTargetJid(m);
    if(!target){await sock.sendMessage(jid,{text:'اعمل منشن للشخص أو رد على رسالته.'});return true;}
    let participant=target;
    if (String(participant).endsWith('@lid')) {
      try { participant = await sock.signalRepository?.lidMapping?.getPNForLID?.(participant) || participant; } catch {}
    }
    const action = (command === '.مشرف' || trimmed.startsWith('.رفع مشرف')) ? 'promote' : 'demote';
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
    if (!(await isGroupAdmin(sock, jid, s))) { await sock.sendMessage(jid,{text:'> _⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_\n\n⛔ هذا الأمر لمشرفي المجموعة فقط.'}); return true; }
    const nextDescription = trimmed.slice('.تعديل الوصف'.length).trim();
    try {
      if (!nextDescription) {
        const metadata = await sock.groupMetadata(jid);
        await sock.sendMessage(jid,{text:'📝 الوصف الحالي للجروب:\n\n' + (metadata.desc || metadata.description || 'لا يوجد وصف حالي.') + '\n\nلتغييره اكتب:\n.تعديل الوصف الوصف الجديد'});
      } else {
        await sock.groupUpdateDescription(jid, nextDescription.slice(0, 512));
        await sock.sendMessage(jid,{text:'✅ تم تحديث وصف الجروب.'});
      }
    } catch(error) {
      console.error('Group description update:', error?.message || error);
      await sock.sendMessage(jid,{text:'❌ تعذر قراءة الوصف أو تحديثه. تأكد من صلاحيات البوت.'});
    }
    return true;
  }

  const pendingKey = String(s) + ':' + String(jid);
  if (trimmed === 'developer:add:confirm' || trimmed === 'developer:add:cancel') {
    const pending = pendingDeveloperAdds.get(pendingKey);
    if (!pending) {
      await sock.sendMessage(jid,{text:'⌛ لا توجد إضافة مطور معلّقة. ابدأ الأمر من جديد.'},{quoted:m});
      return true;
    }
    pendingDeveloperAdds.delete(pendingKey);
    if (trimmed === 'developer:add:cancel') {
      await sock.sendMessage(jid,{text:'تم إلغاء إضافة المطور.'},{quoted:m});
      return true;
    }
    const db=getDB();db.developers ||= [];
    for (const identity of pending.candidates) if (!db.developers.includes(identity)) db.developers.push(identity);
    if (pending.number && !db.developers.some(x => jidNumber(x) === pending.number)) db.developers.push(pending.number + '@s.whatsapp.net');
    const user = db.users[pending.target] ||= { jid: pending.target, nickname: 'عضو جديد', bank: 100, wallet: 0, hearts: 3, warnings: 0, xp: 0, xpMessageCount: 0 };
    user.rank = 50;
    saveDB(db);
    try {
      const directory = path.join(process.env.SHARED_DATA_DIR || path.resolve(process.env.DATA_DIR || '.', '..', 'shared'));
      await fs.mkdir(directory, { recursive: true });
      const file = path.join(directory, 'developers.json');
      let shared = { developers: [] };
      try { shared = JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
      shared.developers = [...new Set([...(Array.isArray(shared.developers) ? shared.developers : []), ...pending.candidates, ...(pending.number ? [pending.number + '@s.whatsapp.net'] : [])])];
      const temp = file + '.tmp';
      await fs.writeFile(temp, JSON.stringify(shared), { mode: 0o600 });
      await fs.rename(temp, file);
    } catch (error) {
      console.warn('Shared developer list update failed:', error?.message || error);
    }
    await sock.sendMessage(jid,{text:'👑 تمت إضافة @'+pending.target.split('@')[0].split(':')[0]+' مطورًا برتبة الإمبراطور.\n🆔 تم حفظ معرف واتساب والرقم المتاحين.',mentions:[pending.target]},{quoted:m});
    return true;
  }

  if(command!=='.اضافه'||parts[1]!=='مطور') return false;
  if(!isDeveloper(s)){await sock.sendMessage(jid,{text:'> _⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_\n\n⛔ هذا الأمر للمطور فقط.'});return true;}
  let target=getTargetJid(m);
  if(!target){await sock.sendMessage(jid,{text:'اعمل منشن حقيقي للشخص أو رد على رسالته.'});return true;}
  if(isOwner(target)){await sock.sendMessage(jid,{text:'⛔ المطور الأساسي لا يمكن إضافته أو تعديل هويته من الأمر.'});return true;}
  if (String(target).endsWith('@lid')) {
    try { target = await sock.signalRepository?.lidMapping?.getPNForLID?.(target) || target; } catch {}
  }
  const context = m.message?.extendedTextMessage?.contextInfo || m.message?.imageMessage?.contextInfo || m.message?.videoMessage?.contextInfo || {};
  const candidates = [...new Set([target, ...getMentioned(m), getRepliedJid(m), context.participantPn, context.participantAlt].filter(x => typeof x === 'string' && x.includes('@')))];
  const number = candidates.filter(value => value.endsWith('@s.whatsapp.net')).map(jidNumber)
    .find(n => n && n.length >= 8 && !n.startsWith('69033026138303'));
  let phoneJid = target;
  if (number && typeof sock.onWhatsApp === 'function') {
    try {
      const matches = await sock.onWhatsApp(number);
      const account = Array.isArray(matches) ? matches.find(item => item?.exists && item?.jid) : null;
      if (account?.jid) phoneJid = account.jid;
    } catch {}
  }
  const finalCandidates = [...new Set([phoneJid, target, ...candidates])];
  const finalNumber = phoneJid.endsWith('@s.whatsapp.net') ? jidNumber(phoneJid) : number;
  if (isOwner(phoneJid)) {
    await sock.sendMessage(jid,{text:'⛔ المطور الأساسي لا يمكن تعديل هويته من الأمر.'},{quoted:m});
    return true;
  }
  pendingDeveloperAdds.set(pendingKey, { target: phoneJid, candidates: finalCandidates, number: finalNumber });
  const prompt = '👑 تأكيد إضافة مطور جديد\n\n👤 العضو: @' + phoneJid.split('@')[0].split(':')[0] +
    '\n🆔 معرف واتساب: ' + phoneJid + '\n📱 الرقم: ' + (finalNumber ? '+' + finalNumber : 'غير متاح') +
    '\n\nهل تؤكد منحه رتبة المطور؟';
  try {
    const { sendButtons } = await import('baileys-buttons');
    await sendButtons(sock, jid, {
      title: 'تأكيد إضافة مطور', text: prompt, footer: 'SON BOT',
      buttons: [{ id: 'developer:add:confirm', displayText: '✅ تأكيد الإضافة' }, { id: 'developer:add:cancel', displayText: '❌ إلغاء' }],
      mentions: [phoneJid], ai: false
    });
  } catch {
    await sock.sendMessage(jid, { text: prompt + '\n\nاكتب developer:add:confirm للتأكيد أو developer:add:cancel للإلغاء.', mentions: [phoneJid] }, { quoted: m });
  }
  return true;
}
