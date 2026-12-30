import { generateWAMessageFromContent, proto } from 'baileys';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';
import { SON_COMMANDS } from '../main/commandCatalog.js';

const COMMANDS = [
  '.تحديث البوت','.إعادة تشغيل','.سجل الأخطاء','.أخطاء','.تغير الصلاحيات','.تنظيف ملفات مؤقتة',
  '.صوره رساله','.سوره رساله','.اضافه روابط','.امر','.رابط رساله',
  '.ارقام البوت','.تفاصيل رقم','.تحديد الرقم الأساسي','.تحديد لقب الرقم','.حالة الرقم',
  '.مجموعات الرقم','.صلاحيات الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم',
  '.فصل الرقم','.إعادة ربط الرقم','.سجل التنصيب','.معلومات التنصيب','.إلغاء التنصيب',
  '.تأكيد التنصيب','.اختبار الرقم','.تحديث بيانات الرقم','.تعيين مجموعة الرقم',
  '.تعيين استقبال الرقم','.مزامنة الأرقام','.تقرير الأرقام','.مساعدة التنصيب'
];
const IMAGE_TYPES = {
  welcome: 'الترحيب', menu: 'قائمة الأوامر', install: 'التنصيب',
  install_success: 'نجاح التنصيب', warning: 'الإنذارات', kick: 'الطرد',
  member_info: 'معلومات العضو', game: 'الألعاب', store: 'المتجر',
  jobs: 'الوظائف', download: 'التحميلات', anime: 'الأنمي', commands: 'ردود الأوامر'
};
const pendingRequests = new Map();
const senderOf = m => {
  const jid = m.key.remoteJid;
  return jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
};
const digits = value => String(value || '').replace(/\D/g, '');
const reply = (sock,jid,m,text,extra={}) => sock.sendMessage(jid,{text,...extra},{quoted:m});
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const commandOf = text => COMMANDS.slice().sort((a,b)=>b.length-a.length).find(command => text === command || text.startsWith(command + ' '));
const normalizeNumber = value => {
  const number = digits(value);
  if (!/^\d{7,15}$/.test(number)) throw new Error('أرسل رقمًا دوليًا من 7 إلى 15 رقمًا مع مفتاح الدولة.');
  return number;
};

if (typeof process.on === 'function' && !process.__sonAdminListener) {
  process.__sonAdminListener = true;
  process.on('message', message => {
    if (message?.type !== 'son-admin-result' || !message.requestId) return;
    const waiter = pendingRequests.get(message.requestId);
    if (!waiter) return;
    pendingRequests.delete(message.requestId);
    clearTimeout(waiter.timer);
    message.ok ? waiter.resolve(message.result) : waiter.reject(new Error(message.error || 'تعذر تنفيذ العملية في مدير الأرقام.'));
  });
}
async function adminRequest(action,args={}) {
  if (typeof process.send !== 'function') throw new Error('إدارة الأرقام غير متاحة في وضع التشغيل الحالي.');
  const requestId = 'son-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex');
  return new Promise((resolve,reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error('انتهت مهلة انتظار مدير أرقام واتساب. حاول مرة أخرى.'));
    }, 300000);
    timer.unref?.();
    pendingRequests.set(requestId,{resolve,reject,timer});
    try {
      process.send({type:'son-admin-request',requestId,action,args,target:process.env.INSTANCE_NUMBER||''});
    } catch (error) {
      clearTimeout(timer);
      pendingRequests.delete(requestId);
      reject(error);
    }
  });
}
function formatInstance(item) {
  return (item.primary?'⭐ أساسي':'📱 إضافي')+' — +'+item.number+
    ' — '+(item.enabled===false?'⛔ معطل':item.running?'🟢 يعمل':'⚪ متوقف')+
    (item.label?' — '+item.label:'');
}
function requireDeveloper(sender) { return isDeveloper(sender); }
function requireOwner(sender) { return isOwner(sender); }
function parseParts(value) { return String(value||'').split('|').map(part=>part.trim()); }
function validHttps(value) {
  const url = new URL(String(value||''));
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('الرابط يجب أن يبدأ بـ https:// ولا يحتوي على بيانات دخول.');
  return url.toString();
}
function safeImageType(value) {
  const key=String(value||'').trim().toLowerCase().replace(/\s+/g,'_');
  const aliases={ترحيب:'welcome',الترحيب:'welcome','قائمة الأوامر':'menu','قائمة_الأوامر':'menu',القائمة:'menu',تنصيب:'install','نجاح التنصيب':'install_success',إنذار:'warning',الإنذارات:'warning',طرد:'kick','معلومات العضو':'member_info',ألعاب:'game',الألعاب:'game',المتجر:'store',الوظائف:'jobs',التحميلات:'download',الأنمي:'anime',الأوامر:'commands'};
  return aliases[key] || key;
}

