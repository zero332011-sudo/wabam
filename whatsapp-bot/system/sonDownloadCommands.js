import { getDB, saveDB } from '../database/db.js';
import { aiCommand } from './ai.js';
import { mediaSearchCommand, cancelMediaSearch } from './mediaSearch.js';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isSafePublicAddress } from './mediaSearch.js';

export const SON_AUDIO_PRESETS = {
 '.صوت انمي':'anime sound effect',
 '.صوت دراغون بول':'Dragon Ball anime sound effect',
 '.صوت ألعاب':'video game sound effect',
 '.صوت كرتون':'cartoon sound effect',
 '.صوت مضحك':'funny sound effect',
 '.صوت رعب':'spooky ambience sound effect',
 '.صوت طبيعة':'nature ambience sound',
 '.صوت مطر':'rain ambience sound',
 '.صوت بحر':'ocean waves ambience',
 '.صوت ريح':'wind ambience sound',
 '.صوت حيوانات':'animal sound effect',
 '.صوت تنبيه':'notification chime sound effect'
};
const COMMANDS=[
 '.تحميل','.يوتيوب','.فيديو','.صوت','.بحث يوتيوب','.بحث فيديو','.بحث صوت',\n ...Object.keys(SON_AUDIO_PRESETS),
 '.تيك توك','.انستجرام','.فيسبوك','.تويتر','.اكس','.ساوند كلاود','.سبوتيفاي',
 '.صورة','.بحث صور','.ملف','.معلومات الرابط','.فحص الرابط','.جودة',
 '.جودة تلقائية','.حجم الملف','.إلغاء التحميل','.سجل التحميلات','.مصادر التحميل'
];
const match=text=>COMMANDS.slice().sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
function attachmentNode(m){
 const body=m.message||{};
 for(const key of ['documentMessage','imageMessage','videoMessage','audioMessage','stickerMessage'])if(body[key])return body[key];
 const context=body.extendedTextMessage?.contextInfo;
 const quoted=context?.quotedMessage||{};
 for(const key of ['documentMessage','imageMessage','videoMessage','audioMessage','stickerMessage'])if(quoted[key])return quoted[key];
 return null;
}
function urlDetails(value){
 const url=new URL(value);
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw new Error('invalid');
 return url;
}
async function inspectUrl(value){
 const url=urlDetails(value);
 if(url.protocol!=='https:')return {url,secure:false,public:false};
 if(isIP(url.hostname))return {url,secure:true,public:isSafePublicAddress(url.hostname)};
 const records=await lookup(url.hostname,{all:true,verbatim:true});
 return {url,secure:true,public:records.length>0&&records.every(item=>isSafePublicAddress(item.address))};
}
const reply=(sock,jid,m,text)=>sock.sendMessage(jid,{text},{quoted:m});
function remember(db,sender,command,query){
 db.users[sender]||={jid:sender,nickname:'عضو جديد'};
 db.users[sender].downloadHistory||=[];
 db.users[sender].downloadHistory.push({command,query:String(query||'').slice(0,140),at:Date.now()});
 if(db.users[sender].downloadHistory.length>30)db.users[sender].downloadHistory=db.users[sender].downloadHistory.slice(-30);
 saveDB(db);
}
export async function sonDownloadCommand(sock,m,rawText){
 const jid=m.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const command=match(text);
 if(!command)return false;
 const args=text.slice(command.length).trim(),db=getDB(),replyText=body=>reply(sock,jid,m,body);
 if(command==='.تحميل'){
  await replyText('📥 تحميل وبحث الوسائط في SON BOT\n• فيديو وصوت وصور مرخّصة: .فيديو أو .صوت أو .صورة مع وصف البحث.\n• بحث المنصات: .يوتيوب، .تيك توك، .انستجرام، .ساوند كلاود، .سبوتيفاي.\n• فحص الروابط والملفات: .معلومات الرابط، .فحص الرابط، .ملف، .حجم الملف.\nتُرسل ملفات الفيديو والصوت والصور من مكتبات الوسائط المرخّصة المتاحة.');
  return true;
 }
 if(command==='.مصادر التحميل'){
  await replyText('🌐 مصادر SON BOT الحالية\n• Wikimedia Commons — صور وصوت وفيديو بترخيص معلن.\n• Openverse — صور وصوت بترخيص مفتوح.\n• Internet Archive — فيديوهات عامة أو مرخّصة.\n• بحث الويب — معلومات وروابط عامة لمنصات YouTube وTikTok وInstagram وFacebook وX وSoundCloud وSpotify.\nلا يتم تجاوز قيود المنصات أو حقوق الوصول.');
  return true;
 }
 if(command==='.جودة تلقائية'){
  db.users[sender]||={jid:sender,nickname:'عضو جديد'};
  db.users[sender].downloadQuality='auto';saveDB(db);
  await replyText('✅ تم ضبط جودة الوسائط على تلقائي؛ يختار المصدر ملفًا مناسبًا للحجم المتاح.');
  return true;
 }
 if(command==='.جودة'){
  if(args){
   const value=args.toLowerCase();
   if(!['منخفضة','متوسطة','عالية','تلقائي','low','medium','high','auto'].includes(value)){
    await replyText('⚙️ الجودة المتاحة: منخفضة أو متوسطة أو عالية أو تلقائي.');return true;
   }
   const normalized=({منخفضة:'low',متوسطة:'medium',عالية:'high',تلقائي:'auto'})[value]||value;
   db.users[sender]||={jid:sender,nickname:'عضو جديد'};db.users[sender].downloadQuality=normalized;saveDB(db);
  }
  await replyText('⚙️ جودة التحميل الحالية: '+(db.users?.[sender]?.downloadQuality||'auto')+'\nاستخدم .جودة منخفضة أو متوسطة أو عالية، أو .جودة تلقائية.');
  return true;
 }
 if(command==='.إلغاء التحميل'){
  if(cancelMediaSearch(jid))await replyText('⏹️ تم إرسال طلب إلغاء البحث/التحميل الجاري. سيتوقف قبل إرسال الملف التالي.');
  else await replyText('ℹ️ لا توجد عملية بحث وسائط نشطة في هذه المحادثة.');
  return true;
 }
 if(command==='.سجل التحميلات'){
  const history=db.users?.[sender]?.downloadHistory||[];
  await replyText('📚 سجل عمليات البحث والتحميل\n'+(history.length?history.slice(-15).reverse().map((row,i)=>(i+1)+'. '+row.command+' — '+row.query+' — '+new Date(row.at).toLocaleString('ar-EG')).join('\n'):'لا يوجد سجل بعد.'));
  return true;
 }
 if(command==='.ملف'||command==='.حجم الملف'){
  const node=attachmentNode(m);
  if(!node){await replyText('📎 أرسل ملفًا أو صورة أو فيديو أو صوتًا، أو رد على رسالة مرفق بها ملف.');return true;}
  const bytes=Number(node.fileLength||node.fileSize||0);
  const name=node.fileName||node.title||'ملف مرفق';
  const size=bytes?((bytes/1024/1024).toFixed(2)+' MB'):'الحجم غير متاح من بيانات واتساب';
  await replyText((command==='.ملف'?'📄 معلومات الملف':'📦 حجم الملف')+'\nالاسم: '+name+'\nالنوع: '+(node.mimetype||'غير محدد')+'\nالحجم: '+size);
  return true;
 }
 if(command==='.معلومات الرابط'||command==='.فحص الرابط'){
  if(!args){await replyText('🔗 الاستخدام: '+command+' https://example.com');return true;}
  try{
   const result=await inspectUrl(args);
   const body='🔗 '+(command==='.فحص الرابط'?'نتيجة فحص الرابط':'معلومات الرابط')+'\nالنطاق: '+result.url.hostname+'\nالبروتوكول: '+result.url.protocol+'\nالمسار: '+result.url.pathname+'\nاتصال HTTPS: '+(result.secure?'نعم':'لا')+'\nعنوان عام: '+(result.public?'نعم':'غير مؤكد أو خاص')+'\nملاحظة: الفحص تقني أولي ولا يضمن خلو الموقع من التصيد أو الملفات الضارة.';
   await replyText(body);
  }catch{await replyText('❌ الرابط غير صالح. أرسل رابط HTTP أو HTTPS كاملًا دون بيانات دخول.');}
  return true;
 }
 const platform={
  '.يوتيوب':'YouTube','.بحث يوتيوب':'YouTube','.تيك توك':'TikTok',
  '.انستجرام':'Instagram','.فيسبوك':'Facebook','.تويتر':'X','.اكس':'X',
  '.ساوند كلاود':'SoundCloud','.سبوتيفاي':'Spotify'
 };
 if(platform[command]){
  if(!args){await replyText('🔎 اكتب اسم المقطع أو رابطًا بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return aiCommand(sock,m,'.بحث ويب ابحث عن '+platform[command]+' '+args+' وقدّم معلومات موجزة ومصادر عامة متاحة دون ادعاء تنزيل ملف غير متاح.');
 }
 if(command==='.صورة'||command==='.بحث صور'){
  if(!args){await replyText('🖼️ اكتب وصف الصورة بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.وسائط صورة '+args);
 }
 if(command==='.فيديو'||command==='.بحث فيديو'){
  if(!args){await replyText('🎞️ اكتب وصف الفيديو بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.فيديو '+args);
 }
 if(SON_AUDIO_PRESETS[command]){\n  const query=[SON_AUDIO_PRESETS[command],args].filter(Boolean).join(' ');\n  remember(db,sender,command,query);\n  return mediaSearchCommand(sock,m,'.صوت '+query);\n }\n if(command==='.صوت'||command==='.بحث صوت'){
  if(!args){await replyText('🎵 اكتب وصف الصوت بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.صوت '+args);
 }
 return false;
}
