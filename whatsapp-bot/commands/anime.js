import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { getDB, saveDB } from '../database/db.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';
import { isDeveloper } from '../utils/permissions.js';
import { addSharedAnime, addSharedAnimeEpisode, addSharedAnimeSection, normalizeSharedAnimeLibrary, projectSharedAnimeLibrary } from '../system/sharedAnimeLibrary.js';
import { aiCommand } from '../system/ai.js';

const sharedDataRoot = process.env.WABAM_DATA_DIR || process.env.DATA_DIR || path.resolve(process.cwd(), 'data');
const libraryFile = path.resolve(process.env.ANIME_LIBRARY_FILE || path.join(sharedDataRoot, 'shared', 'anime-library.json'));
const animeUploadDir = path.resolve(path.dirname(path.dirname(libraryFile)), 'anime-uploads');
const selections = new Map();
const animePublisherSessions = new Map();
function animeSenderId(message) {
  const jid = String(message?.key?.remoteJid || '');
  const group = jid.endsWith('@g.us');
  const candidates = group
    ? [message?.key?.participantPn, message?.key?.participantAlt, message?.key?.senderPn, message?.key?.participant]
    : [message?.key?.remoteJidAlt, message?.key?.senderPn, message?.key?.participantPn, message?.key?.participantAlt, message?.key?.participant, jid];
  return candidates.find(value => typeof value === 'string' && value.trim()) || jid;
}