async function sendLinkButtons(sock,jid,quoted,body,buttons) {
  const message=generateWAMessageFromContent(jid,{viewOnceMessage:{message:{interactiveMessage:proto.Message.InteractiveMessage.create({
    body:{text:body},nativeFlowMessage:{buttons}
  })}}},{userJid:sock.user?.id,quoted});
  await sock.relayMessage(jid,message.message,{messageId:message.key.id});
}
const quick=(label,id)=>({name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:label,id})});
const linkKinds={website:'🌐 موقع',youtube:'▶️ يوتيوب',whatsapp:'💬 واتساب',telegram:'✈️ تلجرام',other:'🔗 رابط آخر'};
export const sonUrlButton=(label,url)=>({name:'cta_url',buttonParamsJson:JSON.stringify({display_text:label,url,merchant_url:url})});
const typeEntries=()=>Object.entries(IMAGE_TYPES);
function typeFrom(value) {
  const n=Number(value);
  return /^\d+$/.test(value) ? typeEntries()[n-1]?.[0] : safeImageType(value);
}
async function chooseType(sock,jid,m,command) {
  const entries=typeEntries();
  await sendLinkButtons(sock,jid,m,'اختر نوع الرسالة من القائمة:',[{
    name:'single_select',buttonParamsJson:JSON.stringify({title:'اختيار الرسالة',sections:[{title:'الرسائل',rows:entries.map(([key,label],i)=>({id:command+' '+key,title:(i+1)+'. '+label}))}]})
  }]);
}

export async function captureSonDeveloperMedia(sock,m) {
  const jid=m?.key?.remoteJid;
  const sender=senderOf(m);
  if (!jid || !sender) return false;
  const db=getDB();
  const pending=db.pendingMessageImageSetup?.[sender];
  if (!pending) return false;
  const body=m.message||{};
  const hasImage=Boolean(body.imageMessage || body.documentMessage?.mimetype?.startsWith('image/'));
  if (!hasImage) return false;
  try {
    const buffer=await downloadMediaMessage(m,'buffer',{}, {logger:console,reuploadRequest:sock.updateMediaMessage});
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length>8*1024*1024) throw new Error('الصورة فارغة أو أكبر من 8 MB.');
    const root=path.resolve(process.env.DATA_DIR||process.env.RAILWAY_VOLUME_MOUNT_PATH||'.','message-images');
    await fs.mkdir(root,{recursive:true});
    const file=path.join(root,pending.type+'-'+crypto.createHash('sha256').update(sender).digest('hex').slice(0,16)+'.jpg');
    const temp=file+'.tmp';
    await fs.writeFile(temp,buffer,{mode:0o600});
    await fs.rename(temp,file);
    db.messageImages ||= {};
    db.messageImages[pending.type]={path:file,by:sender,updatedAt:Date.now(),size:buffer.length};
    delete db.pendingMessageImageSetup[sender];
    saveDB(db);
    await reply(sock,jid,m,'✅ تم حفظ صورة رسالة «'+(IMAGE_TYPES[pending.type]||pending.type)+'» بنجاح. ستُستخدم في مواضع SON BOT التي تدعم هذا النوع.');
  } catch(error) {
    await reply(sock,jid,m,'❌ لم أتمكن من حفظ الصورة: '+String(error?.message||error).slice(0,180));
  }
  return true;
}


