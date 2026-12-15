import { getDB, saveDB } from '../database/db.js';
import { isDeveloper } from '../utils/permissions.js';
import { getTargetJid, jidNumber } from '../utils/helpers.js';
import { muteRecordKey } from '../system/warnings.js';
async function canManage(sock,jid,sender) {
 if(isDeveloper(sender)) return true;
 try { const meta=await sock.groupMetadata(jid); return meta.participants.some(p=>(p.id===sender||p.lid===sender||jidNumber(p.id)===jidNumber(sender))&&['admin','superadmin'].includes(p.admin)); } catch{return false;}
}
async function isBotAdmin(sock,jid) {
 try { const meta=await sock.groupMetadata(jid),me=sock.user||{},ids=new Set([me.id,me.lid].filter(Boolean)),nums=new Set([jidNumber(me.id),jidNumber(me.lid)].filter(Boolean));
 return meta.participants.some(p=>(ids.has(p.id)||ids.has(p.lid)||[jidNumber(p.id),jidNumber(p.lid),jidNumber(p.phoneNumber)].some(n=>n&&nums.has(n)))&&['admin','superadmin'].includes(p.admin)); } catch{return false;}
}
export async function moderationCommand(sock,m,text) {
 const jid=m.key.remoteJid,sender=m.key.participant||jid,normalized=text.trim().replace(/\s+/g,' ');
 let cmd=normalized.split(' ')[0];
 if(normalized.startsWith('.كتم-')) cmd='.كتم';
 else if(normalized.startsWith('.فك_كتم-')||normalized.startsWith('.فك-كتم-')||normalized.startsWith('.فك كتم')) cmd='.فك كتم';
 else if(normalized.startsWith('.طرد-')) cmd='.طرد';
 else if(normalized.startsWith('.تنزيل_مشرف')) cmd='.تنزيل_مشرف';
 else if(/^\.(كتم|كتمل) الجروب(?:\s|$)/.test(normalized)) cmd='.كتم الجروب';
 else if(normalized.startsWith('.فك الجروب')) cmd='.فك الجروب';
 if(normalized.startsWith('.منشن')) cmd='.منشن';
 if(!['.كتم','.فك','.فك_كتم','.فك كتم','.كتم الجروب','.فك الجروب','.طرد','.تنزيل_مشرف','.منشن'].includes(cmd)) return false;
 if(!jid.endsWith('@g.us')) { await sock.sendMessage(jid,{text:'🛡️ هذا الأمر متاح داخل المجموعات فقط.'}); return true; }
 if(cmd==='.تنزيل_مشرف'&&!isDeveloper(sender)) { await sock.sendMessage(jid,{text:'⛔ تنزيل المشرف مخصص لرقم واتساب الأساسي والمطور فقط.'}); return true; }
 if(!await canManage(sock,jid,sender)) { await sock.sendMessage(jid,{text:'⛔ الأمر لمشرفي المجموعة أو المطور المعتمد فقط.'}); return true; }
 if(cmd==='.منشن') {
  const args=normalized.split(/\s+/);
  const count=args[1]&&/^\d+$/.test(args[1])?Number(args[1]):1;
  if(!Number.isInteger(count)||count<1||count>10){await sock.sendMessage(jid,{text:'⚠️ استخدم رقمًا من 1 إلى 10: .منشن [1-10]'});return true;}
  let meta;
  try{meta=await sock.groupMetadata(jid);}catch(error){await sock.sendMessage(jid,{text:'❌ تعذر قراءة أعضاء المجموعة لإرسال المنشن.'});return true;}
  const selfIds=new Set([sock.user?.id,sock.user?.lid].filter(Boolean));
  const selfNumbers=new Set([jidNumber(sock.user?.id),jidNumber(sock.user?.lid)].filter(Boolean));
  const unique=new Map();
  for(const member of meta.participants||[]){
   const raw=member.phoneNumber||member.id||member.lid;
   if(!raw)continue;
   const candidate=String(raw).includes('@')?String(raw):String(raw).replace(/\D/g,'')+'@s.whatsapp.net';
   const number=jidNumber(candidate);
   if(selfIds.has(candidate)||(number&&selfNumbers.has(number)))continue;
   if(number&&!unique.has(number))unique.set(number,candidate);
  }
  const members=[...unique.values()];
  if(!members.length){await sock.sendMessage(jid,{text:'ℹ️ لا يوجد أعضاء آخرون لمنشنهم.'});return true;}
  const line=members.map(id=>'@'+jidNumber(id)).join(' ');
  await sock.sendMessage(jid,{text:'📢 تنبيه جماعي لأعضاء المجموعة\n━━━━━━━━━━━━━━━━\n'+Array(count).fill(line).join('\n'),mentions:members});
  return true;
 }
 if(cmd==='.كتم الجروب'||cmd==='.فك الجروب') {
  const mute=cmd==='.كتم الجروب';
  if(mute&&!await isBotAdmin(sock,jid)){await sock.sendMessage(jid,{text:'❌ لازم البوت يكون مشرفًا حتى يستطيع حذف رسائل الأعضاء.'});return true;}
  const db=getDB(); db.groups[jid]||={prayerEnabled:true}; db.groups[jid].messageMute=mute; saveDB(db);
  await sock.sendMessage(jid,{text:mute?'🔒 تم كتم المجموعة. سيتم حذف رسائل الأعضاء تلقائيًا حتى تستخدم .فك الجروب.':'🔓 تم فك كتم المجموعة. عادت الرسائل للظهور بشكل طبيعي.'}); return true;
 }
 const target=getTargetJid(m);
 if(!target){await sock.sendMessage(jid,{text:'👤 اعمل منشن للمشرف أو رد على رسالته بالأمر.'});return true;}
 if(cmd==='.تنزيل_مشرف') {
  if(jidNumber(target)===jidNumber(sender)||jidNumber(target)===jidNumber(sock.user?.id)||jidNumber(target)===jidNumber(sock.user?.lid)) {
   await sock.sendMessage(jid,{text:'⛔ لا يمكن تنزيل صلاحيتك أو صلاحية البوت بهذه الطريقة.'}); return true;
  }
  if(!await isBotAdmin(sock,jid)){await sock.sendMessage(jid,{text:'❌ لازم البوت يكون مشرفًا حتى يحاول تنزيل مشرف آخر.'});return true;}
  try {
   const meta=await sock.groupMetadata(jid);
   const member=meta.participants.find(p=>p.id===target||p.lid===target||jidNumber(p.id)===jidNumber(target)||jidNumber(p.phoneNumber)===jidNumber(target));
   if(!member){await sock.sendMessage(jid,{text:'⚠️ العضو غير موجود في المجموعة.'});return true;}
   if(!['admin','superadmin'].includes(member.admin)){await sock.sendMessage(jid,{text:'ℹ️ العضو ليس مشرفًا حاليًا.'});return true;}
   const targetJid=member.id||member.phoneNumber||target;
   await sock.groupParticipantsUpdate(jid,[targetJid],'demote');
   await sock.sendMessage(jid,{text:'🛡️ تم إرسال طلب تنزيل صلاحية المشرف إلى واتساب. إذا كان العضو منشئ المجموعة فقد يرفض واتساب العملية.',mentions:[targetJid]});
  } catch(error) {
   console.warn('Demote group admin failed:',error?.message||error);
   await sock.sendMessage(jid,{text:'❌ واتساب رفض تنزيل هذا المشرف أو أن صلاحيات البوت لا تسمح بذلك. لا يمكن تجاوز حماية منشئ المجموعة.'});
  }
  return true;
 }
 if(jidNumber(target)===jidNumber(sender)||isDeveloper(target)){await sock.sendMessage(jid,{text:'⛔ لا يمكن تنفيذ الأمر على نفسك أو على المطور.'});return true;}
 if(cmd==='.طرد') {
  if(!await isBotAdmin(sock,jid)){await sock.sendMessage(jid,{text:'❌ يجب أن يكون البوت مشرفًا حتى يطرد الأعضاء.'});return true;}
  try{await sock.groupParticipantsUpdate(jid,[target],'remove');await sock.sendMessage(jid,{text:`🚪 تم طرد @${target.split('@')[0]} بنجاح.`,mentions:[target]});}
  catch{await sock.sendMessage(jid,{text:'❌ لم أستطع طرد العضو. تأكد من صلاحيات البوت.'});} return true;
 }
 const mute=cmd==='.كتم';
 if(mute&&!await isBotAdmin(sock,jid)){await sock.sendMessage(jid,{text:'❌ لازم البوت يكون مشرفًا حتى يستطيع حذف رسائل العضو المكتوم.'});return true;}
 let memberAliases=[target];
 let memberTarget=target;
 try {
  const meta=await sock.groupMetadata(jid);
  const member=(meta.participants||[]).find(p=>
   [p.id,p.lid,p.phoneNumber].filter(Boolean).some(id=>id===target||(jidNumber(id)&&jidNumber(id)===jidNumber(target)))
  );
  if(member) {
   memberAliases=[target,member.id,member.lid,member.phoneNumber].filter((value,index,array)=>value&&array.indexOf(value)===index);
   memberTarget=member.phoneNumber||member.id||member.lid||target;
  }
 } catch(error) {
  console.warn('تعذر توحيد هوية العضو لأمر الكتم:',error?.message||error);
 }
 const db=getDB();
 if(mute) db.muted[muteRecordKey(jid,memberTarget)]={until:0,group:jid,manual:true,by:sender,aliases:memberAliases};
 else {
  for(const [key,record] of Object.entries(db.muted||{})) {
   if(record.group!==jid) continue;
   const aliases=[key,...(Array.isArray(record.aliases)?record.aliases:[])];
   if(aliases.some(alias=>memberAliases.some(candidate=>alias===candidate||(jidNumber(alias)&&jidNumber(alias)===jidNumber(candidate))))) delete db.muted[key];
  }
 }
 saveDB(db);
 await sock.sendMessage(jid,{text:mute?'🔇 تم كتم @'+jidNumber(memberTarget)+'. سيتم حذف رسائله تلقائيًا في هذه المجموعة فقط حتى تستخدم .فك كتم.':'🔊 تم فك كتم @'+jidNumber(memberTarget)+'. لن يتم حذف رسائله بعد الآن.',mentions:[memberTarget]});
 return true;
}
