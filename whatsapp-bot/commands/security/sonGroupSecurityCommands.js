import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';
import { addWarning } from './warnings.js';

const COMMANDS=[
  '.حماية','.حماية تشغيل','.حماية إيقاف','.انذار','.انذارات','.مسح انذارات',
  '.سبب الانذار','.سجل المخالفات','.رابط حماية تشغيل','.رابط حماية إيقاف',
  '.سبام تشغيل','.سبام إيقاف','.قفل الروابط','.فتح الروابط',
  '.قفل الوسائط','.فتح الوسائط','.قفل الملصقات','.فتح الملصقات',
  '.قفل الأوامر','.فتح الأوامر','.تقرير الحماية'
];
const matchCommand=text=>COMMANDS.sort((a,b)=>b.length-a.length).find(command=>text===command||text.startsWith(command+' '));
const mention=jid=>'@'+String(jid||'').split('@')[0].split(':')[0];
const number=value=>Number.isFinite(Number(value))?Number(value):0;
async function isGroupAdmin(sock,jid,sender) {
  if(isDeveloper(sender)) return true;
  try {
    const metadata=await sock.groupMetadata(jid);
    return (metadata.participants||[]).some(p=>
      [p.id,p.lid,p.phoneNumber].filter(Boolean).some(id=>id===sender||(jidNumber(id)&&jidNumber(id)===jidNumber(sender)))&&
      ['admin','superadmin'].includes(p.admin)
    );
  } catch { return false; }
}
const targetFrom=(message,sender)=>getTargetJid(message)||sender;
function groupState(db,jid) { db.groups||={}; db.groups[jid]||={}; return db.groups[jid]; }
const send=(sock,jid,message,text,extra={})=>sock.sendMessage(jid,{text,...extra},{quoted:message});