export function getSonMessageLinks(type) {
  const db=getDB();
  return (Array.isArray(db.messageLinks)?db.messageLinks:[]).filter(item=>item?.type===type).slice(0,5);
}
export async function sendSonConfiguredImage(sock,jid,quoted,type,caption) {
  const record=getDB().messageImages?.[type];
  if(!record?.path)return false;
  try {
    const root=path.resolve(process.env.DATA_DIR||process.env.RAILWAY_VOLUME_MOUNT_PATH||'.','message-images');
    const file=path.resolve(record.path);
    if(!file.startsWith(root+path.sep))return false;
    const stat=await fs.stat(file);
    if(!stat.isFile()||stat.size<=0||stat.size>8*1024*1024)return false;
    const image=await fs.readFile(file);
    await sock.sendMessage(jid,{image,caption},{quoted});
    return true;
  } catch { return false; }
}
export function sonMessageLinkButtons(type) { return getSonMessageLinks(type).filter(x=>{try { validHttps(x.url);return true; } catch {return false;} }).map(x=>sonUrlButton(x.label,x.url)); }
export function withSonMessageLinks(text,type) {
  const links=getSonMessageLinks(type);
  if(!links.length)return text;
  return String(text)+'\n\n🔗 روابط SON\n'+links.map(item=>'• '+item.label+': '+item.url).join('\n');
}
async function cleanOldSonTempFiles() {
  const directory=os.tmpdir();
  const entries=await fs.readdir(directory,{withFileTypes:true});
  const cutoff=Date.now()-24*60*60*1000;
  let removed=0,bytes=0;
  for(const entry of entries) {
    if(!entry.isDirectory() || !/^son-(audio|media)-/.test(entry.name)) continue;
    const file=path.join(directory,entry.name);
    try {
      const stat=await fs.stat(file);
      if(stat.mtimeMs>=cutoff) continue;
      const walk=async target=>{
        const items=await fs.readdir(target,{withFileTypes:true});
        for(const item of items) {
          const child=path.join(target,item.name);
          if(item.isDirectory()) await walk(child);
          else { try { bytes+=(await fs.stat(child)).size; } catch {} }
        }
      };
      await walk(file);
      await fs.rm(file,{recursive:true,force:true});
      removed++;
    } catch {}
  }
  return {removed,bytes};
}

async function handleCustomLink(sock,m,text,sender) {
  const db=getDB();
  const links=Array.isArray(db.customCommandLinks)?db.customCommandLinks:[];
  const found=links.filter(item=>item?.command && (text===item.command || text.startsWith(item.command+' ')))
    .sort((a,b)=>b.command.length-a.command.length)[0];
  if(!found)return false;
  await sendLinkButtons(sock,m.key.remoteJid,m,'🔗 '+(found.label||'الرابط المطلوب'),[sonUrlButton(found.label||'فتح الرابط',found.url)]);
  return true;
}

