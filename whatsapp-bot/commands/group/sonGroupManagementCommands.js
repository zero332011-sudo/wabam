import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { isBotGroupAdmin } from '../../utils/groupAdmin.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';

export const SON_GROUP_MANAGEMENT_COMMANDS=['.طلبات','.رابط الأساسي','.تغير الاسم','.قبول الكل','.قبول','.إبقاء','.لقبي في المجموعة','.رسالة المجموعة','.إعدادات المجموعة','.لعبي','.وداع تشغيل','.وداع إيقاف','.تعيين صورة المجموعة','.تغيير صورة المجموعة','.تثبيت رسالة','.إلغاء تثبيت رسالة','.قفل المجموعة','.فتح المجموعة','.وضع المجموعة'];
const COMMANDS = SON_GROUP_MANAGEMENT_COMMANDS;
const mention=id=>'@'+String(id||'').split('@')[0].split(':')[0];
async function isAdmin(sock,jid,sender) {
  if(isDeveloper(sender)) return true;
  try {
    const meta=await sock.groupMetadata(jid);
    return (meta.participants||[]).some(p=>[p.id,p.lid,p.phoneNumber].filter(Boolean).some(id=>id===sender||(jidNumber(id)&&jidNumber(id)===jidNumber(sender)))&&['admin','superadmin'].includes(p.admin));
  } catch { return false; }
}
const reply=(sock,jid,m,text,extra={})=>sock.sendMessage(jid,{text,...extra},{quoted:m});
function normalizeNickname(value){return String(value||'').trim().replace(/\s+/g,' ').slice(0,32);}

