import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import { downloadMediaMessage } from 'baileys';

const run=promisify(execFile);
const audio={
 'رفع صوت':['-af','volume=1.5'], 'خفض صوت':['-af','volume=0.6'],
 'تسريع صوت':['-af','atempo=1.25'], 'إبطاء صوت':['-af','atempo=0.8'],
 'تطبيع صوت':['-af','loudnorm'], 'تلاشي صوت':['-af','afade=t=in:d=1'],
 'عكس صوت':['-af','areverse'], 'صوت مونو':['-ac','1'],
 'صوت ستيريو':['-ac','2'], 'صوت منخفض':['-af','lowpass=f=3000']
};
const video={
 'كتم فيديو':['-an'], 'تسريع فيديو':['-vf','setpts=0.8*PTS','-an'],
 'إبطاء فيديو':['-vf','setpts=1.25*PTS','-an'],
 'فيديو رمادي':['-vf','hue=s=0'], 'قلب فيديو':['-vf','hflip'],
 'تدوير فيديو':['-vf','transpose=1'], 'فيديو صغير':['-vf','scale=480:-2'],
 'فيديو متوسط':['-vf','scale=720:-2'], 'صورة فيديو':['-frames:v','1'],
 'فيديو عكس':['-vf','vflip']
};
const all={...audio,...video};
export async function avTools(sock,m,text){
 const jid=m.key.remoteJid;
 const reply=t=>sock.sendMessage(jid,{text:t},{quoted:m});
 if(['.ادوات صوت','.أدوات صوت','.ادوات فيديو','.أدوات فيديو'].includes(text)){
  const a=text.includes('صوت');
  await reply(['🌌━━━━━━━━━━━━━━━━━━🌌','✨ SON BOT • '+(a?'أدوات الصوت':'أدوات الفيديو'),'','رد على الملف بأحد الأوامر:','',...Object.keys(a?audio:video).map(n=>'✦ .'+n),'','╰┈➤ الأدوات تعمل على الملفات المرسلة في المحادثة.'].join('\n'));return true;
 }
 const cmd=text.startsWith('.')?text.slice(1):'';
 if(!Object.hasOwn(all,cmd))return false;
 const ctx=m.message?.extendedTextMessage?.contextInfo||m.message?.videoMessage?.contextInfo||m.message?.audioMessage?.contextInfo;
 const quoted=ctx?.quotedMessage;
 const msg=quoted?{key:{remoteJid:jid,id:ctx.stanzaId,participant:ctx.participant},message:quoted}:m;
 const body=msg.message||{};
 const node=body.audioMessage||body.videoMessage||body.documentMessage;
 if(!node){await reply('📎 رد على ملف صوت أو فيديو بالأمر المطلوب.');return true;}
 const isAudio=Object.hasOwn(audio,cmd);
 const mime=String(node.mimetype||'');
 if(!(isAudio?/^(audio|video)\//.test(mime):/^video\//.test(mime))){await reply('⚠️ نوع الملف غير مناسب للأمر.');return true;}
 if(Number(node.seconds||0)>180 || Number(node.fileLength?.low||node.fileLength||0)>20*1024*1024){await reply('⚠️ الحد 3 دقائق و20 ميجابايت.');return true;}
 let dir;
 try{
  const buf=await downloadMediaMessage(msg,'buffer',{},{});
  if(buf.length>20*1024*1024)throw Error('الملف كبير جدًا');
  dir=await fs.mkdtemp(path.join(os.tmpdir(),'son-av-'));
  const input=path.join(dir,'input'), pic=cmd==='صورة فيديو';
  const output=path.join(dir,isAudio?'out.mp3':pic?'out.jpg':'out.mp4');
  await fs.writeFile(input,buf);
  const args=['-nostdin','-y','-i',input,'-t','180',...all[cmd]];
  if(isAudio)args.push('-vn','-c:a','libmp3lame','-b:a','96k');
  else if(!pic)args.push('-c:v','libx264','-preset','fast','-crf','26','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart');
  args.push(output);
  await run(ffmpeg||'ffmpeg',args,{timeout:90000,maxBuffer:1024*1024});
  const out=await fs.readFile(output);
  if(out.length>25*1024*1024)throw Error('النتيجة كبيرة جدًا');
  await sock.sendMessage(jid,isAudio?{audio:out,mimetype:'audio/mpeg'}:pic?{image:out,caption:'✨ '+cmd}:{video:out,caption:'✨ '+cmd},{quoted:m});
 }catch(e){console.warn('AV tool:',e?.message);await reply('⚠️ تعذر معالجة الملف. تحقق من صيغته وحجمه وتوفر ffmpeg.');}
 finally{if(dir)await fs.rm(dir,{recursive:true,force:true}).catch(()=>{});}
 return true;
}
