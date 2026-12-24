import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { downloadMediaMessage } from 'baileys';
import { getDB, saveDB } from '../database/db.js';
import { avTools } from './avTools.js';
import { mediaSearchCommand } from './mediaSearch.js';
import { isDeveloper } from '../utils/permissions.js';

const root=path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.', 'son-backups');
const pending=new Map();
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const effects={
 'رمادي':i=>i.grayscale(), 'سيبيا':i=>i.tint('#b9956a'),
 'عكس':i=>i.negate(), 'مرآة':i=>i.flop(), 'قلب':i=>i.flip(),
 'حدة':i=>i.sharpen(), 'ضباب':i=>i.blur(3), 'ضباب قوي':i=>i.blur(8),
 'سطوع':i=>i.modulate({brightness:1.25}), 'تعتيم':i=>i.modulate({brightness:.75}),
 'تشبع':i=>i.modulate({saturation:1.6}), 'بهتان':i=>i.modulate({saturation:.5}),
 'بارد':i=>i.tint('#b7d8ff'), 'دافئ':i=>i.tint('#ffd2a0'),
 'يمين':i=>i.rotate(90), 'يسار':i=>i.rotate(270), 'نصف دورة':i=>i.rotate(180),
 'مربع':i=>i.resize(512,512,{fit:'cover'}), 'مصغر':i=>i.resize({width:320,withoutEnlargement:true}),
 'كبير':i=>i.resize({width:1200,withoutEnlargement:true}),
 'إطار':i=>i.extend({top:20,bottom:20,left:20,right:20,background:'#203454'}),
 'تباين':i=>i.linear(1.2,-20), 'ناعم':i=>i.median(3),
 'شفاف':i=>i.ensureAlpha(.65),
 'تدوير 45':i=>i.rotate(45), 'تدوير 135':i=>i.rotate(135),
 'تدوير 225':i=>i.rotate(225), 'تدوير 315':i=>i.rotate(315),
 'قص وسط':i=>i.resize(640,640,{fit:'cover'}),
 'صغير':i=>i.resize({width:160,withoutEnlargement:true}),
 'متوسط':i=>i.resize({width:800,withoutEnlargement:true}),
 'عريض':i=>i.resize(1200,675,{fit:'contain',background:'#ffffff'}),
 'طولي':i=>i.resize(675,1200,{fit:'contain',background:'#ffffff'}),
 'إطار أبيض':i=>i.extend({top:30,bottom:30,left:30,right:30,background:'#ffffff'}),
 'إطار أسود':i=>i.extend({top:30,bottom:30,left:30,right:30,background:'#000000'}),
 'إطار ذهبي':i=>i.extend({top:24,bottom:24,left:24,right:24,background:'#d4af37'}),
 'إطار أزرق':i=>i.extend({top:24,bottom:24,left:24,right:24,background:'#4388dd'}),
 'أبيض وأسود حاد':i=>i.grayscale().linear(1.3,-30),
 'أبيض وأسود ناعم':i=>i.grayscale().blur(1),
 'أحمر':i=>i.tint('#ef7777'), 'أخضر':i=>i.tint('#83cc91'),
 'أزرق':i=>i.tint('#82aaff'), 'بنفسجي':i=>i.tint('#bb99dd'),
 'برتقالي':i=>i.tint('#f2a866'), 'وردي':i=>i.tint('#f3a5c4'),
 'ضباب خفيف':i=>i.blur(1), 'ضباب متوسط':i=>i.blur(5),
 'حدة قوية':i=>i.sharpen(2), 'تباين قوي':i=>i.linear(1.5,-45),
 'إضاءة عالية':i=>i.modulate({brightness:1.5}),
 'تشبع قوي':i=>i.modulate({saturation:2}),
 'ألوان هادئة':i=>i.modulate({saturation:.7,brightness:1.1}),
 'رمادي داكن':i=>i.grayscale().modulate({brightness:.7}),
 'رمادي فاتح':i=>i.grayscale().modulate({brightness:1.3}),
 'قديم':i=>i.tint('#b49b79').modulate({saturation:.6}),
 'نيون':i=>i.modulate({saturation:2,brightness:1.2}).sharpen(),
 'انعكاس كامل':i=>i.flip().flop(),
 'خلفية بيضاء':i=>i.flatten({background:'#ffffff'}),
 'خلفية سوداء':i=>i.flatten({background:'#000000'})
};
const fmt=(title,lines)=>['🌌━━━━━━━━━━━━━━━━━━━━🌌','✨ SON BOT • '+title+' ✨','🌌━━━━━━━━━━━━━━━━━━━━🌌','',...lines,'','╰┈➤ SON • أدوات المحادثة'].join('\n');
const list=async()=>{await fs.mkdir(root,{recursive:true,mode:0o700});return (await fs.readdir(root)).filter(n=>/^\d{13}-[a-f0-9]{8}\.json$/.test(n)).sort().reverse();};
async function read(name){
 if(!(await list()).includes(name))throw Error('النسخة غير موجودة');
 const obj=JSON.parse(await fs.readFile(path.join(root,name),'utf8'));
 if(!obj.data || typeof obj.data.users!=='object'||!obj.data.users||hash(JSON.stringify(obj.data))!==obj.sha)throw Error('فشل فحص سلامة النسخة');
 return obj.data;
}
async function snapshot(){
 await fs.mkdir(root,{recursive:true,mode:0o700});
 const name=Date.now()+'-'+crypto.randomBytes(4).toString('hex')+'.json';
 const data=getDB();
 await fs.writeFile(path.join(root,name),JSON.stringify({data,sha:hash(JSON.stringify(data))}),{mode:0o600,flag:'wx'});
 return name;
}
export async function extraTools(sock,m,raw,sender){
 const text=String(raw||'').trim().replace(/\s+/g,' ');
 const jid=m.key.remoteJid;
 const reply=t=>sock.sendMessage(jid,{text:t},{quoted:m});
 if(await avTools(sock,m,text))return true;
 if(['.وسائط','.ادوات وسائط','.أدوات وسائط'].includes(text)){
  await reply(fmt('مختبر الوسائط',[
   '╭─〔 🖼️ الصور 〕','│ .تأثير صورة','│ .تأثير صورة رمادي','│ .معلومات صورة','│ .قص صورة','│ .ضغط صورة','│ .تدوير صورة','╰────────',
   '╭─〔 🎭 الملصقات 〕','│ .ملصق','│ .ملصق متحرك','│ .ملصق نص','│ .ملصقات','╰────────',
   '╭─〔 🎧 الصوت والفيديو 〕','│ .ادوات صوت','│ .ادوات فيديو','╰────────','╭─〔 🔎 البحث 〕','│ .وسائط صورة كلمة','│ .صوت كلمة','│ .فيديو كلمة','│ .مكتبة وسائط','╰────────',
   '✦ رد على صورة ثم اكتب .تأثير صورة لعرض '+Object.keys(effects).length+' تأثيرًا.',
   '✦ النسخ الاحتياطي للمطور: .النسخ الاحتياطي'
  ]));return true;
 }
 if(text==='.تأثير صورة'){
  await reply(fmt('تأثيرات الصور',['رد على صورة ثم اكتب .تأثير صورة اسم التأثير','',...Object.keys(effects).map((n,i)=>'✦ '+(i+1)+' • '+n)]));return true;
 }
 if(text.startsWith('.تأثير صورة ')){
  const name=text.slice('.تأثير صورة '.length);
  const effect=Object.hasOwn(effects,name) ? effects[name] : Object.values(effects)[Number(name)-1];
  if(!effect){await reply('⚠️ اكتب .تأثير صورة لعرض التأثيرات.');return true;}
  try{
   const ctx=m.message?.extendedTextMessage?.contextInfo||m.message?.imageMessage?.contextInfo||{};
   const q=ctx.quotedMessage?{key:{remoteJid:jid,id:ctx.stanzaId,participant:ctx.participant},message:ctx.quotedMessage}:m;
   if(!q.message?.imageMessage && !q.message?.stickerMessage)throw Error('رد على صورة أو ملصق.');
   const b=await downloadMediaMessage(q,'buffer',{},{});
   if(b.length>15*1024*1024)throw Error('الصورة أكبر من 15 ميجابايت.');
   const out=await effect(sharp(b,{limitInputPixels:25000000}).rotate()).png().toBuffer();
   await sock.sendMessage(jid,{image:out,caption:'✨ '+name},{quoted:m});
  }catch(e){await reply('⚠️ تعذر تعديل الصورة: '+String(e.message).slice(0,120));}
  return true;
 }
 if(text.startsWith('.بحث صور ') || text.startsWith('.بحث صوت ') || text.startsWith('.بحث فيديو ')){
  const match=text.match(/^\.بحث (صور|صوت|فيديو) (.+)$/);
  if(match) return await mediaSearchCommand(sock,m,'.وسائط '+({صور:'صورة',صوت:'صوت',فيديو:'فيديو'}[match[1]])+' '+match[2]);
 }
 if(['.بحث','.مركز البحث'].includes(text)){
  await reply(fmt('مركز البحث',['╭─〔 🌐 المعرفة 〕','│ .بحث سؤالك','│ .بحث ويب سؤالك','│ .بحث انمي اسم','│ .بحث شخصية اسم','│ .بحث قرآن كلمة','╰────────','╭─〔 🎞️ الوسائط 〕','│ .بحث صور كلمة','│ .بحث فيديو كلمة','│ .بحث صوت كلمة','│ .مكتبة وسائط','╰────────','✦ النتائج حسب المصادر المتاحة.']));return true;
 }
 if(!/^\.(النسخ الاحتياطي|نسخ|النسخ|فحص نسخة|استرجاع نسخة|تأكيد استرجاع|حذف نسخة|تأكيد حذف نسخة|حالة النسخ)(?: |$)/.test(text))return false;
 if(!isDeveloper(sender)||jid.endsWith('@g.us')){await reply('⛔ أدوات النسخ الاحتياطي للمطور في الخاص فقط.');return true;}
 try{
  const [cmd,...rest]=text.slice(1).split(' ');
  const arg=rest.join(' ');
  if(text==='.النسخ الاحتياطي'||text==='.حالة النسخ'||text==='.النسخ'){
   const names=await list();
   await reply(fmt('النسخ الاحتياطي',['📦 نسخ قاعدة البيانات: '+names.length,...names.slice(0,20).map(n=>'• '+n),'','✦ .نسخ','✦ .فحص نسخة اسم','✦ .استرجاع نسخة اسم','✦ .حذف نسخة اسم','🔒 لا تشمل جلسة واتساب أو ملفات المشروع.']));return true;
  }
  if(text==='.نسخ'){await reply('✅ تم إنشاء نسخة قاعدة البيانات: '+await snapshot());return true;}
  if(text.startsWith('.فحص نسخة ')){await read(text.slice('.فحص نسخة '.length));await reply('✅ اجتازت النسخة فحص سلامة المحتوى.');return true;}
  const match=text.match(/^\.(استرجاع نسخة|حذف نسخة|تأكيد استرجاع|تأكيد حذف نسخة) (.+)$/);
  if(match){
   const [,op,name]=match;
   const data=op.startsWith('تأكيد')?null:await read(name);
   const action=op.includes('استرجاع')?'restore':'delete';
   const key=String(sender);
   if(!op.startsWith('تأكيد')){
    const token=crypto.randomBytes(4).toString('hex');
    pending.set(key,{action,name,token,expires:Date.now()+120000});
    await reply('⚠️ '+(action==='restore'?'سيتم استبدال قاعدة البيانات الحالية بعد أخذ نسخة منها.':'سيتم حذف النسخة المحددة.')+'\nللتأكيد خلال دقيقتين: .'+(action==='restore'?'تأكيد استرجاع':'تأكيد حذف نسخة')+' '+token);
   }else{
    const p=pending.get(key);
    if(!p||p.action!==action||p.token!==name||p.expires<Date.now())throw Error('التأكيد غير صالح؛ ابدأ العملية مجددًا.');
    pending.delete(key);
    if(action==='restore'){const restored=await read(p.name);const before=await snapshot();saveDB(restored);await reply('✅ تم استرجاع قاعدة البيانات. النسخة السابقة: '+before);}
    else{await fs.unlink(path.join(root,p.name));await reply('🗑️ تم حذف النسخة.');}
   }
   return true;
  }
  await reply('📦 اكتب .النسخ لعرض النسخ والتعليمات.');
 }catch(e){await reply('⚠️ '+String(e.message).slice(0,160));}
 return true;
}