export async function sonGroupManagementCommand(sock,m,rawText) {
  const jid=m.key.remoteJid;
  const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.senderPn||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
  const text=String(rawText||'').trim().replace(/\s+/g,' ');
  const command=COMMANDS.sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
  if(!command)return false;
  // '.قبول تحدي' belongs to the competitions handler, not join requests.
  if(command==='.قبول'&&/^\.قبول تحدي(?:\s|$)/.test(text))return false;
  if(!jid.endsWith('@g.us')){await reply(sock,jid,m,'👥 هذا الأمر متاح داخل مجموعة واتساب.');return true;}
  const privilegedGroupCommands=['.رابط الأساسي','.تغير الاسم','.قبول','.قبول الكل','.إبقاء','.رسالة المجموعة','.إعدادات المجموعة','.وداع تشغيل','.وداع إيقاف','.تعيين صورة المجموعة','.تغيير صورة المجموعة','.تثبيت رسالة','.إلغاء تثبيت رسالة','.قفل المجموعة','.فتح المجموعة','.وضع المجموعة'];
  if(privilegedGroupCommands.includes(command)&&!await isAdmin(sock,jid,sender)){await reply(sock,jid,m,'⛔ الأمر للمشرفين فقط.');return true;}
  if(privilegedGroupCommands.includes(command)&&!await isBotGroupAdmin(sock,jid)){await reply(sock,jid,m,'⚠️ لازم يكون البوت مشرفًا في المجموعة لتنفيذ هذا الأمر.');return true;}
  const db=getDB();db.groups||={};db.groups[jid]||={};const group=db.groups[jid];
  if(command==='.طلبات'){
    if(!await isAdmin(sock,jid,sender)){await reply(sock,jid,m,'⛔ عرض الطلبات للمشرفين فقط.');return true;}
    try {
      const list=await sock.groupRequestParticipantsList(jid);const requests=Array.isArray(list)?list:[];
      const ids=requests.map(row=>row.jid||row.id||row.phoneNumber).filter(Boolean);
      await reply(sock,jid,m,ids.length?'📋 طلبات الانضمام:\n'+ids.map((id,i)=>(i+1)+'. '+mention(id)).join('\n')+'\n\nللقبول: رد على رسالة العضو أو منشنه مع .قبول، أو .قبول الكل.':'لا توجد طلبات انضمام معلقة.',{mentions:ids});
    } catch {await reply(sock,jid,m,'❌ تعذر جلب الطلبات. تأكد من صلاحيات البوت.');}
    return true;
  }
  if(command==='.رابط الأساسي'){
    const primary=db.communityGroups?.primary?.id;
    if(!primary){await reply(sock,jid,m,'⚠️ لم يتم تعيين مجموعة أساسية لهذا الرقم بعد.');return true;}
    try{
      const saved=db.communityGroups.primary.link;
      const link=saved||('https://chat.whatsapp.com/'+await sock.groupInviteCode(primary));
      if(!saved){db.communityGroups.primary.link=link;saveDB(db);}
      await reply(sock,jid,m,'🔗 رابط المجموعة الأساسية:\n'+link);
    }catch{await reply(sock,jid,m,'❌ تعذر جلب رابط المجموعة الأساسية. تأكد من صلاحيات الرقم داخلها.');}
    return true;
  }
  if(command==='.تغير الاسم'){
    const name=text.slice(command.length).trim();
    if(!name){await reply(sock,jid,m,'✏️ الاستخدام: .تغير الاسم الاسم الجديد للمجموعة');return true;}
    try{await sock.groupUpdateSubject(jid,name.slice(0,100));await reply(sock,jid,m,'✅ تم تغيير اسم المجموعة.');}
    catch{await reply(sock,jid,m,'❌ تعذر تغيير اسم المجموعة. تأكد أن البوت مشرف.');}
    return true;
  }
  if(command==='.قبول'||command==='.قبول الكل'){
    let requests=[];
    try{const list=await sock.groupRequestParticipantsList(jid);requests=Array.isArray(list)?list:[];}
    catch{await reply(sock,jid,m,'❌ تعذر قراءة طلبات الانضمام. قد لا تدعم نسخة واتساب هذه الميزة أو لا يملك البوت الصلاحية.');return true;}
    const target=getTargetJid(m);
    const selected=command==='.قبول الكل'?requests:requests.filter(row=>[row.jid,row.id,row.phoneNumber].filter(Boolean).some(id=>id===target||(target&&jidNumber(id)&&jidNumber(id)===jidNumber(target))));
    const ids=selected.map(row=>row.jid||row.id||row.phoneNumber).filter(Boolean).slice(0,100);
    if(!ids.length){await reply(sock,jid,m,command==='.قبول الكل'?'لا توجد طلبات انضمام معلقة.':'اعمل منشن لصاحب الطلب أو رد على رسالته.');return true;}
    try{
      await sock.groupRequestParticipantsUpdate(jid,ids,'approve');
      await reply(sock,jid,m,'✅ تمت الموافقة على '+ids.length+' طلب انضمام.',{mentions:ids});
    }catch{await reply(sock,jid,m,'❌ واتساب رفض الموافقة على الطلبات. تحقق من صلاحيات البوت وحالة الطلبات.');}
    return true;
  }
  if(command==='.إبقاء'){
    const target=getTargetJid(m);
    if(!target){await reply(sock,jid,m,'👤 رد على رسالة إنذار العضو أو اعمل له منشن لاستخدام .إبقاء.');return true;}
    const keys=Object.keys(group.linkWarnings||{});
    for(const key of keys)if(key===target||(jidNumber(key)&&jidNumber(key)===jidNumber(target)))delete group.linkWarnings[key];
    for(const key of Object.keys(group.warningCounts||{}))if(key===target||(jidNumber(key)&&jidNumber(key)===jidNumber(target)))delete group.warningCounts[key];
    saveDB(db);
    await reply(sock,jid,m,'✅ تم إبقاء '+mention(target)+' ومسح عدّاد إنذارات الروابط الحالي.',{mentions:[target]});
    return true;
  }
  if(command==='.لقبي في المجموعة'){
    const nickname=normalizeNickname(text.slice(command.length));
    group.nicknames||={};
    if(!nickname){await reply(sock,jid,m,'🏷️ لقبك في هذه المجموعة: '+(group.nicknames[sender]||'غير محدد')+'\nلتغييره: .لقبي في المجموعة لقبك الجديد');return true;}
    group.nicknames[sender]=nickname;saveDB(db);
    await reply(sock,jid,m,'✅ تم حفظ لقبك في هذه المجموعة: '+nickname);
    return true;
  }
  if(command==='.رسالة المجموعة'){
    const value=text.slice(command.length).trim();
    if(!value){await reply(sock,jid,m,'📝 رسالة الترحيب الحالية:\n'+(group.welcomeMessage||'لا توجد رسالة مخصصة. ستظهر رسالة SON BOT الافتراضية.')+'\n\nلتغييرها: .رسالة المجموعة النص الجديد\nالمتغيرات: {name} و{nickname} و{group}');return true;}
    group.welcomeMessage=value.slice(0,700);saveDB(db);
    await reply(sock,jid,m,'✅ تم حفظ رسالة الترحيب المخصصة لهذه المجموعة.');
    return true;
  }
  if(command==='.إعدادات المجموعة'){
    await reply(sock,jid,m,'⚙️ 『 إعدادات المجموعة 』\nالاسم: '+String((await sock.groupMetadata(jid).catch(()=>({subject:jid}))).subject||jid)+
      '\nالترحيب: '+(group.welcomeEnabled===false?'متوقف':'مفعل')+
      '\nرسالة مخصصة: '+(group.welcomeMessage?'نعم':'لا')+
      '\nلقب خاص بك: '+(group.nicknames?.[sender]||'غير محدد')+
      '\nقفل الأوامر: '+(group.commandsLocked?'مفعل':'متوقف')+
      '\nحماية الروابط: '+(group.linkProtectionEnabled===false?'متوقفة':'مفعلة'));
    return true;
  }
  if(command==='.وداع تشغيل'||command==='.وداع إيقاف'){
    group.leaveEnabled=command==='.وداع تشغيل';saveDB(db);
    await reply(sock,jid,m,group.leaveEnabled?'👋 تم تفعيل رسالة الوداع عند مغادرة الأعضاء.':'🔕 تم إيقاف رسالة الوداع.');
    return true;
  }
  if(command==='.قفل المجموعة'||command==='.فتح المجموعة'){
    try{
      await sock.groupSettingUpdate(jid,command==='.قفل المجموعة'?'announcement':'not_announcement');
      await reply(sock,jid,m,command==='.قفل المجموعة'?'🔒 تم قفل إرسال الرسائل للأعضاء، وأصبح الإرسال للمشرفين فقط.':'🔓 تم فتح إرسال الرسائل لجميع الأعضاء.');
    }catch(error){await reply(sock,jid,m,'❌ تعذر تغيير وضع المجموعة. تأكد أن البوت مشرف وأن واتساب يسمح بالتغيير.');}
    return true;
  }
  if(command==='.وضع المجموعة'){
    try{
      const metadata=await sock.groupMetadata(jid);
      await reply(sock,jid,m,'⚙️ وضع المجموعة الحالي: '+(metadata.announce?'المشرفون فقط':'جميع الأعضاء')+
        '\\nرسالة الوداع: '+(group.leaveEnabled?'مفعّلة':'متوقفة'));
    }catch{await reply(sock,jid,m,'❌ تعذر قراءة إعدادات المجموعة.');}
    return true;
  }
  if(command==='.تثبيت رسالة'||command==='.إلغاء تثبيت رسالة'){
    const context=m.message?.extendedTextMessage?.contextInfo||m.message?.imageMessage?.contextInfo||m.message?.videoMessage?.contextInfo||{};
    if(!context.stanzaId){await reply(sock,jid,m,'📌 رد على الرسالة التي تريد تثبيتها أو إلغاء تثبيتها.');return true;}
    const key={remoteJid:context.remoteJid||jid,id:context.stanzaId,participant:context.participant,fromMe:Boolean(context.fromMe)};
    try{
      await sock.sendMessage(jid,{pin:{type:command==='.تثبيت رسالة'?1:0,time:86400,key}});
      await reply(sock,jid,m,command==='.تثبيت رسالة'?'📌 تم إرسال طلب تثبيت الرسالة.':'📍 تم إرسال طلب إلغاء تثبيت الرسالة.');
    }catch{await reply(sock,jid,m,'❌ تعذر تثبيت الرسالة أو إلغاء تثبيتها. تأكد من صلاحيات البوت.');}
    return true;
  }
  if(command==='.تعيين صورة المجموعة'||command==='.تغيير صورة المجموعة'){
    const context=m.message?.extendedTextMessage?.contextInfo||{};
    const quotedMessage=context.quotedMessage;
    const imageSource=quotedMessage?.imageMessage
      ? {key:{remoteJid:jid,id:context.stanzaId,participant:context.participant,fromMe:Boolean(context.fromMe)},message:quotedMessage}
      : m;
    const hasImage=Boolean(quotedMessage?.imageMessage||m.message?.imageMessage);
    if(!hasImage){await reply(sock,jid,m,'🖼️ أرسل صورة أو رد على صورة ثم استخدم '+command+'.');return true;}
    try{
      const {downloadMediaMessage}=await import('baileys');
      const buffer=await downloadMediaMessage(imageSource,'buffer',{}, {logger:console,reuploadRequest:sock.updateMediaMessage});
      await sock.updateProfilePicture(jid,buffer);
      await reply(sock,jid,m,'✅ تم تحديث صورة المجموعة.');
    }catch{await reply(sock,jid,m,'❌ تعذر تحديث صورة المجموعة. تأكد من صلاحيات البوت وأن الصورة صالحة.');}
    return true;
  }
  if(command==='.لعبي'){
    const user=getUser(sender),stats=user.gameStats||{played:0,wins:0,losses:0,points:0};
    await reply(sock,jid,m,'🎮 『 ملفك في الألعاب 』\nالمباريات: '+Number(stats.played||0)+
      '\nالفوز: '+Number(stats.wins||0)+'\nالخسارة: '+Number(stats.losses||0)+
      '\nنقاط الألعاب: '+Number(stats.points||0)+'\nالمستوى: '+(Number(user.xp||0)>=0?Math.floor(Number(user.xp||0)/100)+1:1));
    return true;
  }
  return false;
}
