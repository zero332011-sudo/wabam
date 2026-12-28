
// Numbered searches use the existing licensed-media pipeline.
const SON_MEDIA_LIBRARY = [
  {
    "kind": "image",
    "label": "قطط",
    "query": "cats"
  },
  {
    "kind": "image",
    "label": "كلاب",
    "query": "dogs"
  },
  {
    "kind": "image",
    "label": "طيور",
    "query": "birds"
  },
  {
    "kind": "image",
    "label": "فراشات",
    "query": "butterflies"
  },
  {
    "kind": "image",
    "label": "أسود",
    "query": "lions"
  },
  {
    "kind": "image",
    "label": "خيول",
    "query": "horses"
  },
  {
    "kind": "image",
    "label": "جبال",
    "query": "mountains"
  },
  {
    "kind": "image",
    "label": "بحيرات",
    "query": "lakes"
  },
  {
    "kind": "image",
    "label": "شلالات",
    "query": "waterfalls"
  },
  {
    "kind": "image",
    "label": "غابات",
    "query": "forests"
  },
  {
    "kind": "image",
    "label": "صحارى",
    "query": "deserts"
  },
  {
    "kind": "image",
    "label": "غروب الشمس",
    "query": "sunset"
  },
  {
    "kind": "image",
    "label": "شروق الشمس",
    "query": "sunrise"
  },
  {
    "kind": "image",
    "label": "قمر",
    "query": "moon"
  },
  {
    "kind": "image",
    "label": "نجوم",
    "query": "stars"
  },
  {
    "kind": "image",
    "label": "كواكب",
    "query": "planets"
  },
  {
    "kind": "image",
    "label": "مدن قديمة",
    "query": "old cities"
  },
  {
    "kind": "image",
    "label": "مبان تاريخية",
    "query": "historic buildings"
  },
  {
    "kind": "image",
    "label": "زهور",
    "query": "flowers"
  },
  {
    "kind": "image",
    "label": "رسومات فنية",
    "query": "art drawings"
  },
  {
    "kind": "audio",
    "label": "مطر",
    "query": "rain ambience"
  },
  {
    "kind": "audio",
    "label": "بحر",
    "query": "ocean waves"
  },
  {
    "kind": "audio",
    "label": "رياح",
    "query": "wind ambience"
  },
  {
    "kind": "audio",
    "label": "رعد",
    "query": "thunder"
  },
  {
    "kind": "audio",
    "label": "عصافير",
    "query": "birdsong"
  },
  {
    "kind": "audio",
    "label": "نهر",
    "query": "river water"
  },
  {
    "kind": "audio",
    "label": "غابة",
    "query": "forest ambience"
  },
  {
    "kind": "audio",
    "label": "أمواج",
    "query": "waves"
  },
  {
    "kind": "audio",
    "label": "نار",
    "query": "fire crackling"
  },
  {
    "kind": "audio",
    "label": "خطوات",
    "query": "footsteps"
  },
  {
    "kind": "audio",
    "label": "جرس",
    "query": "bell"
  },
  {
    "kind": "audio",
    "label": "تصفيق",
    "query": "applause"
  },
  {
    "kind": "audio",
    "label": "ضحك",
    "query": "laughter"
  },
  {
    "kind": "audio",
    "label": "قطار",
    "query": "train sound"
  },
  {
    "kind": "audio",
    "label": "سيارة",
    "query": "car sound"
  },
  {
    "kind": "audio",
    "label": "بيانو",
    "query": "piano"
  },
  {
    "kind": "audio",
    "label": "غيتار",
    "query": "guitar"
  },
  {
    "kind": "audio",
    "label": "ألعاب فيديو",
    "query": "video game sound"
  },
  {
    "kind": "audio",
    "label": "جرس تنبيه",
    "query": "notification chime"
  },
  {
    "kind": "audio",
    "label": "صدى",
    "query": "echo sound"
  },
  {
    "kind": "video",
    "label": "مطر",
    "query": "rain"
  },
  {
    "kind": "video",
    "label": "بحر",
    "query": "sea"
  },
  {
    "kind": "video",
    "label": "جبال",
    "query": "mountains"
  },
  {
    "kind": "video",
    "label": "شلالات",
    "query": "waterfalls"
  },
  {
    "kind": "video",
    "label": "غابات",
    "query": "forest"
  },
  {
    "kind": "video",
    "label": "غروب",
    "query": "sunset"
  },
  {
    "kind": "video",
    "label": "شروق",
    "query": "sunrise"
  },
  {
    "kind": "video",
    "label": "طيور",
    "query": "birds"
  },
  {
    "kind": "video",
    "label": "قطط",
    "query": "cats"
  },
  {
    "kind": "video",
    "label": "كلاب",
    "query": "dogs"
  },
  {
    "kind": "video",
    "label": "فراشات",
    "query": "butterflies"
  },
  {
    "kind": "video",
    "label": "خيول",
    "query": "horses"
  },
  {
    "kind": "video",
    "label": "فضاء",
    "query": "space"
  },
  {
    "kind": "video",
    "label": "قمر",
    "query": "moon"
  },
  {
    "kind": "video",
    "label": "نجوم",
    "query": "stars"
  },
  {
    "kind": "video",
    "label": "مدن",
    "query": "cities"
  },
  {
    "kind": "video",
    "label": "قطارات",
    "query": "trains"
  },
  {
    "kind": "video",
    "label": "أنهار",
    "query": "rivers"
  },
  {
    "kind": "video",
    "label": "ثلوج",
    "query": "snow"
  },
  {
    "kind": "video",
    "label": "سحب",
    "query": "clouds"
  }
];
import { getDB, saveDB } from '../database/db.js';
import { aiCommand } from './ai.js';
import { mediaSearchCommand, cancelMediaSearch, downloadDirectMediaUrl, sendDirectMediaLink, downloadPlatformMedia, classifyPlatformMediaUrl, getMediaEngineStatus } from './mediaSearch.js';
import { searchYouTubeVideos, createYouTubeResultsSheet } from './youtubeSearch.js';
import { isDeveloper } from '../utils/permissions.js';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { isSafePublicAddress } from './mediaSearch.js';
import { normalizeSnapTubeQuality, getSnapTubeQualityProfile } from './snapTubeEngine.js';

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
 '.حزمة ملصقات متحركة','.حزمة ملصقات','.مكتبة وسائط','.بحث وسائط','.وسائط','.بحث ملصق','.ملصق بحث','.اغنيه','.أغنية','.اغنية','.اغاني','.أغاني','.بحث اغنية','.بحث أغنية',
 '.تحميل','.يوتيوب','.فيديو','.صوت','.بحث يوتيوب','.بحث فيديو','.بحث صوت',
 ...Object.keys(SON_AUDIO_PRESETS),
 '.تيك توك','.انستجرام','.فيسبوك','.تويتر','.اكس','.ساوند كلاود','.سبوتيفاي',
 '.صورة','.بحث صور','.ملف','.معلومات الرابط','.فحص الرابط','.جودة',
 '.جودة تلقائية','.حجم الملف','.إلغاء التحميل','.سجل التحميلات','.مصادر التحميل','.حالة_التحميل'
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
const pendingDownloadChoices = new Map();
const pendingDownloadUrls = new Map();
const DOWNLOAD_CHOICE_TTL = 3 * 60 * 1000;
const DOWNLOAD_URL_TTL = 90 * 1000;
const downloadChoiceKey = (sock, sender, jid) => String(sock.user?.id || process.env.INSTANCE_NUMBER || 'default') + ':' + String(sender) + ':' + String(jid);
function pruneDownloadChoices(now = Date.now()) {
 for (const [key, value] of pendingDownloadChoices) if (!value || value.expiresAt <= now) pendingDownloadChoices.delete(key);
 for (const [key, value] of pendingDownloadUrls) if (!value || value.expiresAt <= now) pendingDownloadUrls.delete(key);
 while (pendingDownloadChoices.size > 300) pendingDownloadChoices.delete(pendingDownloadChoices.keys().next().value);
 while (pendingDownloadUrls.size > 300) pendingDownloadUrls.delete(pendingDownloadUrls.keys().next().value);
}
// Only construct thumbnail URLs from validated YouTube video IDs.
export function youtubeRequestThumbnail(value) {
 try {
  const u = new URL(value);
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  let id;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(host)) {
   if (u.pathname === '/watch') id = u.searchParams.get('v');
   else if (/^\/(shorts|live|embed)\//.test(u.pathname)) id = u.pathname.split('/')[2];
  }
  return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : null;
 } catch { return null; }
}
export function isYouTubePageUrl(value) {
 try {
  const url = new URL(String(value || '').trim());
  return ['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be'].includes(url.hostname.toLowerCase()) && url.protocol === 'https:' && !url.username && !url.password && !url.port;
 } catch { return false; }
}
const choiceSignature = '_⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_';
async function sendNumberedChoice(sock, m, url, heading, options) {
 const caption = [heading, '', ...options, '', '✍️ أرسل رقم الاختيار في رسالة.', '', '⏳ الاختيار صالح لمدة 3 دقائق.', '', choiceSignature].join('\n');
 const thumbnail = youtubeRequestThumbnail(url);
 const content = thumbnail ? { image: { url: thumbnail }, caption } : { text: caption };
 await sock.sendMessage(m.key.remoteJid, content, { quoted: m });
 return true;
}
async function offerDirectDownloadChoices(sock, m, sender, url, expectedKind) {
 pruneDownloadChoices();
 const key = downloadChoiceKey(sock, sender, m.key.remoteJid);
 pendingDownloadChoices.set(key, { url, expectedKind, expiresAt: Date.now() + DOWNLOAD_CHOICE_TTL });
 return sendNumberedChoice(sock, m, url, '📥 *اختر طريقة الاستلام*', [
  '1️⃣ إرسال الملف نفسه على واتساب', '2️⃣ إرسال رابط الملف المباشر', '0️⃣ إلغاء العملية'
 ]);
}
async function offerSongFormatChoices(sock, m, sender, query) {
 pruneDownloadChoices();
 const key = downloadChoiceKey(sock, sender, m.key.remoteJid);
 pendingDownloadChoices.set(key, { mode: 'song', query, expiresAt: Date.now() + DOWNLOAD_CHOICE_TTL });
 return sendNumberedChoice(sock, m, query, '🎵 *اختر نوع الوسائط*', [
  '1️⃣ صوت', '2️⃣ فيديو', '0️⃣ إلغاء العملية'
 ]);
}
export async function handlePendingDownloadSelection(sock, m, rawText, sender) {
 const jid = m.key.remoteJid;
 const rawChoice = String(rawText || '').trim();
 const text = rawChoice.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
 pruneDownloadChoices();
 const key = downloadChoiceKey(sock, sender, jid);
 const pendingUrl = pendingDownloadUrls.get(key);
 if (pendingUrl && /^https:\/\//i.test(rawChoice)) {
  pendingDownloadUrls.delete(key);
  remember(getDB(), sender, pendingUrl.command, rawChoice);
  const platformInfo = classifyPlatformMediaUrl(rawChoice);
  if (platformInfo && platformInfo.platform !== 'spotify') return downloadPlatformMedia(sock, m, rawChoice, pendingUrl.kind, sender);
  return offerDirectDownloadChoices(sock, m, sender, rawChoice, pendingUrl.kind);
 }
 if (pendingUrl && rawChoice.startsWith('.')) pendingDownloadUrls.delete(key);
 if (!/^[012]$/.test(text)) return false;
 const pending = pendingDownloadChoices.get(key);
 if (!pending) return false;
 pendingDownloadChoices.delete(key);
 if (text === '0') {
  await sock.sendMessage(jid, { text: '⏹️ تم إلغاء الاختيار.' }, { quoted: m });
  return true;
 }
 if (pending.mode === 'song') return mediaSearchCommand(sock, m, (text === '1' ? '.صوت ' : '.فيديو ') + pending.query);
 if (pending.mode === 'platform') return downloadPlatformMedia(sock, m, pending.url, text === '1' ? 'video' : 'audio', sender);
 if (text === '1') return downloadDirectMediaUrl(sock, m, pending.url, pending.expectedKind);
 return sendDirectMediaLink(sock, m, pending.url, pending.expectedKind);
}
export async function sonDownloadCommand(sock,m,rawText){
 const jid=m.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.senderPn||m.key.participant||sock.user?.id||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const command=match(text);
 if(!command)return false;
 const args=text.slice(command.length).trim(),db=getDB(),replyText=body=>reply(sock,jid,m,body);
 if(command==='.حالة_التحميل'){
  if(!isDeveloper(sender)){await replyText('⛔ الأمر متاح للمطور فقط.');return true;}
  const engines=await getMediaEngineStatus();
  const lines=engines.map((engine,index)=>(index+1)+'. '+engine.name+' — '+(engine.available?'✅ '+engine.version:'❌ '+(engine.reason||'غير متاح'))+'\n   '+engine.role);
  const platforms=[
   'YouTube: yt-dlp — قد يرفض المصدر طلبات الاستضافة أحيانًا',
   'TikTok: yt-dlp',
   'Instagram: yt-dlp',
   'Facebook: yt-dlp',
   'X / Twitter: yt-dlp',
   'SoundCloud: yt-dlp',
   'Vimeo: yt-dlp',
   'Dailymotion: yt-dlp',
   'OK.ru: yt-dlp',
   'Youku: yt-dlp',
   'iQIYI: yt-dlp',
   'Sapo: yt-dlp'
  ];
  const statusMessage='🧰 *حالة محركات التحميل*\n\n'+lines.join('\n\n')+'\n\n🌐 *دعم المنصات*\n'+platforms.join('\n')+'\n\nYouTube له مسار مستقل يعتمد على yt-dlp فقط؛ أزلنا محركات Node.js القديمة وyoutube-dl من سلسلة المحاولات.\nFFmpeg مسؤول عن تحويل وتهيئة الملفات، ولا يحتاج حساب Google.\nإذا طلب YouTube تحققًا من المستخدم، فلن نحاول تجاوزه أو استخدام حسابات شخصية.\n\n'+choiceSignature;
  await replyText(statusMessage);
  return true;
 }
 if (['.تحميل', '.يوتيوب', '.صوت'].includes(command) && !args) {
  pendingDownloadUrls.set(downloadChoiceKey(sock, sender, jid), { command, kind: command === '.صوت' ? 'audio' : 'video', expiresAt: Date.now() + DOWNLOAD_URL_TTL });
  pruneDownloadChoices();
  await replyText('📎 أرسل رابط الفيديو أو الصوت في الرسالة التالية خلال 90 ثانية، أو أرسل الأمر والرابط معًا في رسالة واحدة.\nمثال: .تحميل https://youtu.be/...');
  return true;
 }
 const directUrlCommands=new Set([
  '.تحميل','.يوتيوب','.بحث يوتيوب','.فديو','.تيك توك','.انستجرام','.فيسبوك','.تويتر','.اكس','.ساوند كلاود','.سبوتيفاي',
  '.فيديو','.بحث فيديو','.صوت','.بحث صوت','.صورة','.بحث صور',
  '.اغنيه','.أغنية','.اغنية','.اغاني','.أغاني','.بحث اغنية','.بحث أغنية'
 ]);
 const directExpectedKind={
  '.تحميل':'video','.فيديو':'video','.فديو':'video','.بحث فيديو':'video',
  '.صوت':'audio','.بحث صوت':'audio',
  '.صورة':'image','.بحث صور':'image',
  '.اغنيه':'audio','.أغنية':'audio','.اغنية':'audio','.اغاني':'audio','.أغاني':'audio','.بحث اغنية':'audio','.بحث أغنية':'audio'
 };
 if(command==='.بحث يوتيوب'){
  const previous=db.youtubeSearches?.[jid]?.items;
  let items;
  let heading;
  if(args){
   if(args.length>120){await replyText('⚠️ اجعل عبارة البحث أقل من 120 حرفًا.');return true;}
   await replyText('🔎 جاري البحث في YouTube عن: '+args+' — أول 40 نتيجة متاحة.');
   try{
    items=await searchYouTubeVideos(args,40);
    if(!items.length){await replyText('لم تظهر نتائج فيديو عامة لهذا البحث. جرّب عبارة أخرى.');return true;}
    db.youtubeSearches||={};
    db.youtubeSearches[jid]={updatedAt:Date.now(),query:args,items:items.slice(0,40)};
    saveDB(db);
    heading='🔎 نتائج YouTube لعبارة: '+args;
   }catch(error){
    console.warn('[SON YOUTUBE SEARCH]',error?.message||error);
    const message=String(error?.message||'');
    await replyText(/YOUTUBE_SEARCH_RESTRICTED|SEARCH_NOT_AVAILABLE_FOR_THIS_QUERY/.test(message)
     ? '⛔ لا يمكن تنفيذ البحث بهذه العبارة.'
     : /ENOENT/.test(message) ? '⚠️ محرك yt-dlp غير متاح على الاستضافة حاليًا.'
     : '⚠️ تعذر جلب نتائج YouTube الآن. قد يكون محرك البحث غير متاح أو طلب YouTube التحقق؛ لن نحاول تجاوز التحقق.');
    return true;
   }
  }else{
   items=Array.isArray(previous)?previous.slice(0,40):[];
   if(!items.length){await replyText('📺 لا توجد نتائج محفوظة ظهرت للبوت بعد. ابدأ بكتابة: .بحث يوتيوب اسم الفيديو\nبعد أول بحث، سيعرض الأمر بدون كلمات آخر 40 فيديو ظهرت في نتائج البحث السابقة داخل هذه المحادثة.');return true;}
   heading='📺 آخر 40 فيديو ظهرت في نتائج بحث البوت';
  }
  const sheet=await createYouTubeResultsSheet(items).catch(error=>{console.warn('[SON YOUTUBE THUMBNAILS]',error?.message||error);return null;});
  if(sheet) await sock.sendMessage(jid,{image:sheet,caption:heading+'\n🖼️ معاينة مصغرة للنتائج 1–'+items.length},{quoted:m});
  else await replyText(heading+'\nتعذر تجهيز لوحة الصور؛ ستظهر قائمة النتائج نصيًا.');
  const lines=items.map((item,index)=>{
   const details=[];
   if(item.channel)details.push('القناة: '+item.channel);
   if(item.duration)details.push('المدة: '+item.duration);
   if(item.uploadDate)details.push('النشر: '+item.uploadDate);
   if(item.viewCount)details.push('المشاهدات: '+item.viewCount.toLocaleString('en-US'));
   return (index+1)+'. '+item.title+(details.length?'\n   '+details.join(' • '):'');
  });
  for(let offset=0;offset<lines.length;offset+=10){
   await sock.sendMessage(jid,{text:lines.slice(offset,offset+10).join('\n\n')+'\n\n📥 للتنزيل: .يوتيوب رقم الفيديو'},{quoted:m});
  }
  return true;
 }
 if(command==='.يوتيوب' && isYouTubePageUrl(args)){
  remember(db,sender,command,args);
  return downloadPlatformMedia(sock, m, args, 'video', sender);
 }
 if(directUrlCommands.has(command)&&/^https?:\/\//i.test(args)){
  remember(db,sender,command,args);
  const platformInfo = classifyPlatformMediaUrl(args);
  if (platformInfo) {
   if (platformInfo.platform === 'spotify') {
    await replyText('ℹ️ رابط Spotify للبحث عن معلومات المقطع فقط؛ لا أوفر استخراج ملفات من خدمة بث محمية.');
    return true;
   }
   const expected = directExpectedKind[command] || (command === '.يوتيوب' || command === '.تحميل' ? 'any' : command === '.ساوند كلاود' ? 'audio' : 'video');
   if (expected === 'any') {
    pruneDownloadChoices();
    pendingDownloadChoices.set(downloadChoiceKey(sock, sender, jid), { mode: 'platform', url: args, platform: platformInfo.platform, expiresAt: Date.now() + DOWNLOAD_CHOICE_TTL });
    return sendNumberedChoice(sock, m, args, '📥 *اختار نوع التحميل*', ['1️⃣ فيديو MP4', '2️⃣ صوت MP3', '0️⃣ إلغاء العملية']);
   }
   return downloadPlatformMedia(sock, m, args, expected, sender);
  }
  return offerDirectDownloadChoices(sock,m,sender,args,directExpectedKind[command]||'any');
 }
 if((command==='.يوتيوب'||command==='.تحميل') && /^\d+$/.test(args)){
  const selected=Number(args);
  const items=db.youtubeSearches?.[jid]?.items||[];
  const item=items[selected-1];
  if(!item){await replyText('⚠️ رقم الفيديو غير موجود في آخر نتائج البحث. اكتب .بحث يوتيوب لعرض النتائج المحفوظة.');return true;}
  return downloadPlatformMedia(sock,m,'https://www.youtube.com/watch?v='+item.id,'video',sender);
 }
 if(command==='.وسائط'){
  if(!args){await replyText('📎 حدد نوع الوسائط: .وسائط صورة وصف البحث، أو .وسائط صوت وصف البحث، أو .وسائط فيديو وصف البحث.');return true;}
  return mediaSearchCommand(sock,m,'.وسائط '+args);
 }
 if(command==='.مكتبة وسائط'||command==='.بحث وسائط'){
  if(!args){
   const labels={image:'🖼️ صور',audio:'🎵 أصوات',video:'🎬 فيديوهات'};
   const lines=['🌌 SON BOT — مكتبة الوسائط',''];
   SON_MEDIA_LIBRARY.forEach((item,i)=>lines.push((i+1)+'. '+labels[item.kind]+' — '+item.label));
   lines.push('','اكتب .مكتبة وسائط 1 لإحضار الاختيار الأول.','للبحث الحر: .وسائط صورة وصف البحث');
   await replyText(lines.join('\n'));return true;
  }
  if(!/^\d+$/.test(args)){await replyText('اكتب رقم الاختيار من 1 إلى '+SON_MEDIA_LIBRARY.length+'.');return true;}
  const item=SON_MEDIA_LIBRARY[Number(args)-1];
  if(!item){await replyText('رقم غير صحيح. اكتب .مكتبة وسائط');return true;}
  const kind={image:'صورة',audio:'صوت',video:'فيديو'}[item.kind];
  return mediaSearchCommand(sock,m,'.وسائط '+kind+' '+item.query);
 }

 if(command==='.تحميل'){
  await replyText('📥 تحميل وبحث الوسائط في SON BOT\n• بحث وسائط مرخّصة: .فيديو أو .صوت أو .صورة مع وصف البحث.\n• رابط فيديو من أي مصدر مدعوم: .تحميل https://... لتنزيله وإرساله كفيديو داخل واتساب مباشرةً؛ للصوت استخدم .صوت https://... وللصورة .صورة https://....\n• YouTube: أرسل .يوتيوب ثم رابط الفيديو لتنزيله وإرساله كفيديو MP4 داخل واتساب؛ وللصوت استخدم .صوت ثم الرابط. يعتمد التنزيل على إتاحة الفيديو للعامة وقد لا يتاح لكل فيديو.\n• مصادر أخرى: .تيك توك، .انستجرام، .فيسبوك، .اكس، .ساوند كلاود، وروابط Vimeo وDailymotion وOK.ru وYouku وiQIYI وSapo العامة عبر yt-dlp؛ Spotify للمعلومات فقط.\n• فحص الروابط والملفات: .معلومات الرابط، .فحص الرابط، .ملف، .حجم الملف.\n• جودة الفيديو: .جودة تلقائية أو .جودة 360p أو .جودة 720p أو .جودة 1080p.\nيتم رفض صفحات الويب غير المباشرة، ولا يتم استخدام تسجيل دخول أو تجاوز DRM أو تنزيل محتوى لا تملك حق استخدامه.');
  return true;
 }
 if(command==='.مصادر التحميل'){
  await replyText('🌐 مصادر SON BOT الحالية\n• Wikimedia Commons — صور وصوت وفيديو بترخيص معلن.\n• Openverse — صور وصوت بترخيص مفتوح.\n• Internet Archive — فيديوهات عامة أو مرخّصة.\n• بحث الويب — معلومات وروابط عامة لمنصات YouTube وTikTok وInstagram وFacebook وX وSoundCloud وSpotify وVimeo وDailymotion وOK.ru وYouku وiQIYI وSapo.\nلا يتم تجاوز قيود المنصات أو حقوق الوصول.');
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
   const normalized=normalizeSnapTubeQuality(args);
   if(!normalized){
    await replyText('⚙️ الجودة المتاحة: تلقائي، منخفضة، متوسطة، عالية، أو 144p و240p و360p و480p و720p و1080p و1440p و2160p.');return true;
   }
   db.users[sender]||={jid:sender,nickname:'عضو جديد'};db.users[sender].downloadQuality=normalized;saveDB(db);
  }
  const current=getSnapTubeQualityProfile(db.users?.[sender]?.downloadQuality||'auto');
  await replyText('⚙️ جودة التحميل الحالية: '+current.label+'\n\nلتغيير الجودة اكتب مثلًا: .جودة 720p أو .جودة تلقائية.\nملاحظة: الجودة الفعلية تعتمد على ما يوفره الفيديو والمصدر وحجم الملف المسموح.');
  return true;
 }
 if(command==='.إلغاء التحميل'){
  const pendingKey = downloadChoiceKey(sock, sender, jid);
  const pendingCancelled = pendingDownloadChoices.delete(pendingKey) || pendingDownloadUrls.delete(pendingKey);
  const activeCancelled = cancelMediaSearch(jid);
  if(activeCancelled || pendingCancelled) await replyText('⏹️ تم إلغاء الاختيار أو إرسال طلب إيقاف التحميل الجاري.');
  else await replyText('ℹ️ لا توجد عملية بحث أو اختيار تحميل نشط في هذه المحادثة.');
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
  '.يوتيوب':'YouTube','.تيك توك':'TikTok',
  '.انستجرام':'Instagram','.فيسبوك':'Facebook','.تويتر':'X','.اكس':'X',
  '.ساوند كلاود':'SoundCloud','.سبوتيفاي':'Spotify'
 };
 if(platform[command]){
  if(!args){await replyText('🔎 اكتب اسم المقطع أو رابطًا بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return aiCommand(sock,m,'.بحث ويب ابحث عن '+platform[command]+' '+args+' وقدّم معلومات موجزة ومصادر عامة متاحة دون ادعاء تنزيل ملف غير متاح.');
 }
 if(command==='.حزمة ملصقات متحركة'||command==='.حزمة ملصقات'){
  if(!args){await replyText('🌀 اكتب العدد من 1 لـ 60 وبعده اسم الحزمة، زي: '+command+' 60 ناروتو');return true;}
  return mediaSearchCommand(sock,m,(command==='.حزمة ملصقات متحركة'?'.وسائط متحركة ':'.وسائط حزمة ')+args);
 }
 if(command==='.بحث ملصق'||command==='.ملصق بحث'){
  if(!args){await replyText('اكتب .بحث ملصق اسم الشخصية أو وصف الصورة');return true;}
  return mediaSearchCommand(sock,m,'.وسائط ملصق '+args);
 }
 if(['.اغنيه','.أغنية','.اغنية','.اغاني','.أغاني','.بحث اغنية','.بحث أغنية'].includes(command)){
  if(!args){await replyText('🎵 اكتب اسم المقطع بعد الأمر. مثال: .اغنيه مؤثرات طبيعة');return true;}
  remember(db,sender,command,args);
  return offerSongFormatChoices(sock,m,sender,args);
 }
 if(command==='.صورة'||command==='.بحث صور'){
  if(!args){await replyText('🖼️ اكتب وصف الصورة بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.وسائط صورة '+args);
 }
 if(command==='.فيديو'||command==='.فديو'||command==='.بحث فيديو'){
  if(!args){await replyText('🎞️ اكتب وصف الفيديو بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.فيديو '+args);
 }
 if(SON_AUDIO_PRESETS[command]){
  const query=[SON_AUDIO_PRESETS[command],args].filter(Boolean).join(' ');
  remember(db,sender,command,query);
  return mediaSearchCommand(sock,m,'.صوت '+query);
 }
 if(command==='.صوت'||command==='.بحث صوت'){
  if(!args){await replyText('🎵 اكتب وصف الصوت بعد الأمر.');return true;}
  remember(db,sender,command,args);
  return mediaSearchCommand(sock,m,'.صوت '+args);
 }
 return false;
}
