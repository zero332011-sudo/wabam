import { downloadMediaMessage } from '@whiskeysockets/baileys';
import sharp from 'sharp';
import { resolveFFmpegExecutable } from './mediaRuntime.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getDB, saveDB } from '../../database/db.js';
import { createVideoSticker } from './media.js';

const execFileAsync=promisify(execFile);
const dataRoot=process.env.WABAM_DATA_DIR||process.env.DATA_DIR||path.resolve(process.cwd(),'data');
export const SON_STICKER_EFFECTS = [
 '.ملصق أبيض وأسود','.ملصق بني','.ملصق ساطع','.ملصق داكن',
 '.ملصق معكوس','.ملصق مرآة','.ملصق ضبابي','.ملصق حاد',
 '.ملصق بارد','.ملصق دافئ','.ملصق ناعم','.ملصق ألوان'
];
const COMMANDS=[
 '.صوره صوت','.صورة صوت',
 '.ملصق','.ملصق متحرك','.ملصق نص','.ملصق دائري','.ملصق مربع',
 ...SON_STICKER_EFFECTS,
 '.إضافة ملصق','.حذف ملصق','.ملصقات','.ملصقاتي','.حزمة ملصقات',
 '.إيموجي','.إيموجي صورة','.تحويل صورة','.ضغط صورة','.معلومات صورة',
 '.قص صورة','.تدوير صورة','.دمج صور','.إطار صورة','.كتابة صورة',
 '.صورة عشوائية','.صورة شخصية','.تحويل صوت','.معلومات صوت','.تنسيق وسائط'
];
const EMOJIS=['😀','😂','🥰','😎','😭','🔥','❤️','💙','💚','💜','⭐','🌙','⚡','🎮','🎌','🌀','👑','🛡️','🎯','🍀'];
const xml=value=>String(value||'').replace(/[<>&"']/g,ch=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[ch]));
const safeId=value=>crypto.createHash('sha256').update(String(value)).digest('hex').slice(0,20);
function quotedMessage(m){
 const context=m.message?.extendedTextMessage?.contextInfo||m.message?.imageMessage?.contextInfo||m.message?.videoMessage?.contextInfo||m.message?.stickerMessage?.contextInfo||{};
 if(!context.quotedMessage)return null;
 return {key:{remoteJid:m.key.remoteJid,id:context.stanzaId,participant:context.participant,fromMe:false},message:context.quotedMessage};
}
function mediaNode(message){
 const body=message?.message||{};
 for(const key of ['imageMessage','stickerMessage','videoMessage','audioMessage','documentMessage','ptvMessage'])if(body[key])return {key,node:body[key]};
 return null;
}
async function mediaBuffer(m,kind){
 const candidates=[m,quotedMessage(m)].filter(Boolean);
 for(const target of candidates){
  const found=mediaNode(target);
  if(found&&(!kind||found.key===kind||kind==='image'&&found.key==='stickerMessage'||kind==='audio'&&['audioMessage','videoMessage'].includes(found.key))){
   return {buffer:await downloadMediaMessage(target,'buffer',{},{}),node:found.node,type:found.key,target};
  }
 }
 return null;
}
function commandMatch(text){return COMMANDS.slice().sort((a,b)=>b.length-a.length).find(command=>text===command||text.startsWith(command+' '));}
function stickerPath(sender,id){return path.join(dataRoot,'stickers',safeId(sender),id+'.webp');}
function svgText(text,sub='SON BOT'){
 return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop stop-color="#13213d"/><stop offset="1" stop-color="#32658b"/></linearGradient></defs><rect width="512" height="512" rx="72" fill="url(#g)"/><circle cx="256" cy="210" r="130" fill="#ffffff" opacity=".10"/><text x="256" y="235" text-anchor="middle" font-size="112" font-family="sans-serif" fill="#fff">'+xml(text).slice(0,80)+'</text><text x="256" y="420" text-anchor="middle" font-size="34" font-family="sans-serif" fill="#fff">'+xml(sub).slice(0,40)+'</text></svg>');
}
async function imageFromMessage(m){
 const media=await mediaBuffer(m,'image');
 if(!media){const error=new Error('🖼️ أرسل صورة مع الأمر أو رد على صورة ثم استخدم الأمر.');error.userMessage=error.message;throw error;}
 return media.buffer;
}
const send=(sock,jid,m,payload)=>sock.sendMessage(jid,payload,{quoted:m});
async function sendSticker(sock,jid,m,buffer){await send(sock,jid,m,{sticker:buffer});}
async function encodeSticker(image){
 for(const [size,quality] of [[512,88],[512,76],[448,68],[384,58]]){
  const output=await image.clone().resize(size,size,{fit:'cover'}).webp({quality,effort:4}).toBuffer();
  if(output.length<=500*1024)return output;
 }
 throw new Error('STICKER_TOO_LARGE');
}
async function sendImage(sock,jid,m,buffer,mimetype='image/png',caption=''){await send(sock,jid,m,{image:buffer,mimetype,caption});}

export async function sonMediaCommand(sock,m,rawText){
 const jid=m.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const command=commandMatch(text);
 if(!command)return false;
 const args=text.slice(command.length).trim();
 const db=getDB();
 const reply=body=>send(sock,jid,m,{text:body});
 try{
  if(command==='.صوره صوت'||command==='.صورة صوت'){
   if(args==='حذف'){
    if(db.users?.[sender])delete db.users[sender].audioCover;
    saveDB(db);await reply('تم حذف صورة الصوت.');return true;
   }
   const media=await mediaBuffer(m,'imageMessage');
   if(!media){await reply('رد على صورة بالأمر .صوره صوت لحفظها، أو .صوره صوت حذف لإزالتها.');return true;}
   const cover=await sharp(media.buffer).rotate().resize(512,512,{fit:'cover'}).jpeg({quality:75}).toBuffer();
   db.users[sender]||={jid:sender,nickname:'عضو جديد'};
   db.users[sender].audioCover=cover.toString('base64');saveDB(db);
   await reply('تم حفظ الصورة. ستُرسل قبل ملفات الصوت التي تبحث عنها.');return true;
  }
  if(command==='.تنسيق وسائط'){
   await reply('🖼️ أدوات الوسائط في SON BOT\nأرسل صورة أو رد على صورة ثم استخدم: .ملصق، .ملصق دائري، .ملصق مربع، .تحويل صورة png|jpg|webp، .ضغط صورة، .معلومات صورة، .قص صورة، .تدوير صورة، .إطار صورة، .كتابة صورة نص.\nللصوت: .تحويل صوت mp3 أو .معلومات صوت.\nلملصقاتك: .إضافة ملصق، .ملصقاتي، .حزمة ملصقات، .حذف ملصق رقم.');
   return true;
  }
  if(command==='.ملصق متحرك')return createVideoSticker(sock,m,args);
  if(command==='.إيموجي'){
   const q=args.toLowerCase();
   const found=EMOJIS.filter(e=>!q||e.includes(q));
   await reply('😀 إيموجي متاحة\n'+found.join('  ')+'\nاستخدم .إيموجي صورة 😀 لتحويل إيموجي إلى صورة.');
   return true;
  }
  if(command==='.صورة شخصية'){
   const label=args||'SON';
   const image=await sharp(svgText(label,'SON BOT')).png().toBuffer();
   await sendImage(sock,jid,m,image,'image/png','👤 صورة شخصية من SON BOT');
   return true;
  }
  if(command==='.إيموجي صورة'){
   const emoji=args||'😀';
   const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" rx="80" fill="#18243d"/><text x="256" y="365" text-anchor="middle" font-size="300">'+xml(emoji).slice(0,12)+'</text></svg>');
   await sendImage(sock,jid,m,await sharp(svg).png().toBuffer());
   return true;
  }
  if(command==='.إضافة ملصق'){
   const media=await mediaBuffer(m,'stickerMessage');
   if(!media){await reply('🧩 رد على ملصق موجود ثم اكتب .إضافة ملصق.');return true;}
   const id=Date.now().toString(36)+'-'+crypto.randomBytes(3).toString('hex');
   const file=stickerPath(sender,id);
   await fs.mkdir(path.dirname(file),{recursive:true});
   await fs.writeFile(file,media.buffer,{mode:0o600});
   db.users[sender]||={jid:sender,nickname:'عضو جديد'};
   db.users[sender].stickers||=[];
   db.users[sender].stickers.push({id,file,addedAt:Date.now()});
   saveDB(db);
   await reply('✅ تم حفظ الملصق برقم '+db.users[sender].stickers.length+'.');
   return true;
  }
  if(command==='.ملصقات'){
   await reply('🧩 قسم الملصقات\nاستخدم .ملصقاتي لعرض المحفوظ، .إضافة ملصق لحفظ ملصق من رسالة مقتبسة، و.حزمة ملصقات لإرسال آخر 10 ملصقات.');
   return true;
  }
  if(command==='.ملصقاتي'){
   const list=db.users?.[sender]?.stickers||[];
   await reply('🧩 ملصقاتك المحفوظة ('+list.length+')\n'+(list.length?list.map((item,i)=>(i+1)+'. '+item.id).join('\n'):'لم تحفظ ملصقات بعد.'));
   return true;
  }
  if(command==='.حذف ملصق'){
   const index=Number(args)-1,list=db.users?.[sender]?.stickers||[];
   if(!Number.isInteger(index)||index<0||index>=list.length){await reply('⚠️ اكتب رقمًا صحيحًا من قائمة .ملصقاتي.');return true;}
   const [item]=list.splice(index,1);
   await fs.unlink(item.file).catch(()=>{});
   saveDB(db);await reply('🗑️ تم حذف الملصق المحدد.');return true;
  }
  if(command==='.حزمة ملصقات'){
   const requested=args.trim() ? Number(args.trim().split(/\s+/).at(-1)) : 10;
   if(!Number.isInteger(requested)||requested<1||requested>30){
    await reply('استخدم .حزمة أو .حزمة 20 (من 1 إلى 30 ملصقًا).');return true;
   }
   const list=(db.users?.[sender]?.stickers||[]).slice(-requested);
   if(!list.length){await reply('لا توجد ملصقات محفوظة. استخدم .إضافة ملصق لحفظ ملصق.');return true;}
   for(const item of list){try{await sendSticker(sock,jid,m,await fs.readFile(item.file));}catch{}}
   return true;
  }
  if(command==='.ملصق نص'){
   if(!args){await reply('✏️ الاستخدام: .ملصق نص العبارة');return true;}
   await sendSticker(sock,jid,m,await sharp(svgText(args)).webp({quality:88}).toBuffer());
   return true;
  }
  if(command==='.ملصق'||command==='.ملصق مربع'||command==='.ملصق دائري'||SON_STICKER_EFFECTS.includes(command)){
   const input=await imageFromMessage(m);
   let image=sharp(input).rotate().resize(512,512,{fit:'cover'});
   const effect=command;
   if(effect==='.ملصق أبيض وأسود')image=image.grayscale();
   else if(effect==='.ملصق بني')image=image.recomb([[0.393,0.769,0.189],[0.349,0.686,0.168],[0.272,0.534,0.131]]);
   else if(effect==='.ملصق ساطع')image=image.modulate({brightness:1.25,saturation:1.15});
   else if(effect==='.ملصق داكن')image=image.modulate({brightness:0.72});
   else if(effect==='.ملصق معكوس')image=image.negate();
   else if(effect==='.ملصق مرآة')image=image.flop();
   else if(effect==='.ملصق ضبابي')image=image.blur(2);
   else if(effect==='.ملصق حاد')image=image.sharpen();
   else if(effect==='.ملصق بارد')image=image.tint({r:170,g:205,b:255});
   else if(effect==='.ملصق دافئ')image=image.tint({r:255,g:205,b:150});
   else if(effect==='.ملصق ناعم')image=image.modulate({saturation:0.72,brightness:1.08});
   else if(effect==='.ملصق ألوان')image=image.modulate({saturation:1.8});
   if(command==='.ملصق دائري'){
    const mask=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><circle cx="256" cy="256" r="250" fill="white"/></svg>');
    image=image.composite([{input:mask,blend:'dest-in'}]);
   }
   await sendSticker(sock,jid,m,await encodeSticker(image));
   return true;
  }
  if(command==='.تحويل صورة'||command==='.ضغط صورة'||command==='.معلومات صورة'||command==='.قص صورة'||command==='.تدوير صورة'||command==='.إطار صورة'||command==='.كتابة صورة'){
   const input=await imageFromMessage(m);
   if(command==='.معلومات صورة'){
    const meta=await sharp(input).metadata();
    await reply('🖼️ معلومات الصورة\nالأبعاد: '+meta.width+' × '+meta.height+'\nالصيغة: '+meta.format+'\nالحجم: '+(input.length/1024).toFixed(1)+' KB\nالقنوات: '+meta.channels);
    return true;
   }
   let image=sharp(input).rotate();
   if(command==='.قص صورة')image=image.resize(512,512,{fit:'cover'});
   if(command==='.تدوير صورة')image=image.rotate(90);
   if(command==='.إطار صورة')image=image.extend({top:24,bottom:24,left:24,right:24,background:'#243a59'});
   if(command==='.ضغط صورة')image=image.jpeg({quality:58,mozjpeg:true});
   if(command==='.تحويل صورة'){
    const format=args.toLowerCase();
    if(format==='jpg'||format==='jpeg')image=image.jpeg({quality:85});
    else if(format==='webp')image=image.webp({quality:85});
    else image=image.png();
   }
   if(command==='.كتابة صورة'){
    if(!args){await reply('✏️ الاستخدام: .كتابة صورة النص المراد إضافته');return true;}
    const overlay=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="100"><rect width="512" height="100" fill="#000" opacity=".55"/><text x="256" y="64" text-anchor="middle" font-size="34" fill="#fff">'+xml(args).slice(0,100)+'</text></svg>');
    image=image.resize({width:512,withoutEnlargement:true}).composite([{input:overlay,gravity:'south'}]);
   }
   const format=command==='.ضغط صورة'?'image/jpeg':command==='.تحويل صورة'&&args.toLowerCase()==='webp'?'image/webp':command==='.تحويل صورة'&&(args.toLowerCase()==='jpg'||args.toLowerCase()==='jpeg')?'image/jpeg':'image/png';
   if(command!=='.ضغط صورة'&&command!=='.تحويل صورة')image=image.png();
   await sendImage(sock,jid,m,await image.toBuffer(),format);
   return true;
  }
  if(command==='.دمج صور'){
   const quoted=quotedMessage(m);
   const current=mediaNode(m);
   const second=quoted&&mediaNode(quoted)?.key==='imageMessage'?await downloadMediaMessage(quoted,'buffer',{},{}):null;
   if(current?.key!=='imageMessage'||!second){await reply('🖼️ أرسل الصورة الأولى مع كتابة الأمر في وصفها، واجعلها ردًا على الصورة الثانية باستخدام .دمج صور.');return true;}
   const first=await downloadMediaMessage(m,'buffer',{},{});
   const left=await sharp(first).resize(512,512,{fit:'contain',background:'#fff'}).png().toBuffer();
   const right=await sharp(second).resize(512,512,{fit:'contain',background:'#fff'}).png().toBuffer();
   const merged=await sharp({create:{width:1024,height:512,channels:3,background:'#fff'}}).composite([{input:left,left:0,top:0},{input:right,left:512,top:0}]).png().toBuffer();
   await sendImage(sock,jid,m,merged);
   return true;
  }
  if(command==='.صورة عشوائية'){
   const anime=Object.entries(db.anime||{}).filter(([,item])=>item.imageUrl||item.image?.url);
   if(!anime.length){await reply('لا توجد صور أنمي محفوظة لاختيار صورة عشوائية.');return true;}
   const [name,item]=anime[Math.floor(Math.random()*anime.length)];
   await send(sock,jid,m,{image:{url:item.imageUrl||item.image.url},caption:'🎲 صورة عشوائية من مكتبة SON BOT: '+name});
   return true;
  }
  if(command==='.معلومات صوت'||command==='.تحويل صوت'){
   const media=await mediaBuffer(m,'audio');
   if(!media){await reply('🎵 أرسل ملفًا صوتيًا أو فيديو أو رد على ملف ثم استخدم الأمر.');return true;}
   if(command==='.معلومات صوت'){
    await reply('🎵 معلومات الملف الصوتي\nالنوع: '+media.type+'\nالصيغة: '+String(media.node.mimetype||'غير محددة')+'\nالحجم: '+(media.buffer.length/1024).toFixed(1)+' KB');
    return true;
   }
   const ext=args.toLowerCase()==='wav'?'wav':'mp3';
   const dir=await fs.mkdtemp(path.join(os.tmpdir(),'son-audio-'));
   try{
    const input=path.join(dir,'input.bin'),output=path.join(dir,'output.'+ext);
    await fs.writeFile(input,media.buffer);
    await execFileAsync(resolveFFmpegExecutable(),['-y','-i',input,'-vn',...(ext==='mp3'?['-codec:a','libmp3lame','-q:a','4']:['-acodec','pcm_s16le']),output],{timeout:45000,maxBuffer:2*1024*1024});
    await send(sock,jid,m,{audio:await fs.readFile(output),mimetype:ext==='mp3'?'audio/mpeg':'audio/wav',fileName:'son-converted.'+ext});
   }finally{await fs.rm(dir,{recursive:true,force:true});}
   return true;
  }
  return false;
 }catch(error){
  console.error('SON media command failed:',error?.message||error);
  await reply(error?.userMessage||'❌ تعذر تنفيذ معالجة الوسائط. تأكد من إرفاق صورة/ملف مناسب أو جرّب صيغة مدعومة.');
  return true;
 }
}