const telegramSettingsFile = path.resolve(sharedDataRoot, 'shared', 'telegram-settings.json');
function readAnimePublisherPassword() {
  try { const settings = JSON.parse(fs.readFileSync(telegramSettingsFile, 'utf8')); return String(settings.animePassword || ''); }
  catch { return ''; }
}
function hasAnimePublisherSession(sender) {
  const expiresAt = animePublisherSessions.get(String(sender)) || 0;
  if (expiresAt <= Date.now()) { animePublisherSessions.delete(String(sender)); return false; }
  return true;
}
const parsePair = value => String(value || '').split('|').map(x => x.trim());
const readSharedLibrary = () => {
  try {
    const data = JSON.parse(fs.readFileSync(libraryFile, 'utf8'));
    const library = normalizeSharedAnimeLibrary(data);
    if (library.sections.length || !Object.keys(getDB().anime || {}).length) return library;
    return normalizeSharedAnimeLibrary(getDB().anime);
  } catch (error) {
    if (error.code === 'ENOENT') return normalizeSharedAnimeLibrary(getDB().anime || {});
    throw new Error('تعذر قراءة مكتبة الأنمي المشتركة، ولم يتم تعديلها لتجنب فقد البيانات.');
  }
};
const writeSharedLibrary = data => {
  fs.mkdirSync(path.dirname(libraryFile), { recursive: true });
  try { fs.copyFileSync(libraryFile, libraryFile + '.bak'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temp = libraryFile + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(normalizeSharedAnimeLibrary(data), null, 2), { mode: 0o600 });
  fs.renameSync(temp, libraryFile);
};
const getTargetLibrary = () => {
  const shared = readSharedLibrary();
  const projected = projectSharedAnimeLibrary(shared);
  return Object.keys(projected).length ? projected : getDB().anime;
};
function findAnime(query, library = getTargetLibrary()) {
  const wanted = String(query || '').trim().toLocaleLowerCase('ar');
  const entries = Object.entries(library || {});
  return entries.find(([name]) => name.toLocaleLowerCase('ar') === wanted) ||
    entries.find(([name]) => name.toLocaleLowerCase('ar').includes(wanted));
}
function episodeCount(anime) {
  return Object.values(anime?.sections || {}).reduce((sum, section) => sum + getEpisodes(section).length, 0);
}
function getEpisodeRecord(anime, section, episodeNo) {
  const record = anime?.sections?.[section];
  if (!record) return null;
  return getEpisodes(record).find(item => String(typeof item === 'string' ? path.parse(item).name : item.number) === String(episodeNo));
}
function getEpisodes(section) {
  if (Array.isArray(section)) return section;
  return Array.isArray(section?.episodes) ? section.episodes : [];
}
async function downloadTelegramFile(fileId) {
  const token = process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('رمز بوت التليجرام غير مضبوط في الاستضافة.');
  const infoResponse = await fetch('https://api.telegram.org/bot' + token + '/getFile?file_id=' + encodeURIComponent(fileId));
  const info = await infoResponse.json();
  if (!infoResponse.ok || !info.ok || !info.result?.file_path) throw new Error('تعذر الحصول على ملف الوسائط من التليجرام.');
  const fileResponse = await fetch('https://api.telegram.org/file/bot' + token + '/' + info.result.file_path);
  if (!fileResponse.ok) throw new Error('تعذر تنزيل ملف الوسائط.');
  return Buffer.from(await fileResponse.arrayBuffer());
}
async function sendTelegramMediaToWhatsApp(sock, jid, media, caption) {
  const buffer = await downloadTelegramFile(media.fileId);
  if (media.type === 'photo') return sock.sendMessage(jid, { image: buffer, caption });
  if (media.type === 'video') return sock.sendMessage(jid, { video: buffer, caption });
  if (media.type === 'animation') return sock.sendMessage(jid, { video: buffer, gifPlayback: true, caption });
  if (media.type === 'audio') return sock.sendMessage(jid, { audio: buffer, mimetype: media.mimeType || 'audio/mpeg' });
  if (media.type === 'voice') return sock.sendMessage(jid, { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
  return sock.sendMessage(jid, { document: buffer, fileName: media.fileName || 'anime-media', mimetype: media.mimeType || 'application/octet-stream', caption });
}
async function sendLibraryCover(sock, jid, media, caption) {
  if (media?.fileId) {
    await sendTelegramMediaToWhatsApp(sock, jid, media, caption);
    return true;
  }
  if (media?.url || media?.imageUrl) {
    const base = String(process.env.GAMES_APP_URL || process.env.PUBLIC_APP_URL || '').trim();
    const url = new URL(media.url || media.imageUrl, base || 'https://son.fadehost.app');
    await sock.sendMessage(jid, { image: { url: url.href }, caption });
    return true;
  }
  return false;
}


async function sendEpisode(sock, jid, anime, section, episode) {
  const caption = '🖥️ الأنمي: ' + anime + '\n📁 القسم: ' + section + '\n🎬 الحلقة: ' + episode.number + (episode.title ? ' — ' + episode.title : '');
  const languages = episode.languages || { original: { url: episode.url, qualities: episode.qualities || {} } };
  const lines = [caption];
  const base = process.env.GAMES_APP_URL || 'https://son.fadehost.app';
  for (const [key, label] of [['original', '🌍 النسخة الأصلية'], ['dubbed', '🎙️ الدبلجة'], ['english', '🇬🇧 النسخة الإنجليزية'], ['arabic', '🇪🇬 النسخة العربية القديمة']]) {
    const version = languages[key];
    if (!version) continue;
    const links = [];
    if (version.url) {
      const url = String(version.url).startsWith('/') ? new URL(version.url, base).href : version.url;
      links.push('رابط الحلقة: ' + url);
    }
    for (const quality of ['240p','360p','480p','720p','1080p']) {
      const value = version.qualities?.[quality];
      if (value) {
        const url = String(value).startsWith('/') ? new URL(value, base).href : value;
        links.push(quality + ': ' + url);
      }
    }
    if (links.length) lines.push('', label, ...links);
  }
  if (lines.length === 1) return false;
  await sock.sendMessage(jid, { text: lines.join('\n') });
  return true;
}

const publisherMenu = '📤 إدارة رفع الأنمي\n1. رفع حلقات\n2. عرض الأنميات\nأرسل الرقم أو إلغاء.';
const qualityList = ['240p','360p','480p','720p','1080p'];
async function publisherChoices(sock, jid, title, choices) {
  if (!choices.length) return sock.sendMessage(jid, { text: title + '\nلا توجد خيارات متاحة.' });
  try {
    for (let offset = 0; offset < choices.length; offset += 10) {
      const rows = choices.slice(offset, offset + 10).map((label, i) => ({
        title: String(offset + i + 1) + '. ' + String(label).slice(0, 20),
        rowId: String(offset + i + 1)
      }));
      await sock.sendMessage(jid, {
        text: title + (choices.length > 10 ? ' — ' + (offset + 1) + '–' + (offset + rows.length) : ''),
        buttonText: 'اختيار', sections: [{ title: 'الخيارات', rows }]
      });
    }
    return;
  } catch (error) { console.warn('Anime list fallback:', error?.message || error); }
  const fallback = title + '\n' + choices.map((label, i) => (i + 1) + '. ' + label).join('\n') + '\nأرسل الرقم للاختيار.';
  return sock.sendMessage(jid, { text: fallback });
}
async function startPublisher(sock, jid, sender) {
  const key = jid + ':' + sender;
  const names = Object.keys(getTargetLibrary() || {});
  if (!names.length) {
    selections.delete(key);
    await sock.sendMessage(jid, { text: '📁 مكتبة الأنمي فارغة. أضف أنمي أولًا من لوحة الإدارة.' });
    return;
  }
  selections.set(key, { step: 'publisher-anime', names });
  await publisherChoices(sock, jid, '📤 رفع الحلقات — اختر الأنمي', names);
}
export async function animeCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = animeSenderId(m);
  const parts = text.trim().split(/\s+/), cmd = parts[0], db = getDB();
  const trimmed = text.trim();
  const extended = [
    '.بحث انمي','.معلومات انمي','.قائمة الانمي','.أقسام الانمي','.مواسم','.أفلام الانمي',
    '.اختيار حلقة','.جودات الحلقة','.رابط الحلقة','.بحث شخصية','.معلومات شخصية',
    '.أفضل انمي','.أنميات جديدة','.أنمي عشوائي','.تقييم انمي','.تقييماتي',
    '.مفضلة الانمي','.إضافة للمفضلة','.حذف من المفضلة','.تقدم المشاهدة',
    '.استكمال المشاهدة','.معلومات الحلقة','.طلب انمي'
  ].find(command => trimmed === command || trimmed.startsWith(command + ' '));
  if (extended) {
    const query = trimmed.slice(extended.length).trim();
    const library = getTargetLibrary();
    const names = Object.keys(library || {});
    const user = db.users?.[sender] || {};
    const reply = body => sock.sendMessage(jid, { text: body }, { quoted: m });
    if (extended === '.بحث شخصية' || extended === '.معلومات شخصية') {
      if (!query) { await reply('🔎 اكتب اسم الشخصية والأنمي.'); return true; }
      return aiCommand(sock, m, '.بحث ويب معلومات موثوقة عن شخصية الأنمي ' + query);
    }
    if (extended === '.بحث انمي') {
      if (!query) { await reply('🔎 اكتب اسم الأنمي بعد الأمر.'); return true; }
      const matches = names.filter(name => name.toLocaleLowerCase('ar').includes(query.toLocaleLowerCase('ar'))).slice(0,20);
      await reply(matches.length ? '🔎 نتائج البحث في مكتبة SON BOT:\n' + matches.map((name,i)=>(i+1)+'. '+name).join('\n') : 'لم أجد أنمي بهذا الاسم داخل المكتبة الحالية.');
      return true;
    }
    if (extended === '.قائمة الانمي') return animeCommand(sock, m, '.انمي');
    if (extended === '.معلومات انمي' || extended === '.أقسام الانمي' || extended === '.مواسم' || extended === '.أفلام الانمي') {
      if (!query) { await reply('✏️ اكتب اسم الأنمي بعد الأمر.'); return true; }
      const found = findAnime(query, library);
      if (!found) { await reply('⚠️ اكتب اسم أنمي موجود في المكتبة. استخدم .قائمة الانمي أو .بحث انمي.'); return true; }
      const [name, record] = found;
      const sections = Object.entries(record.sections || {});
      if (extended === '.أفلام الانمي') {
        const films = sections.filter(([section]) => /فيلم|أفلام|movie|film/i.test(section));
        await reply(films.length ? '🎞️ أفلام '+name+'\n'+films.map(([section,item])=>'• '+section+' — '+getEpisodes(item).length+' عنصر').join('\n') : 'لا توجد أقسام أفلام مسجلة لهذا الأنمي في المكتبة.');
        return true;
      }
      if (extended === '.أقسام الانمي' || extended === '.مواسم') {
        await reply('📁 أقسام '+name+'\n'+(sections.length?sections.map(([section,item],i)=>(i+1)+'. '+section+' — '+getEpisodes(item).length+' حلقة').join('\n'):'لا توجد أقسام مسجلة.'));
        return true;
      }
      await reply('🎌 معلومات الأنمي: '+name+'\n📁 الأقسام: '+sections.length+'\n🎬 الحلقات المسجلة: '+episodeCount(record)+'\n🖼️ صورة الغلاف: '+(record.imageUrl?'متاحة':'غير متاحة')+'\nاستخدم .أقسام الانمي '+name+' لعرض الأقسام.');
      return true;
    }
    if (extended === '.أفضل انمي') {
      const top = names.map(name=>({name,count:episodeCount(library[name])})).sort((a,b)=>b.count-a.count).slice(0,10);
      await reply('🏆 أكثر الأنميات اكتمالًا في مكتبة SON BOT:\n'+(top.length?top.map((item,i)=>(i+1)+'. '+item.name+' — '+item.count+' حلقة').join('\n'):'المكتبة فارغة.'));
      return true;
    }
    if (extended === '.أنميات جديدة') {
      const recent = names.map(name=>({name,createdAt:Number(library[name]?.createdAt||0)})).filter(item=>item.createdAt>0).sort((a,b)=>b.createdAt-a.createdAt).slice(0,10);
      await reply('🆕 آخر الأنميات المضافة للمكتبة:\n'+(recent.length?recent.map((item,i)=>(i+1)+'. '+item.name+' — '+new Date(item.createdAt).toLocaleDateString('ar-EG')).join('\n'):'لا توجد تواريخ إضافة محفوظة للأنميات الحالية بعد. الأنميات الجديدة التي ستضاف من الآن ستظهر هنا.'));
      return true;
    }
    if (extended === '.أنمي عشوائي') {
      if (!names.length) { await reply('المكتبة فارغة حاليًا.'); return true; }
      const name=names[Math.floor(Math.random()*names.length)];
      const sections=Object.keys(library[name]?.sections||{});
      await reply('🎲 اقتراح أنمي عشوائي: '+name+'\nالأقسام: '+(sections.join('، ')||'لا توجد أقسام مسجلة.'));
      return true;
    }
    if (extended === '.تقييم انمي') {
      const [rawName,rawRating]=query.split('|').map(value=>value.trim());
      const found=findAnime(rawName,library);
      const rating=Number(rawRating);
      if(!found||!Number.isInteger(rating)||rating<1||rating>10){await reply('⭐ الصيغة: .تقييم انمي اسم الأنمي|التقييم من 1 إلى 10');return true;}
      db.users[sender] ||= {jid:sender,nickname:'عضو جديد'};
      db.users[sender].animeRatings ||= {};
      db.users[sender].animeRatings[found[0]]={rating,at:Date.now()};
      saveDB(db);
      await reply('✅ تم حفظ تقييمك لـ '+found[0]+': '+rating+'/10.');
      return true;
    }
    if (extended === '.تقييماتي') {
      const ratings=Object.entries(user.animeRatings||{});
      await reply('⭐ تقييماتك:\n'+(ratings.length?ratings.map(([name,value])=>'• '+name+' — '+value.rating+'/10').join('\n'):'لم تسجل أي تقييمات بعد.'));
      return true;
    }
    if (extended === '.مفضلة الانمي') {
      const favorites=Array.isArray(user.animeFavorites)?user.animeFavorites:[];
      await reply('💖 قائمة الأنمي المفضلة:\n'+(favorites.length?favorites.map((name,i)=>(i+1)+'. '+name).join('\n'):'لا توجد أنميات في المفضلة.'));
      return true;
    }
    if (extended === '.إضافة للمفضلة' || extended === '.حذف من المفضلة') {
      const found=findAnime(query,library);
      if(!found){await reply('⚠️ اكتب اسم أنمي موجود في المكتبة.');return true;}
      db.users[sender] ||= {jid:sender,nickname:'عضو جديد'};
      db.users[sender].animeFavorites=Array.isArray(db.users[sender].animeFavorites)?db.users[sender].animeFavorites:[];
      const favorites=db.users[sender].animeFavorites;
      if(extended === '.إضافة للمفضلة'){
        if(!favorites.includes(found[0]))favorites.push(found[0]);
        await reply('💖 تمت إضافة '+found[0]+' إلى المفضلة.');
      }else{
        db.users[sender].animeFavorites=favorites.filter(name=>name!==found[0]);
        await reply('🗑️ تم حذف '+found[0]+' من المفضلة.');
      }
      saveDB(db);return true;
    }
    if (extended === '.تقدم المشاهدة' || extended === '.استكمال المشاهدة') {
      db.users[sender] ||= {jid:sender,nickname:'عضو جديد'};
      db.users[sender].animeProgress ||= {};
      if(extended === '.استكمال المشاهدة'||!query){
        const entries=Object.entries(db.users[sender].animeProgress);
        await reply('📺 تقدم المشاهدة:\n'+(entries.length?entries.map(([key,value])=>'• '+key+' — الحلقة '+value.episode).join('\n'):'لا يوجد تقدم مشاهدة محفوظ.'));
        return true;
      }
      const [animeName,section,episode]=query.split('|').map(value=>value.trim());
      const found=findAnime(animeName,library);
      if(!found||!section||!episode||!getEpisodeRecord(found[1],section,episode)){await reply('📌 الصيغة: .تقدم المشاهدة اسم الأنمي|اسم القسم|رقم الحلقة');return true;}
      db.users[sender].animeProgress[found[0]+'|'+section]={episode,at:Date.now()};
      saveDB(db);await reply('✅ تم حفظ تقدم المشاهدة: '+found[0]+' — '+section+' — الحلقة '+episode+'.');return true;
    }
    if (extended === '.طلب انمي') {
      if(!query){await reply('✏️ اكتب اسم الأنمي الذي تريد إضافته.');return true;}
      db.animeRequests ||= [];
      db.animeRequests.push({name:query.slice(0,100),requester:sender,group:jid,at:Date.now(),status:'pending'});
      if(db.animeRequests.length>1000)db.animeRequests=db.animeRequests.slice(-1000);
      saveDB(db);await reply('📩 تم تسجيل طلب إضافة الأنمي: '+query.slice(0,100)+'.');return true;
    }
    if (extended === '.اختيار حلقة') return animeCommand(sock,m,'.حلقه '+query);
    if (extended === '.جودات الحلقة' || extended === '.رابط الحلقة' || extended === '.معلومات الحلقة') {
      const [animeName,section,episodeNo]=query.split('|').map(value=>value.trim());
      const found=findAnime(animeName,library);
      const episode=found&&getEpisodeRecord(found[1],section,episodeNo);
      if(!episode){await reply('❌ الصيغة: '+extended+' اسم الأنمي|اسم القسم|رقم الحلقة');return true;}
      const item=typeof episode==='string'?{number:episodeNo,file:episode}:episode;
      if(extended==='.معلومات الحلقة'){
        await reply('🎬 الحلقة '+episodeNo+'\nالأنمي: '+found[0]+'\nالقسم: '+section+'\nالعنوان: '+(item.title||'غير محدد')+'\nاللغات: '+Object.keys(item.languages||{}).join('، ')+'\nالجودات: '+[...new Set([...Object.values(item.languages||{}).flatMap(v=>Object.keys(v.qualities||{})),...Object.keys(item.qualities||{})])].join('، '));
      }else if(extended==='.جودات الحلقة'){
        const qualities=[...new Set([...Object.values(item.languages||{}).flatMap(v=>Object.keys(v.qualities||{})),...Object.keys(item.qualities||{})])];
        await reply('🎞️ الجودات المتاحة للحلقة '+episodeNo+':\n'+(qualities.join('، ')||'لم يتم تسجيل جودات منفصلة.'));
      }else{
        const sent=await sendEpisode(sock,jid,found[0],section,item);
        if(!sent)await reply('❌ لا يوجد رابط مباشر مسجل لهذه الحلقة.');
      }
      return true;
    }
  }
  if (cmd === '.انمي' && parts[1] === 'ن') {
    if (jid.endsWith('@g.us')) { await sock.sendMessage(jid, { text: '🔐 أرسل .انمي ن في الخاص حتى لا تظهر كلمة السر داخل المجموعة.' }, { quoted: m }); return true; }
    if (isDeveloper(sender)) {
      selections.delete(jid + ':' + sender);
      animePublisherSessions.set(String(sender), Date.now() + 30 * 60 * 1000);
      await startPublisher(sock, jid, sender);
      return true;
    }
    selections.set(jid + ':' + sender, { step: 'anime-publisher-password' });
    await sock.sendMessage(jid, { text: '🔐 اكتب كلمة سر نشر الأنمي التي أنشأتها من لوحة تليجرام. أرسل إلغاء لإلغاء العملية.' }, { quoted: m });
    return true;
  }
  if (cmd === '.انمي') {
    const names = Object.keys(getTargetLibrary());
    if (!names.length) {
      await sock.sendMessage(jid, { text: '🖥️ مكتبة الأنمي فارغة حاليًا. يمكن للمطور إضافة الأنميات من لوحة إدارة التليجرام.' });
      return true;
    }
    selections.set(jid + ':' + sender, { step: 'anime', animeNames: names });
    await publisherChoices(sock, jid, '🎌 مكتبة الأنمي — اختر الأنمي', names);
    return true;
  }
  if (cmd === '.حلقات' || cmd === '.حلقه') {
    const [anime, section, episodeNo] = parsePair(parts.slice(1).join(' '));
    const sectionRecord = getTargetLibrary()[anime]?.sections?.[section] ?? db.anime[anime]?.sections?.[section];
    if (!sectionRecord) {
      await sock.sendMessage(jid, { text: '❌ الأنمي أو القسم غير موجود. الصيغة: .حلقات اسم الأنمي|اسم القسم' });
      return true;
    }
    const episodes = getEpisodes(sectionRecord);
    if (cmd === '.حلقات') {
      const list = episodes.map(e => typeof e === 'string' ? path.basename(e) : '🎬 الحلقة ' + e.number).join('\n');
      const caption = list
        ? ['قائمة الحلقات', 'الأنمي: ' + anime, 'القسم: ' + section, ...list.split('\n'), '', 'لاختيار حلقة أرسل: .حلقه ' + anime + '|' + section + '|رقم الحلقة'].join('\n')
        : 'قائمة الحلقات\nالأنمي: ' + anime + '\nالقسم: ' + section + '\nلا توجد حلقات مضافة لهذا القسم.';
      await sock.sendMessage(jid, { text: caption });
      return true;
    }
    const item = episodes.find(e => String(typeof e === 'string' ? path.parse(e).name : e.number) === String(episodeNo));
    if (!episodeNo || !item) {
      await sock.sendMessage(jid, { text: '❌ الحلقة غير موجودة. استخدم: .حلقه الأنمي|القسم|رقم الحلقة' });
      return true;
    }
    const sent = await sendEpisode(sock, jid, anime, section, typeof item === 'string' ? { number: episodeNo, file: item } : item);
    if (!sent) await sock.sendMessage(jid, { text: '❌ ملف الحلقة غير موجود على الاستضافة.' });
    return true;
  }
  if (!['.اضافه', '.حذف'].includes(cmd)) return false;
  if (!(await canUseDeveloperTools(sock, m, sender)) && !hasAnimePublisherSession(sender)) {
    await sock.sendMessage(jid, { text: '⛔ إدارة مكتبة الأنمي للمطور أو لمن أدخل كلمة سر النشر.' });
    return true;
  }
  if (parts[1] === 'انمي' && cmd === '.اضافه') {
    const name = parts.slice(2).join(' ').trim();
    if (!name) { await sock.sendMessage(jid, { text: '🖥️ اكتب اسم الأنمي.' }); return true; }
    try {
      const result = addSharedAnime(readSharedLibrary(), name);
      if (!result.ok) { await sock.sendMessage(jid, { text: '⚠️ ' + result.error }); return true; }
      writeSharedLibrary(result.library);
      await sock.sendMessage(jid, { text: '✅ تمت إضافة الأنمي إلى المكتبة المشتركة بين واتساب وتليجرام والموقع: ' + name });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ الأنمي في المكتبة المشتركة: ' + String(error.message || error).slice(0, 180) });
    }
    return true;
  }
  if (parts[1] === 'قسم' && cmd === '.اضافه') {
    const [anime, section] = parsePair(parts.slice(2).join(' '));
    if (!anime || !section) {
      await sock.sendMessage(jid, { text: '📁 الاستخدام: .اضافه قسم اسم_الانمي|اسم_القسم' });
      return true;
    }
    try {
      const result = addSharedAnimeSection(readSharedLibrary(), anime, section);
      if (!result.ok) { await sock.sendMessage(jid, { text: '⚠️ ' + result.error }); return true; }
      writeSharedLibrary(result.library);
      await sock.sendMessage(jid, { text: '✅ تمت إضافة القسم ' + section + ' داخل ' + anime + ' في المكتبة المشتركة.' });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ القسم: ' + String(error.message || error).slice(0, 180) });
    }
    return true;
  }
  if (parts[1] === 'حلقه' && cmd === '.اضافه') {
    const [anime, section, requestedNo, episodeUrl, episodeTitle, thumbnailUrl] = parsePair(parts.slice(2).join(' '));
    const media = m.message?.videoMessage || m.message?.documentMessage;
    const filename = String(media?.fileName || media?.title || '');
    const detected = filename.match(/(?:episode|ep|حلقة|الحلقه|e)?\s*0*(\d{1,4})(?!.*\d)/i)?.[1];
    const episodeNo = requestedNo || detected;
    if (!anime || !section || !episodeNo || (!episodeUrl && !media)) {
      await sock.sendMessage(jid, { text: '🎬 الصيغ المدعومة:\n• رابط: .اضافه حلقه الأنمي|اسم القسم كما يظهر في .انمي|رقم الحلقة|رابط مباشر\n• ملف فيديو مرفق: .اضافه حلقه الأنمي|اسم القسم كما يظهر في .انمي|رقم الحلقة\nيمكن نسخ اسم القسم كاملًا من قائمة .انمي.' });
      return true;
    }
    let uploadedFile = null;
    try {
      let url = episodeUrl;
      if (!url) {
        const mime = String(media.mimetype || '').toLowerCase();
        const extByMime = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'video/x-m4v': '.m4v' };
        const ext = extByMime[mime];
        if (!ext || (media === m.message?.documentMessage && !mime.startsWith('video/'))) {
          await sock.sendMessage(jid, { text: '⚠️ أرفق فيديو بصيغة MP4 أو WebM أو MOV أو M4V، أو أرسل رابطًا مباشرًا.' });
          return true;
        }
        const downloaded = await downloadMediaMessage(m, 'buffer', {}, { logger: sock.logger || console });
        const buffer = Buffer.isBuffer(downloaded) ? downloaded : Buffer.from(downloaded);
        if (!buffer.length || buffer.length > 500 * 1024 * 1024) {
          await sock.sendMessage(jid, { text: '⚠️ حجم ملف الحلقة فارغ أو أكبر من الحد المدعوم (500 ميجابايت).' });
          return true;
        }
        fs.mkdirSync(animeUploadDir, { recursive: true });
        const filename = crypto.randomUUID() + ext;
        const destination = path.join(animeUploadDir, filename);
        fs.writeFileSync(destination + '.tmp', buffer, { mode: 0o600, flag: 'wx' });
        fs.renameSync(destination + '.tmp', destination);
        uploadedFile = destination;
        const publicBase = new URL(process.env.PUBLIC_BASE_URL || process.env.GAMES_APP_URL || process.env.PUBLIC_APP_URL || 'https://son.fadehost.app');
        if (!['https:', 'http:'].includes(publicBase.protocol)) throw new Error('رابط الموقع العام غير صالح.');
        url = new URL('/uploads/anime/' + filename, publicBase).href;
      }
      const result = addSharedAnimeEpisode(readSharedLibrary(), anime, section, episodeNo, url, { title: episodeTitle, thumbnailUrl });
      if (!result.ok) { await sock.sendMessage(jid, { text: '⚠️ ' + result.error }); return true; }
      writeSharedLibrary(result.library);
      uploadedFile = null;
      await sock.sendMessage(jid, { text: '✅ تم حفظ الحلقة ' + episodeNo + ' في المكتبة المشتركة: ' + anime + ' / ' + section + '.' });
    } catch (error) {
      console.error('Shared anime episode save:', error?.message || error);
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ الحلقة: ' + String(error.message || error).slice(0, 180) });
    } finally {
      if (uploadedFile) {
        try { fs.unlinkSync(uploadedFile); } catch {}
        try { fs.unlinkSync(uploadedFile + '.tmp'); } catch {}
      }
    }
    return true;
  }
  if (parts[1] === 'قسم' && cmd === '.حذف') {
    const [anime, section] = parsePair(parts.slice(2).join(' '));
    if (!db.anime[anime]?.sections?.[section]) { await sock.sendMessage(jid, { text: '❌ القسم غير موجود.' }); return true; }
    delete db.anime[anime].sections[section]; saveDB(db);
    await sock.sendMessage(jid, { text: '🗑️ تم حذف القسم.' }); return true;
  }
  if (parts[1] === 'انمي' && cmd === '.حذف') {
    const name = parts.slice(2).join(' ').trim();
    if (!db.anime[name]) { await sock.sendMessage(jid, { text: '❌ الأنمي غير موجود.' }); return true; }
    delete db.anime[name]; saveDB(db);
    await sock.sendMessage(jid, { text: '🗑️ تم حذف الأنمي وأقسامه.' }); return true;
  }
  return false;
}

export async function animeMessage(sock, m, text) {
  const jid = m.key.remoteJid, sender = animeSenderId(m), key = jid + ':' + sender;
  const state = selections.get(key);
  if (!state || !text || (text.startsWith('.') && state.step !== 'anime-publisher-password')) return false;
  if (state.step === 'anime-publisher-password') {
    const supplied = String(text).trim();
    if (supplied === 'إلغاء' || supplied.toLowerCase() === 'cancel') {
      selections.delete(key);
      await sock.sendMessage(jid, { text: 'تم إلغاء نشر الأنمي.' });
      return true;
    }
    const expected = readAnimePublisherPassword();
    if (!expected || supplied !== expected) {
      selections.delete(key);
      await sock.sendMessage(jid, { text: '❌ كلمة السر غير صحيحة أو لم يتم إعدادها من لوحة تليجرام.' });
      return true;
    }
    selections.delete(key);
    animePublisherSessions.set(String(sender), Date.now() + 30 * 60 * 1000);
    await startPublisher(sock, jid, sender);
    return true;
  }
  if (state.step.startsWith('publisher-')) {
    if (!isDeveloper(sender) && !hasAnimePublisherSession(sender)) {
      selections.delete(key); await sock.sendMessage(jid, { text: 'انتهت صلاحية النشر. أرسل .انمي ن من جديد.' }); return true;
    }
    const input = String(text).trim().replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const say = body => sock.sendMessage(jid, { text: body });
    if (['إلغاء','الغاء','cancel'].includes(input.toLowerCase())) { selections.delete(key); await say('تم إلغاء الرفع.'); return true; }
    const n = Number(input);
    const library = getTargetLibrary();
    if (state.step === 'publisher-menu') {
      if (n === 2) { selections.delete(key); await say('الأنميات المتاحة:\n' + (Object.keys(library).join('\n') || 'المكتبة فارغة')); return true; }
      if (n !== 1) { await say(publisherMenu); return true; }
      const names = Object.keys(library);
      if (!names.length) { selections.delete(key); await say('المكتبة فارغة. أضف أنمي أولًا بأمر .اضافه انمي اسم الأنمي'); return true; }
      selections.set(key, { step: 'publisher-anime', names });
      await publisherChoices(sock, jid, '🎌 اختر الأنمي', names); return true;
    }
    if (state.step === 'publisher-anime') {
      const anime = state.names[n-1]; if (!anime || !library[anime]) { await say('رقم الأنمي غير صحيح.'); return true; }
      const sections = Object.keys(library[anime].sections || {});
      if (!sections.length) { selections.delete(key); await say('لا توجد أقسام. أضف قسمًا بأمر .اضافه قسم اسم الأنمي|اسم القسم'); return true; }
      selections.set(key, { step: 'publisher-section', anime, sections });
      await publisherChoices(sock, jid, '📁 أقسام '+anime, sections); return true;
    }
    if (state.step === 'publisher-section') {
      const section = state.sections[n-1]; if (!section) { await say('رقم القسم غير صحيح.'); return true; }
      selections.set(key, { ...state, step: 'publisher-quality', section });
      await publisherChoices(sock, jid, '🎞️ اختر جودة الرفع — '+state.anime+' / '+section, qualityList); return true;
    }
    if (state.step === 'publisher-quality') {
      const quality = qualityList[n-1]; if (!quality) { await say('اختر رقم جودة من القائمة.'); return true; }
      selections.set(key, { ...state, step: 'publisher-mode', quality });
      await publisherChoices(sock, jid, '📤 الجودة: '+quality+'\nاختر طريقة الرفع', ['حلقة واحدة','عدد حلقات']); return true;
    }
    if (state.step === 'publisher-mode') {
      if (n !== 1 && n !== 2) { await say('اختر 1 أو 2.'); return true; }
      if (n === 2) { selections.set(key, { ...state, step: 'publisher-count' }); await say('اكتب عدد الحلقات (من 1 إلى 100).'); return true; }
      selections.set(key, { ...state, step: 'publisher-number', count: 1 }); await say('اكتب رقم الحلقة.'); return true;
    }
    if (state.step === 'publisher-count') {
      if (!Number.isInteger(n) || n < 1 || n > 100) { await say('اكتب عددًا من 1 إلى 100.'); return true; }
      selections.set(key, { ...state, step: 'publisher-number', count: n }); await say('اكتب رقم أول حلقة.'); return true;
    }
    if (state.step === 'publisher-number') {
      if (!Number.isInteger(n) || n < 1 || n > 9999) { await say('اكتب رقم حلقة صحيحًا.'); return true; }
      selections.set(key, { ...state, step: 'publisher-url', number: n, remaining: state.count });
      await say('أرسل رابط الفيديو المباشر للحلقة '+n+' بجودة '+state.quality+'.'); return true;
    }
    if (state.step === 'publisher-url') {
      let url; try { url = new URL(input); } catch {}
      if (!url || !['http:','https:'].includes(url.protocol)) { await say('أرسل رابط فيديو مباشر يبدأ بـ https:// أو http://.'); return true; }
      try {
        const lib = readSharedLibrary();
        const existing = library[state.anime]?.sections?.[state.section]?.episodes?.find(e => String(e.number) === String(state.number));
        const result = addSharedAnimeEpisode(lib, state.anime, state.section, state.number, existing?.url || existing?.languages?.original?.url || url.href, { title: existing?.title, thumbnailUrl: existing?.thumbnailUrl });
        if (!result.ok) { await say('⚠️ '+result.error); return true; }
        const ep = result.episode;
        if (existing) Object.assign(ep, existing);
        ep.languages ||= { original: { url: ep.url || '', qualities: ep.qualities || {} } };
        ep.languages.original ||= { url: '', qualities: {} };
        ep.languages.original.qualities ||= {};
        ep.languages.original.qualities[state.quality] = url.href;
        writeSharedLibrary(result.library);
        const remaining = state.remaining - 1;
        if (!remaining) { selections.delete(key); await say('✅ تم حفظ الحلقة/الحلقات بنجاح.'); }
        else { selections.set(key, { ...state, number: state.number + 1, remaining }); await say('✅ تم حفظ الحلقة '+state.number+'. أرسل رابط الحلقة '+(state.number+1)+' ('+remaining+' متبقية).'); }
      } catch (error) { await say('❌ تعذر الحفظ: '+String(error.message || error).slice(0,120)); }
      return true;
    }
  }
  if (['الغاء', 'إلغاء', 'cancel'].includes(text.trim().toLowerCase())) {
    selections.delete(key);
    await sock.sendMessage(jid, { text: '↩️ تم إلغاء اختيار الأنمي.' });
    return true;
  }
  const choice = Number(text.trim());
  if (!Number.isInteger(choice) || choice < 1) return false;
  if (state.step === 'anime') {
    const name = state.animeNames[choice - 1];
    if (!name) { await sock.sendMessage(jid, { text: '❌ رقم الأنمي غير صحيح. أرسل رقمًا من القائمة.' }); return true; }
    const sections = Object.entries(getTargetLibrary()[name]?.sections || {});
    if (!sections.length) { selections.delete(key); await sock.sendMessage(jid, { text: '📁 لا توجد أقسام لهذا الأنمي حتى الآن.' }); return true; }
    selections.set(key, { step: 'section', anime: name, sections });
    const caption = [
      'الأقسام المتاحة',
      `الأنمي: ${name}`,
      ...sections.map(([s], i) => `${i + 1}. ${s}`),
      '',
      'أرسل رقم القسم.'
    ].join('\n');
    const cover = getTargetLibrary()[name]?.image || (getTargetLibrary()[name]?.imageUrl ? { imageUrl: getTargetLibrary()[name].imageUrl } : null);
    if (cover?.fileId) await sendLibraryCover(sock, jid, cover, caption);
    else await sock.sendMessage(jid, { text: caption });
    return true;
  }
  if (state.step === 'section') {
    const selected = state.sections[choice - 1];
    if (!selected) { await sock.sendMessage(jid, { text: '❌ رقم القسم غير صحيح.' }); return true; }
    const episodes = getEpisodes(selected[1]);
    if (!episodes.length) { selections.delete(key); await sock.sendMessage(jid, { text: '🎬 لا توجد حلقات في هذا القسم.' }); return true; }
    selections.set(key, { step: 'episode', anime: state.anime, section: selected[0], episodes });
    const caption = [
      'الحلقات المتاحة',
      `الأنمي: ${state.anime}`,
      `القسم: ${selected[0]}`,
      ...episodes.map((e, i) => `${i + 1}. الحلقة ${e.number}`),
      '',
      'أرسل رقم الحلقة.'
    ].join('\n');
    const sectionData = selected[1];
    if (!Array.isArray(sectionData) && (sectionData?.image?.fileId || sectionData?.imageUrl)) await sendLibraryCover(sock, jid, sectionData.image || { imageUrl: sectionData.imageUrl }, caption);
    else await sock.sendMessage(jid, { text: caption });
    return true;
  }
  if (state.step === 'episode') {
    const episode = state.episodes[choice - 1];
    if (!episode) { await sock.sendMessage(jid, { text: '❌ رقم الحلقة غير صحيح.' }); return true; }
    selections.delete(key);
    try {
      const sent = await sendEpisode(sock, jid, state.anime, state.section, episode);
      if (!sent) await sock.sendMessage(jid, { text: '❌ الحلقة غير متاحة حاليًا.' });
    } catch (error) {
      console.error('Send anime episode:', error);
      await sock.sendMessage(jid, { text: '❌ تعذر إرسال الحلقة. قد يكون رابط الفيديو غير متاح.' });
    }
    return true;
  }
  return false;
}