export async function sonMissingCommand(sock,m,rawText) {
  const jid=m.key.remoteJid, sender=senderOf(m);
  const text=String(rawText||'').trim().replace(/\s+/g,' ');
  const command=commandOf(text);
  if(!command) return handleCustomLink(sock,m,text,sender);
  // Numeric rank-threshold changes belong to generalCommand; do not consume them as developer add/remove.
  if(command==='.تغير الصلاحيات' && /^\d+$/.test(text.slice(command.length).trim())) return false;
  const args=text.slice(command.length).trim();
  if(command==='.مساعدة التنصيب') {
    await reply(sock,jid,m,'📱 『 مساعدة تنصيب أرقام SON BOT 』\n1. اكتب .تنصيب في الخاص أو من مجموعة وسيحوّلك البوت للخاص.\n2. أرسل الرقم الدولي مع مفتاح الدولة.\n3. أكمل تأكيد ملكية الرقم الأساسي.\n4. رمز الربط يُرسل في الخاص فقط ولا تشاركه مع أحد.\n5. إدارة الأرقام للمطور المعتمد: .ارقام البوت ثم استخدم أوامر قسم تنصيب الأرقام.\nمهم: لا ترسل رمز الربط أو كلمة مرورك لأي شخص.');
    return true;
  }
  if(!requireDeveloper(sender)) {
    await reply(sock,jid,m,'⛔ هذا الأمر متاح للمطورين المعتمدين فقط.');
    return true;
  }
  const currentNumber=digits(process.env.INSTANCE_NUMBER||sock.user?.id);
  try {
    if(command==='.تحديث البوت') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ نشر تحديث الاستضافة من صلاحية المالك الأصلي فقط.');return true;}
      await adminRequest('host.deploy');
      await reply(sock,jid,m,'🚀 تم قبول طلب تحديث SON BOT من FadeHost.\nسيتم سحب النسخة المهيأة للمشروع وإعادة نشرها وفق إعدادات الاستضافة. لا تحذف جلسات واتساب أو بياناتك.\nتابع سجل الاستضافة للتأكد من اكتمال النشر.');
      return true;
    }
    if(command==='.إعادة تشغيل') {
      await reply(sock,jid,m,'⏳ تم إرسال طلب إعادة تشغيل رقم واتساب الحالي. ستعود الخدمة تلقائيًا إذا نجح التشغيل.');
      await adminRequest('instances.restart',{number:currentNumber});
      return true;
    }
    if(command==='.سجل الأخطاء'||command==='.أخطاء') {
      const lines=await adminRequest('instances.logs',{number:args||currentNumber});
      const errors=(Array.isArray(lines)?lines:[]).filter(line=>/error|failed|فشل|تعذر|خطأ|warning|تحذير/i.test(line));
      await reply(sock,jid,m,'📜 『 سجل الأخطاء — SON BOT 』\n'+(errors.length?errors.slice(-20).join('\n'):'لا توجد أخطاء واضحة في آخر السجلات المحفوظة.'));
      return true;
    }
    if(command==='.تنظيف ملفات مؤقتة') {
      const result=await cleanOldSonTempFiles();
      await reply(sock,jid,m,'🧹 اكتمل فحص الملفات المؤقتة الآمنة.\nالمجلدات القديمة المحذوفة: '+result.removed+'\nالمساحة المحررة تقريبًا: '+(result.bytes/1024/1024).toFixed(2)+' MB\nلم يتم لمس قواعد البيانات أو جلسات واتساب أو ملفات الأنمي.');
      return true;
    }
    if(command==='.صوره رساله'||command==='.سوره رساله') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ إعداد صور رسائل البوت للمطور الأصلي فقط.');return true;}
      const type=typeFrom(args);
      if(!args) { await chooseType(sock,jid,m,command); return true; }
      if(!IMAGE_TYPES[type]) { await reply(sock,jid,m,'❌ النوع غير معروف. استخدم .صوره رساله لعرض الأنواع.'); return true; }
      const db=getDB();db.pendingMessageImageSetup||={};db.pendingMessageImageSetup[sender]={type,createdAt:Date.now()};saveDB(db);
      await reply(sock,jid,m,'📷 أرسل الآن صورة «'+IMAGE_TYPES[type]+'» في رسالة منفصلة. الحد الأقصى 8 MB. أرسل .إلغاء التنصيب لإلغاء انتظار الصورة.');
      return true;
    }
    if(command==='.اضافه روابط') {
      const [type,label,rawUrl]=parseParts(args);
      if(!type||!label||!rawUrl) { await reply(sock,jid,m,'🔗 الصيغة: .اضافه روابط النوع | اسم الرابط | https://example.com\nالأنواع: menu أو welcome أو install أو anime أو game أو store أو jobs أو commands.');return true; }
      const url=validHttps(rawUrl);
      const db=getDB();db.messageLinks=Array.isArray(db.messageLinks)?db.messageLinks:[];
      const key=safeImageType(type);
      if(!/^[a-z0-9_-]{2,32}$/i.test(key)) throw new Error('اسم النوع غير صالح.');
      db.messageLinks=db.messageLinks.filter(item=>!(item.type===key&&item.label.toLowerCase()===label.toLowerCase()));
      db.messageLinks.push({type:key,label:label.slice(0,40),url,by:sender,createdAt:Date.now()});
      saveDB(db);
      await reply(sock,jid,m,'✅ تم حفظ الرابط «'+label+'» ضمن رسائل '+key+'.\nالرابط: '+url);
      return true;
    }
    if(command==='.امر') {
      if(!args) {
        const db=getDB(),links=db.customCommandLinks||[];
        await reply(sock,jid,m,'🧩 أوامر الروابط المخصصة:\n'+(links.length?links.map(x=>x.command+' — '+x.label).join('\n'):'لا توجد أوامر مخصصة.')+'\n\nللإضافة: .امر .اسم الأمر | اسم الزر | https://example.com\nللحذف: .امر حذف | .اسم الأمر');
        return true;
      }
      const parts=parseParts(args),db=getDB();db.customCommandLinks=Array.isArray(db.customCommandLinks)?db.customCommandLinks:[];
      if(parts[0]==='حذف') {
        const target=parts[1];
        if(!target) throw new Error('اكتب اسم الأمر المراد حذفه بعد «حذف».');
        const before=db.customCommandLinks.length;db.customCommandLinks=db.customCommandLinks.filter(x=>x.command!==target);
        if(before===db.customCommandLinks.length) throw new Error('الأمر المخصص غير موجود.');
        saveDB(db);await reply(sock,jid,m,'✅ تم حذف ربط الأمر '+target+'.');return true;
      }
      const [rawCommand,label,rawUrl]=parts;
      if(!rawCommand||!label||!rawUrl||!/^\\.[\p{L}\p{N}_-]{2,32}$/u.test(rawCommand)) throw new Error('الصيغة: .امر .اسم الأمر | اسم الرابط | https://example.com');
      const url=validHttps(rawUrl);
      if(COMMANDS.includes(rawCommand)||SON_COMMANDS.includes(rawCommand)||['.ترقيه','.تغير الصلاحيات','.محفظه'].includes(rawCommand)||rawCommand.startsWith('.son')) throw new Error('هذا الاسم محجوز لأمر داخلي.');
      db.customCommandLinks=db.customCommandLinks.filter(x=>x.command!==rawCommand);
      db.customCommandLinks.push({command:rawCommand,label:label.slice(0,40),url,by:sender,createdAt:Date.now()});
      saveDB(db);await reply(sock,jid,m,'✅ تم ربط '+rawCommand+' بالرابط «'+label+'».\nيمكن استخدام الأمر الآن في الخاص أو المجموعة.');return true;
    }
    if(command==='.رابط رساله') {
      const context = m.message?.extendedTextMessage?.contextInfo || m.message?.imageMessage?.contextInfo || m.message?.videoMessage?.contextInfo || {};
      // عند الرد على رسالة، حوّل الرسالة المحددة مباشرةً إلى زر رابط بدل حفظ رابط إعدادات.
      if (context.quotedMessage && context.stanzaId && jid.endsWith('@g.us')) {
        const groupNumber = jid.split('@')[0].replace(/\D/g, '');
        const messageUrl = 'https://wa.me/c/' + groupNumber + '/' + encodeURIComponent(String(context.stanzaId));
        await sendLinkButtons(sock, jid, m, '🔗 رابط الرسالة المحددة', [sonUrlButton('فتح الرسالة', messageUrl)]);
        return true;
      }
      const [rawType,kind,...rest]=args.split(/\s+/);
      if(!rawType) { await chooseType(sock,jid,m,command); return true; }
      const type=typeFrom(rawType);
      if(!IMAGE_TYPES[type]) throw new Error('نوع الرسالة غير معروف.');
      if(!kind) {
        await sendLinkButtons(sock,jid,m,'🔗 اختر نوع الرابط لرسالة '+IMAGE_TYPES[type]+':',
          Object.entries(linkKinds).map(([key,label])=>quick(label,command+' '+type+' '+key)));
        return true;
      }
      if(!linkKinds[kind]) throw new Error('نوع الرابط غير معروف.');
      if(!rest.length) {
        await reply(sock,jid,m,'أرسل الأمر التالي مع الرابط بعده:\n'+command+' '+type+' '+kind+' https://example.com');
        return true;
      }
      const url=validHttps(rest.join(' '));
      if(kind==='youtube' && !['youtube.com','www.youtube.com','m.youtube.com','youtu.be'].includes(new URL(url).hostname)) throw new Error('أرسل رابط يوتيوب صحيحًا.');
      if(kind==='whatsapp' && !['wa.me','api.whatsapp.com','chat.whatsapp.com','www.whatsapp.com','whatsapp.com'].includes(new URL(url).hostname)) throw new Error('أرسل رابط واتساب صحيحًا.');
      const db=getDB(); db.messageLinks=Array.isArray(db.messageLinks)?db.messageLinks:[];
      db.messageLinks=db.messageLinks.filter(x=>!(x.type===type&&x.kind===kind));
      db.messageLinks.push({type,kind,label:linkKinds[kind],url,by:sender,createdAt:Date.now()});saveDB(db);
      await reply(sock,jid,m,'✅ تم حفظ زر '+linkKinds[kind]+' لرسالة '+IMAGE_TYPES[type]+'.');
      return true;
    }
    if(command==='.تغير الصلاحيات') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تغيير صلاحيات المطورين من اختصاص المالك الأصلي فقط.');return true;}
      const target=getTargetJid(m);
      const [action]=parseParts(args);
      if(!target||!['إضافة مطور','حذف مطور','اضافة مطور','حذف'].includes(action||'')){await reply(sock,jid,m,'👤 اعمل منشن أو ردًا على العضو ثم اكتب: .تغير الصلاحيات إضافة مطور أو .تغير الصلاحيات حذف مطور');return true;}
      const db=getDB();db.developers=Array.isArray(db.developers)?db.developers:[];
      const add=action.includes('إضافة')||action.includes('اضافة');
      if(add){if(!db.developers.some(id=>id===target||jidNumber(id)===jidNumber(target)))db.developers.push(target);}
      else db.developers=db.developers.filter(id=>id!==target&&jidNumber(id)!==jidNumber(target));
      saveDB(db);await reply(sock,jid,m,add?'✅ تم منح رتبة مطور فرعي لـ '+mention(target)+'. لا يحصل على صلاحيات المالك الأصلي.':'✅ تم سحب رتبة المطور الفرعي من '+mention(target)+'.',{mentions:[target]});return true;
    }
    const numberArg=()=>normalizeNumber(args.split('|')[0]);
    if(command==='.ارقام البوت'||command==='.تقرير الأرقام'||command==='.مزامنة الأرقام') {
      const syncResult=command==='.مزامنة الأرقام'?await adminRequest('instances.refresh-all'):null;
      const items=await adminRequest('instances.list');
      const lines=items.map(formatInstance);
      const syncNote=syncResult?'\n\nنتيجة مزامنة المجموعات: '+syncResult.filter(x=>x.ok).length+' ناجحة، '+syncResult.filter(x=>!x.ok).length+' لم تكتمل.':'';
      await reply(sock,jid,m,(command==='.ارقام البوت'?'📱 الأرقام المرتبطة بـ SON BOT':command==='.مزامنة الأرقام'?'🔄 نتيجة مزامنة الأرقام':'📊 تقرير أرقام SON BOT')+'\n\n'+(lines.join('\n')||'لا توجد أرقام مرتبطة.')+'\n\nالإجمالي: '+items.length+syncNote);
      return true;
    }
    if(command==='.تفاصيل رقم'||command==='.حالة الرقم'||command==='.مجموعات الرقم'||command==='.صلاحيات الرقم'||command==='.اختبار الرقم'||command==='.تحديث بيانات الرقم') {
      const number=numberArg(),d=await adminRequest('instances.details',{number});
      if(command==='.مجموعات الرقم') {
        await reply(sock,jid,m,'👥 مجموعات الرقم +'+number+'\n'+(d.groups.length?d.groups.map(g=>'• '+g.name+'\n  '+g.id+(g.inviteUrl?'\n  '+g.inviteUrl:'')).join('\n'):'لا توجد مجموعات محفوظة لهذا الرقم بعد.')+'\n\nلتعيين المجموعة استخدم .تعيين مجموعة الرقم +'+number+' | معرف المجموعة');
      } else if(command==='.صلاحيات الرقم') {
        await reply(sock,jid,m,'🔐 صلاحيات الرقم +'+number+'\nصاحب الصلاحيات الأساسي: '+(d.authorityNumber?'+'+d.authorityNumber:'غير محدد')+'\nالمطورون الفرعيون:\n'+(d.developers.length?d.developers.map(mention).join('\n'):'لا يوجد مطورون فرعيون.')+'\n\nتعديل: .تعديل صلاحيات الرقم +'+number+' | @عضو | إضافة أو حذف');
      } else if(command==='.اختبار الرقم') {
        const logs=await adminRequest('instances.logs',{number});
        await reply(sock,jid,m,'🧪 اختبار الرقم +'+number+'\nالعملية: '+(d.running?'تعمل':'متوقفة')+'\nالتفعيل الإداري: '+(d.enabled?'مفعل':'موقوف')+'\nالمجموعات المحفوظة: '+d.groups.length+'\nسجل التشغيل: '+(logs.length?'متاح':'لا توجد أسطر محفوظة')+'\nملاحظة: هذا فحص حالة العملية والبيانات، وليس اختبار إرسال رسالة حي.');
      } else if(command==='.تحديث بيانات الرقم') {
        const refreshed=await adminRequest('instances.refresh',{number});
        await reply(sock,jid,m,'🔄 تمت مزامنة دليل المجموعات للرقم +'+number+'.\nالمجموعات المسجلة الآن: '+refreshed.groups.length+'\nإذا لم تظهر مجموعة، تأكد أن الرقم عضو فيها وأن واتساب متصل.');
      } else {
        await reply(sock,jid,m,'📱 تفاصيل الرقم +'+number+'\nالدور: '+(d.primary?'أساسي':'إضافي')+'\nالحالة: '+(d.running?'🟢 يعمل':'⚪ متوقف')+'\nالتفعيل: '+(d.enabled?'مفعل':'موقوف')+'\nاللقب: '+(d.label||'غير محدد')+'\nالمجموعات: '+d.groups.length+'\nتاريخ الربط: '+(d.addedAt||'غير معروف'));
      }
      return true;
    }
    if(command==='.تحديد الرقم الأساسي') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تغيير الرقم الأساسي من صلاحية المالك الأصلي فقط.');return true;}
      const number=numberArg();await adminRequest('instances.primary',{number});
      await reply(sock,jid,m,'⭐ تم تعيين الرقم +'+number+' أساسيًا. سيُعاد تشغيل الأرقام لتطبيق الأدوار الجديدة.');return true;
    }
    if(command==='.تحديد لقب الرقم') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تغيير لقب رقم البوت من صلاحية المالك الأصلي فقط.');return true;}
      const [rawNumber,label]=parseParts(args);const number=normalizeNumber(rawNumber);
      if(!label) throw new Error('الصيغة: .تحديد لقب الرقم +201xxxxxxxxx | الاسم');
      await adminRequest('instances.label',{number,label});
      await reply(sock,jid,m,'✅ تم حفظ لقب الرقم +'+number+': '+label);return true;
    }
    if(command==='.إيقاف الرقم'||command==='.تشغيل الرقم') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تشغيل وإيقاف أرقام البوت من صلاحية المالك الأصلي فقط.');return true;}
      const number=numberArg();const action=command==='.إيقاف الرقم'?'instances.stop':'instances.start';
      const result=await adminRequest(action,{number});
      await reply(sock,jid,m,(command==='.إيقاف الرقم'?'⏹️ تم إيقاف الرقم ':'▶️ تم تشغيل الرقم ')+'+'+number+'.\nحالة البيانات: '+(result.enabled?'مفعّل':'موقوف'));return true;
    }
    if(command==='.فصل الرقم') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ فصل أرقام البوت من صلاحية المالك الأصلي فقط.');return true;}
      const number=numberArg(),db=getDB();db.pendingDetachNumbers||={};db.pendingDetachNumbers[sender]=number;saveDB(db);
      await reply(sock,jid,m,'⚠️ تأكيد فصل الرقم +'+number+'؟\nلن تُحذف قاعدة بياناته أو ملفات جلسته؛ سيُفصل من قائمة الأرقام النشطة فقط.\nللتأكيد اكتب .تأكيد التنصيب، وللتراجع اكتب .إلغاء التنصيب.');return true;
    }
    if(command==='.تأكيد التنصيب') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تأكيد فصل الرقم من صلاحية المالك الأصلي فقط.');return true;}
      const db=getDB(),number=db.pendingDetachNumbers?.[sender];
      if(!number){await reply(sock,jid,m,'ℹ️ لا يوجد طلب فصل معلق.');return true;}
      const result=await adminRequest('instances.detach',{number});
      delete db.pendingDetachNumbers[sender];saveDB(db);
      await reply(sock,jid,m,'✅ تم فصل الرقم +'+number+'.\nتم الاحتفاظ بملفات بياناته وجلسة تسجيل الدخول في الاستضافة.');return true;
    }
    if(command==='.إلغاء التنصيب') {
      const db=getDB();let changed=false;
      if(db.pendingDetachNumbers?.[sender]){delete db.pendingDetachNumbers[sender];changed=true;}
      if(db.pendingMessageImageSetup?.[sender]){delete db.pendingMessageImageSetup[sender];changed=true;}
      if(changed)saveDB(db);
      await reply(sock,jid,m,changed?'✅ تم إلغاء العملية المعلقة.':'ℹ️ لا توجد عملية تنصيب أو إعداد صورة معلقة.');return true;
    }
    if(command==='.إعادة ربط الرقم') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ إعادة ربط رقم واتساب من صلاحية المالك الأصلي فقط.');return true;}
      const number=numberArg();await adminRequest('instances.resend',{number});
      await reply(sock,jid,m,'🔄 تم طلب إعادة تشغيل جلسة الربط للرقم +'+number+'. راعِ مهلة حماية واتساب، وسيظهر رمز الربط في الخاص فقط إذا سمح واتساب بطلبه.');return true;
    }
    if(command==='.سجل التنصيب') {
      const history=await adminRequest('instances.history');
      const labels={linked:'تم الربط',reactivated:'إعادة تفعيل','primary-selected':'تعيين أساسي',started:'تشغيل',stopped:'إيقاف',detached:'فصل'};
      await reply(sock,jid,m,'📚 سجل تنصيب وإدارة الأرقام\n'+(history.length?history.map((row,i)=>(i+1)+'. +'+row.number+' — '+(labels[row.type]||row.type)+' — '+new Date(row.at).toLocaleString('ar-EG')).join('\n'):'لا توجد عمليات مسجلة بعد.'));
      return true;
    }
    if(command==='.معلومات التنصيب') {
      const status=await adminRequest('instances.status');
      await reply(sock,jid,m,'ℹ️ معلومات التنصيب\nعدد الأرقام: '+status.count+'\nالرقم الأساسي: '+(status.primaryNumber?'+'+status.primaryNumber:'غير محدد')+'\nحالة النظام: '+(status.running?'يعمل':'لا توجد عملية متصلة')+'\nكل رمز ربط يرسل في محادثة خاصة فقط.');return true;
    }
    if(command==='.تعديل صلاحيات الرقم') {
      if(!requireOwner(sender)){await reply(sock,jid,m,'⛔ تعديل صلاحيات الأرقام من اختصاص المالك الأصلي فقط.');return true;}
      const [rawNumber,rawTarget,action]=parseParts(args),number=normalizeNumber(rawNumber),target=getTargetJid(m)||rawTarget;
      if(!target||!['إضافة','اضافة','حذف','سحب'].includes(action||'')) throw new Error('الصيغة: .تعديل صلاحيات الرقم +201xxxxxxxxx | @عضو | إضافة أو حذف');
      const result=await adminRequest('instances.set-developer',{number,developerJid:target,enabled:action==='إضافة'||action==='اضافة'});
      await reply(sock,jid,m,(action==='إضافة'||action==='اضافة'?'✅ تم إضافة المطور الفرعي إلى الرقم ':'✅ تم سحب صلاحية المطور من الرقم ')+'+'+number+'.',{mentions:[target]});return true;
    }
    if(command==='.تعيين مجموعة الرقم'||command==='.تعيين استقبال الرقم') {
      const [rawNumber,groupId]=parseParts(args),number=normalizeNumber(rawNumber);
      if(!groupId) throw new Error('الصيغة: '+command+' +201xxxxxxxxx | معرف المجموعة كما يظهر في .مجموعات الرقم');
      const kind=command==='.تعيين مجموعة الرقم'?'primary':'welcome';
      await adminRequest('instances.set-group',{number,groupId,kind});
      await reply(sock,jid,m,'✅ تم تعيين '+(kind==='primary'?'المجموعة الأساسية':'مجموعة الاستقبال')+' للرقم +'+number+'.');return true;
    }
    return false;
  } catch(error) {
    await reply(sock,jid,m,'❌ تعذر تنفيذ «'+command+'»: '+String(error?.message||error).slice(0,350)+'\nراجع الصيغة والصلاحيات وحالة الرقم، ثم حاول مرة أخرى.');
    return true;
  }
}