export async function sonGroupSecurityCommand(sock,message,rawText) {
  const jid=message.key.remoteJid;
  if(!jid.endsWith('@g.us')) {
    if(!matchCommand(String(rawText||'').trim().replace(/\s+/g,' '))) return false;
    await send(sock,jid,message,'👥 أوامر الحماية والإنذارات تعمل داخل المجموعات فقط، ويستخدمها المشرفون.');
    return true;
  }
  const sender=message.key.participantPn||message.key.participantAlt||message.key.senderPn||message.key.participant||jid;
  const text=String(rawText||'').trim().replace(/\s+/g,' ');
  const command=matchCommand(text);
  if(!command) return false;
  if(!await isGroupAdmin(sock,jid,sender)) {
    await send(sock,jid,message,'⛔ إعدادات الحماية والإنذارات متاحة لمشرفي المجموعة أو المطور المعتمد فقط.');
    return true;
  }
  const db=getDB(),group=groupState(db,jid);
  const target=targetFrom(message,sender);
  const targetKey=jidNumber(target)||target;
  const settingMap={
    '.حماية تشغيل':['protectionEnabled',true],'.حماية إيقاف':['protectionEnabled',false],
    '.رابط حماية تشغيل':['linkProtectionEnabled',true],'.رابط حماية إيقاف':['linkProtectionEnabled',false],
    '.قفل الروابط':['linkProtectionEnabled',true],'.فتح الروابط':['linkProtectionEnabled',false],
    '.سبام تشغيل':['spamProtectionEnabled',true],'.سبام إيقاف':['spamProtectionEnabled',false],
    '.قفل الوسائط':['mediaLocked',true],'.فتح الوسائط':['mediaLocked',false],
    '.قفل الملصقات':['stickersLocked',true],'.فتح الملصقات':['stickersLocked',false],
    '.قفل الأوامر':['commandsLocked',true],'.فتح الأوامر':['commandsLocked',false]
  };
  if(settingMap[command]) {
    const [key,value]=settingMap[command];
    group[key]=value;
    saveDB(db);
    const labels={protectionEnabled:'الحماية العامة',linkProtectionEnabled:'حماية الروابط',spamProtectionEnabled:'مكافحة السبام',mediaLocked:'قفل الوسائط',stickersLocked:'قفل الملصقات',commandsLocked:'قفل الأوامر'};
    await send(sock,jid,message,(value?'✅ تم تشغيل ':'🔓 تم إيقاف ')+labels[key]+'.');
    return true;
  }
  if(command==='.حماية') {
    await send(sock,jid,message,'🛡️ 『 إعدادات حماية SON BOT 』\nالحماية العامة: '+(group.protectionEnabled===false?'متوقفة':'مفعلة')+
      '\nحماية الروابط: '+(group.linkProtectionEnabled===false?'متوقفة':'مفعلة')+
      '\nمكافحة السبام: '+(group.spamProtectionEnabled?'مفعلة':'متوقفة')+
      '\nقفل الوسائط: '+(group.mediaLocked?'مفعل':'متوقف')+
      '\nقفل الملصقات: '+(group.stickersLocked?'مفعل':'متوقف')+
      '\nقفل الأوامر: '+(group.commandsLocked?'مفعل':'متوقف')+
      '\n\nاستخدم أوامر تشغيل/إيقاف لكل إعداد.');
    return true;
  }
  if(command==='.انذار') {
    if(target===sender){await send(sock,jid,message,'👤 اعمل منشن للعضو أو رد على رسالته لإرسال إنذار.');return true;}
    const reason=text.slice(command.length).trim()||'مخالفة قوانين المجموعة';
    const result=addWarning(jid,target);
    group.warningHistory||=[];
    group.warningHistory.push({member:target,by:sender,reason:reason.slice(0,200),at:Date.now(),count:result.warnings,muted:result.muted});
    if(group.warningHistory.length>300)group.warningHistory=group.warningHistory.slice(-300);
    saveDB(db);
    await send(sock,jid,message,result.muted?'🔇 تم كتم '+mention(target)+' بعد اكتمال 3 إنذارات. السبب: '+reason:'⚠️ تم تسجيل إنذار '+(result.warnings||3)+'/3 على '+mention(target)+'.\nالسبب: '+reason,{mentions:[target]});
    return true;
  }
  if(command==='.انذارات') {
    const count=number(group.warningCounts?.[targetKey]??group.warningCounts?.[target]??db.users?.[target]?.warnings);
    await send(sock,jid,message,'⚠️ عدد إنذارات '+mention(target)+': '+count+'/3.',{mentions:[target]});
    return true;
  }
  if(command==='.مسح انذارات') {
    if(!getTargetJid(message)){await send(sock,jid,message,'👤 اعمل منشن للعضو أو رد على رسالته لمسح إنذاراته.');return true;}
    group.warningCounts||={};
    delete group.warningCounts[targetKey];
    delete group.warningCounts[target];
    if(db.users?.[target])db.users[target].warnings=0;
    saveDB(db);
    await send(sock,jid,message,'✅ تم مسح إنذارات '+mention(target)+'.',{mentions:[target]});
    return true;
  }
  if(command==='.سبب الانذار') {
    const history=(group.warningHistory||[]).filter(row=>row.member===target).slice(-5).reverse();
    await send(sock,jid,message,'📌 أسباب إنذارات '+mention(target)+'\n'+(history.length?history.map((row,i)=>(i+1)+'. '+row.reason+' — '+new Date(row.at).toLocaleString('ar-EG')).join('\n'):'لا يوجد سبب إنذار محفوظ لهذا العضو.'),{mentions:[target]});
    return true;
  }
  if(command==='.سجل المخالفات') {
    const history=(group.warningHistory||[]).slice(-20).reverse();
    await send(sock,jid,message,'📚 『 سجل مخالفات المجموعة 』\n'+(history.length?history.map((row,i)=>(i+1)+'. '+mention(row.member)+' — '+row.reason+' — '+new Date(row.at).toLocaleString('ar-EG')).join('\n'):'لا توجد مخالفات مسجلة بعد.'),{mentions:[...new Set(history.map(row=>row.member))]});
    return true;
  }
  if(command==='.تقرير الحماية') {
    const warnings=Object.values(group.warningCounts||{}).reduce((sum,value)=>sum+number(value),0);
    await send(sock,jid,message,'📊 『 تقرير الحماية 』\nالحماية العامة: '+(group.protectionEnabled===false?'متوقفة':'مفعلة')+
      '\nحماية الروابط: '+(group.linkProtectionEnabled===false?'متوقفة':'مفعلة')+
      '\nمكافحة السبام: '+(group.spamProtectionEnabled?'مفعلة':'متوقفة')+
      '\nقفل الوسائط: '+(group.mediaLocked?'مفعل':'متوقف')+
      '\nقفل الملصقات: '+(group.stickersLocked?'مفعل':'متوقف')+
      '\nقفل الأوامر: '+(group.commandsLocked?'مفعل':'متوقف')+
      '\nالإنذارات الحالية: '+warnings+'\nسجل المخالفات: '+(group.warningHistory||[]).length);
    return true;
  }
  return false;
}
