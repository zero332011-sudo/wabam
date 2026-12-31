import { getDB, saveDB } from '../../database/db.js';
import fs from 'node:fs/promises';
import { config } from '../../config/settings.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';
import { SON_COMMAND_COUNT, SON_COMMAND_CATALOG } from '../main/commandCatalog.js';
import { SON_IMPLEMENTED_COMMANDS } from '../main/general.js';

const COMMANDS=['.لوحة المطور','.إحصائيات المطور','.إعدادات البوت','.حالة الاستضافة','.فحص البوت','.فحص الأوامر','.قائمة المطورين','.إضافة مطور','.اضافه مطور','.حذف مطور','.مطور','.تست','.بنج','.ram'];
const commandOf=text=>COMMANDS.slice().sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
const mention=id=>'@'+String(id||'').split('@')[0].split(':')[0];
const formatUptime=seconds=>{const s=Math.floor(seconds||0);return Math.floor(s/86400)+' يوم، '+Math.floor(s%86400/3600)+' ساعة، '+Math.floor(s%3600/60)+' دقيقة';};
const reply=(sock,jid,m,text,extra={})=>sock.sendMessage(jid,{text,...extra},{quoted:m});

export async function sonDeveloperCommand(sock,m,rawText){
 const jid=m.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const command=commandOf(text);
 if(!command)return false;
 if(!isDeveloper(sender)){
  await reply(sock,jid,m,'> _⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_\n\n⛔ هذا الأمر للمطور فقط.');
  return true;
 }
 const db=getDB();
 if(command==='.حالة الاستضافة'||command==='.تست'){
  const started=process.hrtime.bigint();
  const memory=process.memoryUsage();
  const storage='غير متاح (حصة الاستضافة غير مقاسة)';
  const ping=(Number(process.hrtime.bigint()-started)/1e6).toFixed(2);
  await reply(sock,jid,m,'🖥️ فحص SON BOT\nمدة التشغيل: '+formatUptime(process.uptime())+
   '\nالبنج: '+ping+' ms\nRAM: '+(memory.rss/1024/1024).toFixed(1)+' MB مستخدم\nHeap: '+(memory.heapUsed/1024/1024).toFixed(1)+' / '+(memory.heapTotal/1024/1024).toFixed(1)+' MB'+
   '\nالمساحة: '+storage+'\nإصدار Node.js: '+process.version+'\nالمنصة: '+process.platform+'\nالحالة: تعمل.');
  return true;
 }
 if(command==='.بنج'){
  const started=process.hrtime.bigint();
  await new Promise(resolve=>setImmediate(resolve));
  await reply(sock,jid,m,'🏓 بنج SON BOT: '+(Number(process.hrtime.bigint()-started)/1e6).toFixed(2)+' ms');
  return true;
 }
 if(command==='.ram'){
  const memory=process.memoryUsage();
  await reply(sock,jid,m,'🧠 استهلاك RAM\nRSS: '+(memory.rss/1024/1024).toFixed(1)+' MB\nHeap مستخدم: '+(memory.heapUsed/1024/1024).toFixed(1)+' MB\nHeap إجمالي: '+(memory.heapTotal/1024/1024).toFixed(1)+' MB\nExternal: '+(memory.external/1024/1024).toFixed(1)+' MB');
  return true;
 }
 if(command==='.إعدادات البوت'){
  await reply(sock,jid,m,'⚙️ إعدادات SON BOT العامة\nالاسم: SON BOT\nالمنطقة الزمنية: '+(config.timezone||'غير محددة')+
   '\nالبلد الافتراضي للصلاة: '+(config.prayerCountry||'غير محدد')+
   '\nمدينة الصلاة الافتراضية: '+(config.prayerCity||'غير محددة')+
   '\nالذكاء الاصطناعي: '+(process.env.GEMINI_API_KEY?'مهيأ':'يحتاج مفتاح خدمة')+
   '\nملاحظة: لا يتم عرض مفاتيح API أو أسرار التشغيل.');
  return true;
 }
 if(command==='.إحصائيات المطور'||command==='.لوحة المطور'||command==='.فحص البوت'){
  const users=Object.keys(db.users||{}).length,groups=Object.keys(db.groups||{}).length;
  const linked=Array.isArray(db.linkedNumbers)?db.linkedNumbers.length:Array.isArray(db.accounts)?db.accounts.length:0;
  const requests=Array.isArray(db.animeRequests)?db.animeRequests.filter(x=>x.status==='pending').length:0;
  const warnings=Object.values(db.groups||{}).reduce((sum,g)=>sum+Object.keys(g.warningCounts||{}).length,0);
  const memory=process.memoryUsage();
  await reply(sock,jid,m,'👑 『 '+(command==='.فحص البوت'?'فحص SON BOT':command.slice(1))+' 』\n👤 الحسابات: '+users+
   '\n👥 المجموعات: '+groups+'\n📱 الأرقام المرتبطة المسجلة: '+linked+
   '\n📩 طلبات الأنمي المعلقة: '+requests+'\n⚠️ سجلات إنذارات نشطة: '+warnings+
   '\n⏱️ التشغيل: '+formatUptime(process.uptime())+
   '\n🧠 الذاكرة: '+(memory.rss/1024/1024).toFixed(1)+' MB');
  return true;
 }
 if(command==='.فحص الأوامر'){
  const catalogCommands=[...new Set(SON_COMMAND_CATALOG.flatMap(section=>section.commands||[]))];
  const implemented=catalogCommands.filter(name=>SON_IMPLEMENTED_COMMANDS.has(name));
  const missing=catalogCommands.filter(name=>!SON_IMPLEMENTED_COMMANDS.has(name));
  const sectionStatus=SON_COMMAND_CATALOG.map(section=>{
   const total=(section.commands||[]).length;
   const done=(section.commands||[]).filter(name=>SON_IMPLEMENTED_COMMANDS.has(name)).length;
   return {section,total,done};
  });
  const completeSections=sectionStatus.filter(item=>item.total>0&&item.done===item.total);
  const partialSections=sectionStatus.filter(item=>item.done>0&&item.done<item.total);
  const emptySections=sectionStatus.filter(item=>item.done===0);
  await reply(sock,jid,m,'🔎 فحص كتالوج SON BOT\nالأوامر المحددة: '+SON_COMMAND_COUNT+
   '\nالأوامر الموصولة داخل الكتالوج: '+implemented.length+
   '\nالمتبقي غير الموصّل: '+missing.length+
   '\nالأقسام المكتملة: '+completeSections.length+
   '\nالأقسام المنفذة جزئيًا: '+partialSections.length+
   '\nالأقسام غير المفعلة: '+emptySections.length+
   (partialSections.length?'\nالأقسام المنفذة جزئيًا:\n'+partialSections.map(item=>'• '+item.section.title+' ('+item.done+'/'+item.total+')').join('\n'):'')+
   (emptySections.length?'\nالأقسام غير المفعلة:\n'+emptySections.map(item=>'• '+item.section.title+' (0/'+item.total+')').join('\n'):'')+
   '\nتنبيه: هذا فحص ربط بالكود، وليس اختبارًا حيًا لكل أمر على واتساب.');
  return true;
 }
 if(command==='.مطور'){
  const profile=db.developerProfile||{};
  await reply(sock,jid,m,'👑 معلومات مطور SON BOT\nالاسم: '+(profile.name||'غير محدد')+
   '\nالصفة: مطور معتمد'+(profile.age?'\nالعمر المسجل: '+profile.age:'')+
   '\nعدد المطورين المحليين: '+(db.developers||[]).length);
  return true;
 }
 if(command==='.قائمة المطورين'){
  const values=[...new Set([...(db.developers||[]),...(db.developerJids||[])])];
  const owners=[...(db.ownerJids||[])];
  await reply(sock,jid,m,'👑 قائمة مطوري SON BOT\nالمالك الأصلي: '+(owners.length?owners.map(mention).join('، '):'معرّف المالك مضبوط من الإعدادات')+
   '\nالمطورون الإضافيون:\n'+(values.length?values.map((id,i)=>(i+1)+'. '+mention(id)).join('\n'):'لا يوجد مطورون إضافيون مسجلون.'),{mentions:[...owners,...values]});
  return true;
 }
 if(command==='.إضافة مطور'||command==='.اضافه مطور'||command==='.حذف مطور'){
  if(!isOwner(sender)){await reply(sock,jid,m,'⛔ إضافة أو حذف المطورين من صلاحية المالك الأصلي فقط.');return true;}
  const target=getTargetJid(m);
  if(!target){await reply(sock,jid,m,'👤 اعمل منشن للمطور أو رد على رسالته.');return true;}
  if(isOwner(target)){await reply(sock,jid,m,'⛔ لا يمكن تعديل صلاحيات المالك الأصلي.');return true;}
  db.developers=Array.isArray(db.developers)?db.developers:[];
  if(command==='.إضافة مطور'||command==='.اضافه مطور'){
   if(!db.developers.some(id=>id===target||jidNumber(id)&&jidNumber(id)===jidNumber(target)))db.developers.push(target);
   db.developerJids=Array.isArray(db.developerJids)?db.developerJids:[];
   if(!db.developerJids.includes(target))db.developerJids.push(target);
   saveDB(db);await reply(sock,jid,m,'✅ تم إضافة '+mention(target)+' كمطور فرعي. لا يحصل على صلاحيات المالك الأصلي.',{mentions:[target]});
  }else{
   db.developers=db.developers.filter(id=>id!==target&&!(jidNumber(id)&&jidNumber(id)===jidNumber(target)));
   db.developerJids=(db.developerJids||[]).filter(id=>id!==target);
   saveDB(db);await reply(sock,jid,m,'✅ تم حذف صلاحية المطور الفرعي عن '+mention(target)+'.',{mentions:[target]});
  }
  return true;
 }
 return false;
}
