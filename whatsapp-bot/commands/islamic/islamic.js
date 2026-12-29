import { isDeveloper } from '../../utils/permissions.js';
import { getDB, saveDB } from '../../database/db.js';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const QURAN_API = 'https://api.alquran.cloud/v1';
const TAFSIR_API = 'https://quranenc.com/api/v1/translation/sura/arabic_muyassar/';
const PAGE_SIZE = 3200;

export const surahs = [
['الفاتحة',7],['البقرة',286],['آل عمران',200],['النساء',176],['المائدة',120],['الأنعام',165],['الأعراف',206],['الأنفال',75],['التوبة',129],['يونس',109],
['هود',123],['يوسف',111],['الرعد',43],['إبراهيم',52],['الحجر',99],['النحل',128],['الإسراء',111],['الكهف',110],['مريم',98],['طه',135],
['الأنبياء',112],['الحج',78],['المؤمنون',118],['النور',64],['الفرقان',77],['الشعراء',227],['النمل',93],['القصص',88],['العنكبوت',69],['الروم',60],
['لقمان',34],['السجدة',30],['الأحزاب',73],['سبأ',54],['فاطر',45],['يس',83],['الصافات',182],['ص',88],['الزمر',75],['غافر',85],
['فصلت',54],['الشورى',53],['الزخرف',89],['الدخان',59],['الجاثية',37],['الأحقاف',35],['محمد',38],['الفتح',29],['الحجرات',18],['ق',45],
['الذاريات',60],['الطور',49],['النجم',62],['القمر',55],['الرحمن',78],['الواقعة',96],['الحديد',29],['المجادلة',22],['الحشر',24],['الممتحنة',13],
['الصف',14],['الجمعة',11],['المنافقون',11],['التغابن',18],['الطلاق',12],['التحريم',12],['الملك',30],['القلم',52],['الحاقة',52],['المعارج',44],
['نوح',28],['الجن',28],['المزمل',20],['المدثر',56],['القيامة',40],['الإنسان',31],['المرسلات',50],['النبأ',40],['النازعات',46],['عبس',42],
['التكوير',29],['الانفطار',19],['المطففين',36],['الانشقاق',25],['البروج',22],['الطارق',17],['الأعلى',19],['الغاشية',26],['الفجر',30],['البلد',20],
['الشمس',15],['الليل',21],['الضحى',11],['الشرح',8],['التين',8],['العلق',19],['القدر',5],['البينة',8],['الزلزلة',8],['العاديات',11],
['القارعة',11],['التكاثر',8],['العصر',3],['الهمزة',9],['الفيل',5],['قريش',4],['الماعون',7],['الكوثر',3],['الكافرون',6],['النصر',3],
['المسد',5],['الإخلاص',4],['الفلق',5],['الناس',6]
];

const hadiths = [
['إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى.','صحيح البخاري (1)، وصحيح مسلم (1907) — متفق عليه.'],
['من كان يؤمن بالله واليوم الآخر فليقل خيرًا أو ليصمت.','صحيح البخاري (6018)، وصحيح مسلم (47) — متفق عليه.'],
['لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه.','صحيح البخاري (13)، وصحيح مسلم (45) — متفق عليه.'],
['الطهور شطر الإيمان.','صحيح مسلم (223).'],
['الكلمة الطيبة صدقة.','صحيح البخاري (2989)، وصحيح مسلم (1009).'],
['أحب الأعمال إلى الله أدومها وإن قل.','صحيح البخاري (6464)، وصحيح مسلم (783).'],
['من صلى علي صلاة صلى الله عليه بها عشرًا.','صحيح مسلم (408).'],
['يسروا ولا تعسروا، وبشروا ولا تنفروا.','صحيح البخاري (69)، وصحيح مسلم (1734).'],
['الدين النصيحة.','صحيح مسلم (55).'],
['من لا يرحم لا يُرحم.','صحيح البخاري (5997)، وصحيح مسلم (2318).'],
['اتق الله حيثما كنت، وأتبع السيئة الحسنة تمحها، وخالق الناس بخلق حسن.','سنن الترمذي (1987) — قال الترمذي: حسن صحيح.'],
['من سلك طريقًا يلتمس فيه علمًا سهل الله له به طريقًا إلى الجنة.','صحيح مسلم (2699).']
];

const duas = [
['دعاء الاستيقاظ','الحمد لله الذي أحيانا بعدما أماتنا وإليه النشور.','صحيح البخاري (6312).'],
['دعاء النوم','باسمك اللهم أموت وأحيا.','صحيح البخاري (6324).'],
['دعاء الخروج من المنزل','بسم الله، توكلت على الله، ولا حول ولا قوة إلا بالله.','سنن أبي داود (5095)، والترمذي (3426).'],
['دعاء الكرب','لا إله إلا الله العظيم الحليم، لا إله إلا الله رب السماوات والأرض ورب العرش العظيم.','صحيح البخاري (6346)، وصحيح مسلم (2730).'],
['دعاء الهم والحزن','اللهم إني أعوذ بك من الهم والحزن، والعجز والكسل، والجبن والبخل، وضلع الدين وغلبة الرجال.','صحيح البخاري (6369).'],
['دعاء طلب العلم','رَبِّ زِدْنِي عِلْمًا.','القرآن الكريم — سورة طه، الآية 114.'],
['دعاء الوالدين','رَبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا.','القرآن الكريم — سورة الإسراء، الآية 24.'],
['دعاء المغفرة','رَبَّنَا ظَلَمْنَا أَنْفُسَنَا وَإِنْ لَمْ تَغْفِرْ لَنَا وَتَرْحَمْنَا لَنَكُونَنَّ مِنَ الْخَاسِرِينَ.','القرآن الكريم — سورة الأعراف، الآية 23.'],
['دعاء الإفطار','ذهب الظمأ وابتلت العروق وثبت الأجر إن شاء الله.','سنن أبي داود (2357) — حسنه بعض أهل العلم.'],
['دعاء بعد الطعام','الحمد لله الذي أطعمني هذا ورزقنيه من غير حول مني ولا قوة.','سنن أبي داود (4023)، والترمذي (3458).'],
['سيد الاستغفار','اللهم أنت ربي لا إله إلا أنت، خلقتني وأنا عبدك، وأنا على عهدك ووعدك ما استطعت، أعوذ بك من شر ما صنعت، أبوء لك بنعمتك علي، وأبوء بذنبي، فاغفر لي؛ فإنه لا يغفر الذنوب إلا أنت.','صحيح البخاري (6306).'],
['دعاء جامع','رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ.','القرآن الكريم — سورة البقرة، الآية 201.'],
['دعاء الثبات','يا مقلب القلوب، ثبت قلبي على دينك.','سنن الترمذي (2140) — حديث حسن.']
];

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}
function normalizeDigits(value) {
  return String(value).replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06F0 : 0x0660)));
}
function saveSession(sender, session) {
  const db = getDB(); db.islamicSessions ||= {}; db.islamicSessions[sender] = session; saveDB(db);
}
function clearSession(sender) {
  const db = getDB(); if (db.islamicSessions) delete db.islamicSessions[sender]; saveDB(db);
}
function getSession(sender) { return getDB().islamicSessions?.[sender] || null; }
function splitText(value) {
  const result = []; let current = '';
  for (const line of value.split('\n')) {
    if (current.length + line.length + 1 > PAGE_SIZE && current) { result.push(current); current = ''; }
    if (line.length > PAGE_SIZE) {
      for (let i = 0; i < line.length; i += PAGE_SIZE) result.push(line.slice(i, i + PAGE_SIZE));
    } else current += (current ? '\n' : '') + line;
  }
  if (current) result.push(current);
  return result;
}
async function sendLong(sock, jid, value, quoted) {
  const pages = splitText(value);
  for (let i = 0; i < pages.length; i++) {
    const prefix = pages.length > 1 ? '📖 الجزء ' + (i + 1) + '/' + pages.length + '\n\n' : '';
    await sock.sendMessage(jid, { text: prefix + pages[i] }, i === 0 && quoted ? { quoted } : {});
  }
}
function surahList() {
  return surahs.map((item, i) => String(i + 1).padStart(3, '0') + ' — ' + item[0] + ' (' + item[1] + ' آية)').join('\n');
}
function packageMenu() {
  return ['🌀 WABAM | الباقات', 'اختر رقم الباقة لعرض اسمها وتفاصيلها:', '', '1️⃣ — 🌿 طاعة الله'].join('\n');
}
function packageDetails() {
  return ['🌿 باقة طاعة الله', '🆓 مجانية', '', '1. 🕌 تذكيرات الصلاة — اختيارية، مع اختيار الدولة والمدينة.', '2. 🌅 أدعية تلقائية عند الاستيقاظ والنوم.', '3. 🕌 دعاء مناسب مع تذكير وقت الصلاة.', '4. 📖 القرآن الكريم — سورة كاملة أو آية/مدى آيات تختاره.', '5. 📚 التفسير الميسر — سورة كاملة أو آية/مدى آيات تختاره.', '6. 🤲 قائمة أدعية موثقة ودعاء عشوائي.', '7. 📜 أحاديث نبوية مع مصادرها.', '', 'اكتب 1 للاشتراك، أو 0 للإلغاء.'].join('\n');
}
const normalizeArabicName = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ar')
  .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').trim();
export let reciters = [
  { id: 'ar.alafasy', name: 'مشاري العفاسي', aliases: ['العفاسي', 'مشاري العفاسي', 'مشاري'] },
  { id: 'ar.abdurrahmaansudais', name: 'عبدالرحمن السديس', aliases: ['السديس', 'عبدالرحمن السديس', 'عبد الرحمن السديس'] },
  { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي', aliases: ['الماهر', 'ماهر المعيقلي', 'المعيقلي'] },
  { id: 'ar.saoodshuraym', name: 'سعود الشريم', aliases: ['الشريم', 'سعود الشريم'] },
  { id: 'ar.husary', name: 'محمود خليل الحصري', aliases: ['الحصري', 'محمود خليل الحصري'] },
  { id: 'ar.minshawi', name: 'محمد صديق المنشاوي', aliases: ['المنشاوي', 'محمد صديق المنشاوي'] },
  { id: 'ar.ahmedajamy', name: 'أحمد العجمي', aliases: ['العجمي', 'احمد العجمي'] },
  { id: 'ar.hudhaify', name: 'علي الحذيفي', aliases: ['الحذيفي', 'علي الحذيفي'] },
  { id: 'ar.abdullahbasfar', name: 'عبدالله بصفر', aliases: ['بصفر', 'عبدالله بصفر'] },
  { id: 'ar.ibrahimakhbar', name: 'إبراهيم الأخضر', aliases: ['الاخضر', 'إبراهيم الأخضر'] },
  { id: 'ar.muhammadayyoub', name: 'محمد أيوب', aliases: ['محمد ايوب', 'أيوب'] },
  { id: 'ar.muhammadjibreel', name: 'محمد جبريل', aliases: ['جبريل', 'محمد جبريل'] }
];
let reciterCatalogLoaded = false;
async function loadReciterCatalog() {
  if (reciterCatalogLoaded) return reciters;
  reciterCatalogLoaded = true;
  try {
    const response = await getJson(QURAN_API + '/edition?format=audio&language=ar');
    const dynamic = (response.data || []).filter(item =>
      item?.identifier && item?.format === 'audio' && item?.language === 'ar'
    ).map(item => ({
      id: String(item.identifier),
      name: String(item.name || item.englishName || item.identifier).replace(/\s+/g, ' ').trim().slice(0, 60),
      aliases: [item.englishName, item.englishNameTranslation, item.identifier].filter(Boolean).map(String)
    }));
    const merged = new Map();
    for (const item of [...dynamic, ...reciters]) if (item.id && !merged.has(item.id)) merged.set(item.id, item);
    if (merged.size) reciters = [...merged.values()];
  } catch (error) {
    console.warn('Quran reciter catalog fallback:', error?.message || error);
  }
  return reciters;
}
export function parseSurahAudioRequest(value) {
  const request = String(value || '').trim().replace(/^(?:\.سوره|\.سورة|سوره|سورة)\s*/u, '');
  const normalized = normalizeArabicName(request);
  const match = surahs.find(([name]) => {
    const candidate = normalizeArabicName(name);
    return normalized === candidate || normalized.startsWith(candidate + ' ');
  });
  if (!match) return { surahName: '', reciter: reciters[0], invalidSurah: true, invalidReciter: false };
  const reciterQuery = request.slice(match[0].length).trim();
  const wanted = normalizeArabicName(reciterQuery);
  const reciter = reciterQuery
    ? reciters.find(item => item.id === reciterQuery || normalizeArabicName(item.name) === wanted ||
      item.aliases.some(alias => normalizeArabicName(alias) === wanted))
    : reciters[0];
  return {
    surahName: match[0],
    reciter: reciter || reciters[0],
    reciterSpecified: Boolean(reciterQuery),
    invalidReciter: Boolean(reciterQuery && !reciter)
  };
}
async function sendReciterPicker(sock, jid, quoted, sender, page = 0) {
  await loadReciterCatalog();
  const pageSize = 7;
  const pageCount = Math.max(1, Math.ceil(reciters.length / pageSize));
  page = Math.max(0, Math.min(pageCount - 1, Number(page) || 0));
  const start = page * pageSize;
  const visible = reciters.slice(start, start + pageSize);
  const rows = [
    ...visible.map((item,index)=>({id:'quran:reciter:'+item.id,title:item.name.slice(0,24),description:'القارئ '+(start+index+1)+' من '+reciters.length})),
    ...(page > 0 ? [{id:'quran:reciter:previous',title:'⬅️ السابق',description:'الصفحة '+page+' من '+pageCount}] : []),
    ...(page + 1 < pageCount ? [{id:'quran:reciter:next',title:'التالي ➡️',description:'الصفحة '+(page+2)+' من '+pageCount}] : []),
    {id:'quran:reciter:search',title:'🔎 بحث عن قارئ',description:'ابحث باسم الشيخ'}
  ];
  if (sender) saveSession(sender, { ...(getSession(sender) || {}), mode: 'quran-audio-reciter', page });
  try {
    const { sendList } = await import('baileys-buttons');
    await sendList(sock,jid,{title:'🎙️ اختيار القارئ',text:'اختر صوت الشيخ. القائمة مقسمة إلى صفحات وبها بحث بالاسم. عدد القراء المتاحين: '+reciters.length,footer:'🌀 SON BOT',buttonText:'اختيار القارئ',sections:[{title:'القراء — صفحة '+(page+1)+'/'+pageCount,rows}],ai:false});
  } catch {
    await sock.sendMessage(jid,{text:'🎙️ اختر صوت الشيخ بإرسال رقمه، أو اكتب: بحث قارئ ثم الاسم.\n'+visible.map((item,index)=>(start+index+1)+'. '+item.name).join('\n')},{quoted});
  }
  return true;
}
export async function sendSurahAudio(sock, jid, name, quoted, reciter = reciters[0]) {
  const wanted = normalizeArabicName(String(name || '').replace(/^سوره\s*/, '').replace(/^سورة\s*/, ''));
  const number = surahs.findIndex(([surahName]) => normalizeArabicName(surahName) === wanted) + 1;
  if (!wanted || number < 1) {
    await sock.sendMessage(jid, { text: '⚠️ اكتب اسم سورة صحيحًا. مثال: الفاتحة' }, { quoted });
    return true;
  }
  const audioUrl = 'https://cdn.islamic.network/quran/audio-surah/128/' + reciter.id + '/' + number + '.mp3';
  await sock.sendMessage(jid, { text: '🎧 جاري تجهيز سورة ' + surahs[number - 1][0] + ' بصوت الشيخ ' + reciter.name + '.' }, { quoted });
  let directory;
  try {
    const response = await fetch(audioUrl, { signal: AbortSignal.timeout(90_000), headers: { accept: 'audio/mpeg,*/*' } });
    if (!response.ok) throw new Error('QURAN_AUDIO_HTTP_' + response.status);
    const audio = Buffer.from(await response.arrayBuffer());
    if (!audio.length || audio.length > 120 * 1024 * 1024) throw new Error('QURAN_AUDIO_INVALID_SIZE');
    if (audio.length <= 14 * 1024 * 1024) {
      await sock.sendMessage(jid, { audio, mimetype: 'audio/mpeg', fileName: 'Surah-' + number + '.mp3', ptt: false }, quoted ? { quoted } : {});
      return true;
    }
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'son-quran-'));
    const input = path.join(directory, 'surah.mp3');
    const output = path.join(directory, 'part-%02d.mp3');
    await fs.writeFile(input, audio);
    await execFileAsync(ffmpegPath || process.env.FFMPEG_PATH || 'ffmpeg', [
      '-y', '-i', input, '-vn', '-ac', '1', '-b:a', '64k',
      '-f', 'segment', '-segment_time', '480', '-reset_timestamps', '1', output
    ], { timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
    const files = (await fs.readdir(directory)).filter(file => /^part-\d+\.mp3$/.test(file)).sort();
    if (!files.length) throw new Error('QURAN_AUDIO_SPLIT_EMPTY');
    for (let index = 0; index < files.length; index++) {
      const part = await fs.readFile(path.join(directory, files[index]));
      if (part.length > 14 * 1024 * 1024) throw new Error('QURAN_AUDIO_PART_TOO_LARGE');
      await sock.sendMessage(jid, { text: '📖 سورة ' + surahs[number - 1][0] + ' — الجزء ' + (index + 1) + '/' + files.length }, index === 0 && quoted ? { quoted } : {});
      await sock.sendMessage(jid, {
        audio: part, mimetype: 'audio/mpeg',
        fileName: 'Surah-' + number + '-part-' + (index + 1) + '.mp3', ptt: false
      });
    }
  } catch (error) {
    console.error('Surah audio delivery failed:', error?.stack || error?.message || error);
    await sock.sendMessage(jid, { text: '❌ تعذر تنزيل التلاوة أو تجهيزها كملف صوتي. جرّب قارئًا آخر أو أعد المحاولة لاحقًا.' }, { quoted });
  } finally {
    if (directory) await fs.rm(directory, { recursive: true, force: true }).catch(() => {});
  }
  return true;
}
async function showSurah(sock, jid, number, tafsir, quoted, fromAyah = 1, toAyah = null) {
  const info = surahs[number - 1];
  if (!tafsir) {
    const json = await getJson(QURAN_API + '/surah/' + number + '/quran-uthmani');
    if (json.code !== 200 || !Array.isArray(json.data?.ayahs) || json.data.ayahs.length !== info[1]) throw new Error('Incomplete Quran response');
    const lastAyah = toAyah || info[1];
    const verses = json.data.ayahs.filter(a => a.numberInSurah >= fromAyah && a.numberInSurah <= lastAyah)
      .map(a => '﴿' + a.numberInSurah + '﴾ ' + a.text).join('\n');
    await sendLong(sock, jid, '📖 سورة ' + info[0] + '\nالآيات: ' + fromAyah + '–' + lastAyah + ' من ' + info[1] + '\nالمصدر: AlQuran Cloud — quran-uthmani\n\n' + verses, quoted);
    return;
  }
  const json = await getJson(TAFSIR_API + number);
  if (!Array.isArray(json.result) || json.result.length !== info[1]) throw new Error('Incomplete tafsir response');
  const lastAyah = toAyah || info[1];
  const explanation = json.result.filter(a => Number(a.aya) >= fromAyah && Number(a.aya) <= lastAyah)
    .map(a => '﴿' + info[0] + ' — الآية ' + a.aya + '﴾\n' + a.translation + (a.footnotes ? '\n\nالحواشي: ' + a.footnotes : '')).join('\n\n━━━━━━━━━━━━━━\n\n');
  await sendLong(sock, jid, '📚 تفسير سورة ' + info[0] + ' — الآيات ' + fromAyah + '–' + lastAyah + '\nالتفسير الميسر — QuranEnc.com\n\n' + explanation + '\n\nالمصدر: QuranEnc.com — arabic_muyassar', quoted);
}

export async function islamicMessage(sock, m, text) {
  const jid = m.key.remoteJid;
  if (!jid || (!jid.endsWith('@g.us') && !(jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')))) return false;
  const dbAtStart = getDB();
  const senderCandidates = [...new Set([
    m.key.remoteJidAlt, m.key.senderPn, m.key.participantPn, m.key.participantAlt,
    m.key.participant, jid
  ].filter(value => typeof value === 'string' && value))];
  const inviteDigits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  const pendingInvite = Object.entries(dbAtStart.packageInvites || {}).find(([key, invite]) =>
    invite?.status === 'pending' && senderCandidates.some(candidate =>
      candidate === key || (inviteDigits(candidate) && inviteDigits(candidate) === inviteDigits(key))
    )
  );
  const sender = senderCandidates.find(id => dbAtStart.islamicSessions?.[id]) ||
    senderCandidates.find(id => dbAtStart.users?.[id]?.islamicPackage?.active) ||
    pendingInvite?.[0] || senderCandidates[0] || jid;
  const trimmed = String(text || '').trim();
  const numericText = normalizeDigits(trimmed === 'كامل' || trimmed === 'كاملة' ? '0' : trimmed === 'quran:mode:audio' ? '1' : trimmed === 'quran:mode:text' ? '2' : trimmed);
  const cmd = trimmed.split(/\s+/)[0];
  const isGroupChat = jid.endsWith('@g.us');
  const packageRequired = ['.تفسير', '.حديث', '.احاديث', '.أحاديث', '.دعاء', '.ادعية', '.أدعية'];
  if (packageRequired.includes(cmd) && !isGroupChat && !isDeveloper(sender) && !getDB().users?.[sender]?.islamicPackage?.active) {
    await sock.sendMessage(jid, { text: '🔒 هذه الخدمة ضمن باقة طاعة الله المجانية. اكتب .الباقات للاشتراك أولًا.' }, { quoted: m });
    return true;
  }

  if (cmd === '.تذكير' && trimmed.startsWith('.تذكير الصلاة')) {
    const db = getDB();
    db.users ||= {};
    db.users[sender] ||= { jid: sender, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
    if (isGroupChat) {
      db.users[sender].islamicPackage ||= { id: 'taat-allah', name: 'طاعة الله', activatedAt: new Date().toISOString(), active: true, prayerEnabled: false };
      db.users[sender].islamicPackage.active = true;
      saveDB(db);
    }
    const user = db.users[sender];
    if (!isDeveloper(sender) && !isGroupChat && !user?.islamicPackage?.active) {
      await sock.sendMessage(jid, { text: '🔒 اشترك في باقة طاعة الله أولًا من خلال .الباقات.' }, { quoted: m }); return true;
    }
    const action = trimmed.split(/\s+/)[2];
    user.islamicPackage ||= { id: 'taat-allah', name: 'طاعة الله', activatedAt: new Date().toISOString(), active: true, prayerEnabled: false };
    if (['إيقاف', 'ايقاف', 'off'].includes(action)) {
      user.islamicPackage.prayerEnabled = false; saveDB(db);
      await sock.sendMessage(jid, { text: '🔕 تم إيقاف تذكيرات الصلاة والأدعية التلقائية.' }, { quoted: m }); return true;
    }
    if (['تشغيل', 'on'].includes(action)) {
      if (user.islamicPackage.wakeTime && user.islamicPackage.sleepTime) {
        user.islamicPackage.prayerEnabled = true; saveDB(db);
        await sock.sendMessage(jid, { text: '🕌 تم تشغيل تذكيرات الصلاة والأدعية التلقائية.' }, { quoted: m }); return true;
      }
      saveDB(db);
      saveSession(sender, { mode: 'wake-time' });
      await sock.sendMessage(jid, { text: '🌅 اكتب وقت استيقاظك بصيغة 24 ساعة، مثال: 06:30' }, { quoted: m }); return true;
    }
    await sock.sendMessage(jid, { text: 'الاستخدام: .تذكير الصلاة تشغيل أو .تذكير الصلاة إيقاف' }, { quoted: m }); return true;
  }

  if (trimmed === '.الباقات' || trimmed === '.الباقات المتوفرة') {
    // The free package flow is per-user and can be completed in either a DM or group.
    saveSession(sender, { mode: 'package-select' });
    const active = Boolean(getDB().users?.[sender]?.islamicPackage?.active);
    await sock.sendMessage(jid, { text: (active ? '✅ أنت مشترك بالفعل في باقة طاعة الله.\n\n' : '') + packageMenu() }, { quoted: m }); return true;
  }
  if (trimmed === '.الانظمة الي في الباقة' || trimmed === '.الأنظمة الي في الباقة' || trimmed === '.الانظمة في الباقة') {
    const user = getDB().users?.[sender];
    const details = packageDetails().replace('اكتب 1 للاشتراك، أو 0 للإلغاء.','هذه أنظمة باقتك الحالية.');
    await sock.sendMessage(jid, { text: (isGroupChat || user?.islamicPackage?.active) ? (isGroupChat ? '🆓 خدمات باقة طاعة الله متاحة لكل أعضاء هذه المجموعة.\n\n' : '') + details : '🔒 لم تشترك في باقة بعد. اكتب .الباقات أولًا.' }, { quoted: m });
    return true;
  }
  if (cmd === '.سوره' || cmd === '.سورة') {
    const parsed = parseSurahAudioRequest(trimmed.slice(cmd.length).trim());
    const surahName = parsed.surahName;
    if (!surahName) {
      saveSession(sender, { mode: 'quran-audio-surah' });
      await sock.sendMessage(jid, { text: '🎧 اكتب اسم السورة التي تريد سماعها.' }, { quoted: m });
      return true;
    }
    if (parsed.invalidReciter) {
      await sock.sendMessage(jid, { text: '⚠️ لم أتعرف على اسم القارئ. أرسل اسم قارئ معروف أو اختره من القائمة.' }, { quoted: m });
      return true;
    }
    const surahNumber = surahs.findIndex(([name]) => normalizeArabicName(name) === normalizeArabicName(surahName)) + 1;
    if (surahNumber < 1) { await sock.sendMessage(jid, { text: '⚠️ لم أتعرف على اسم السورة. اكتب الاسم الصحيح مثل: الفاتحة.' }, { quoted: m }); return true; }
    if (parsed.reciterSpecified) return sendSurahAudio(sock, jid, surahName, m, parsed.reciter);
    saveSession(sender, { mode: 'quran-audio-reciter', surah: surahNumber });
    return sendReciterPicker(sock, jid, m, sender);
  }
  if (cmd === '.قرآن' || cmd === '.قران' || cmd === '.المصحف') {
    saveSession(sender, { mode: 'quran-mode-select' });
    try {
      const { sendButtons } = await import('baileys-buttons');
      await sendButtons(sock,jid,{title:'القرآن الكريم',text:'اختر طريقة العرض:',footer:'🌀 WABAM',buttons:[{id:'quran:mode:audio',displayText:'🎧 صوت'},{id:'quran:mode:text',displayText:'📝 نص'}],ai:false});
    } catch {
      await sock.sendMessage(jid, { text: '📖 اختر طريقة المصحف:\n\n1 — 🎧 صوت: اختر السورة ثم الشيخ.\n2 — 📝 نص: اقرأ السورة أو آيات محددة.' }, { quoted: m });
    }
    return true;
  }
  if (trimmed === '.تفسير قرآن' || trimmed === '.تفسير قران') {
    saveSession(sender, { mode: 'tafsir-select' });
    await sock.sendMessage(jid, { text: '📚 فهرس سور القرآن الكريم للتفسير (114 سورة)\n\n' + surahList() + '\n\nاكتب رقم السورة، وبعدها اختر آية محددة أو مدى آيات أو السورة كاملة.' }, { quoted: m }); return true;
  }
  if (cmd === '.حديث' || cmd === '.احاديث' || cmd === '.أحاديث') {
    const item = hadiths[Math.floor(Math.random() * hadiths.length)];
    await sock.sendMessage(jid, { text: '📜 حديث نبوي\n\n«' + item[0] + '»\n\n📚 المصدر: ' + item[1] }, { quoted: m }); return true;
  }
  if (cmd === '.دعاء' || cmd === '.ادعية' || cmd === '.أدعية') {
    if (trimmed === '.دعاء عشوائي') {
      const item = duas[Math.floor(Math.random() * duas.length)];
      await sock.sendMessage(jid, { text: '🤲 ' + item[0] + '\n\n' + item[1] + '\n\n📚 المصدر: ' + item[2] }, { quoted: m }); return true;
    }
    saveSession(sender, { mode: 'dua-select' });
    const list = duas.map((item, i) => (i + 1) + '. ' + item[0]).join('\n');
    await sock.sendMessage(jid, { text: '🤲 الأدعية المتنوعة\n\n' + list + '\n\nاكتب رقم الدعاء، أو .دعاء عشوائي.' }, { quoted: m }); return true;
  }

  // A pending package invitation or setup prompt must not consume unrelated
  // bot commands such as .نشر, .اوامر, or moderation/admin commands.
  const packageCommands = ['.تذكير', '.الباقات', '.سوره', '.سورة', '.قرآن', '.قران', '.المصحف', '.تفسير', '.حديث', '.احاديث', '.أحاديث', '.دعاء', '.ادعية', '.أدعية'];
  if (trimmed.startsWith('.') && !packageCommands.includes(cmd)) return false;

  const activeQuranSession = getSession(sender);
  if (activeQuranSession?.mode === 'quran-audio-surah') {
    const wanted = normalizeArabicName(trimmed.replace(/^سوره\s*/, '').replace(/^سورة\s*/, ''));
    const number = surahs.findIndex(([surahName]) => normalizeArabicName(surahName) === wanted) + 1;
    if (number < 1) {
      await sock.sendMessage(jid, { text: '⚠️ لم أتعرف على السورة. اكتب اسمها مثل: الفاتحة.' }, { quoted: m });
      return true;
    }
    saveSession(sender, { mode: 'quran-audio-reciter', surah: number });
    return sendReciterPicker(sock, jid, m, sender);
    return true;
  }
  if (activeQuranSession?.mode === 'quran-audio-reciter') {
    if (trimmed === 'quran:reciter:search') {
      await sock.sendMessage(jid, { text: '🔎 اكتب اسم الشيخ الذي تريد البحث عنه. مثال: بحث قارئ المنشاوي' }, { quoted: m });
      return true;
    }
    const searchText = trimmed.replace(/^بحث\s+قارئ\s*/u, '').trim();
    if (trimmed === 'quran:reciter:next' || trimmed === 'quran:reciter:previous') {
      const nextPage = Math.max(0, Number(activeQuranSession.page || 0) + (trimmed.endsWith(':next') ? 1 : -1));
      return sendReciterPicker(sock, jid, m, sender, nextPage);
    }
    if (trimmed.startsWith('بحث قارئ ')) {
      const matches = reciters.filter(item => normalizeArabicName(item.name).includes(normalizeArabicName(searchText)) || item.aliases.some(alias => normalizeArabicName(alias).includes(normalizeArabicName(searchText))));
      if (!matches.length) {
        await sock.sendMessage(jid, { text: 'لم أجد قارئًا بهذا الاسم. جرّب اسمًا آخر أو اختر من القائمة.' }, { quoted: m });
        return true;
      }
      await sock.sendMessage(jid, { text: '🎙️ القراء المطابقون:\n' + matches.map(item => '• ' + item.name).join('\n') + '\n\nأرسل اسم القارئ للاختيار.' }, { quoted: m });
      return true;
    }
    const wanted = normalizeArabicName(trimmed);
    const reciter = reciters.find((item,index) => normalizeArabicName(item.name) === wanted || item.id === trimmed || item.id === trimmed.replace('quran:reciter:','') || String(index + 1) === normalizeDigits(trimmed) || item.aliases.some(alias => normalizeArabicName(alias) === wanted));
    if (!reciter) {
      await sock.sendMessage(jid, {
        text: '⚠️ اختر رقم الشيخ أو اسمه من القائمة: ' + reciters.map((item,index) => (index+1)+'. '+item.name).join('، ')
      }, { quoted: m });
      return true;
    }
    const surahName = surahs[activeQuranSession.surah - 1]?.[0];
    clearSession(sender);
    return sendSurahAudio(sock, jid, surahName, m, reciter);
  }

  if (pendingInvite) {
    const answer = trimmed.toLowerCase();
    if (['تم', 'نعم', 'موافق', 'موافقة', 'اشترك', 'اشتراك', '1'].includes(answer)) {
      const db = getDB();
      db.users[sender] ||= { jid: sender, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
      db.users[sender].islamicPackage = { id: 'taat-allah', name: 'طاعة الله', activatedAt: new Date().toISOString(), active: true, prayerEnabled: false };
      delete db.packageInvites?.[pendingInvite[0]];
      saveDB(db);
      saveSession(sender, { mode: 'package-prayer-choice' });
      await sock.sendMessage(jid, { text: '✅ تم قبول دعوتك والاشتراك في باقة 🌿 طاعة الله مجانًا.\n\n🕌 هل تريد تفعيل تذكيرات الصلاة الاختيارية؟ اكتب نعم أو لا.' }, { quoted: m });
      return true;
    }
    if (['لا', 'لا شكرا', 'لا شكرًا', 'رفض', 'no', '0'].includes(answer)) {
      const db = getDB();
      delete db.packageInvites?.[pendingInvite[0]];
      saveDB(db);
      await sock.sendMessage(jid, { text: 'تم تسجيل رفض الدعوة. لن يتم تفعيل أي خدمة على حسابك.' }, { quoted: m });
      return true;
    }
    await sock.sendMessage(jid, { text: '📩 للقبول اكتب «تم»، وللرفض اكتب «لا».' }, { quoted: m });
    return true;
  }

  const session = getSession(sender);
  if (session?.mode === 'package-prayer-choice') {
    const answer = trimmed.toLowerCase();
    if (['لا', 'لا شكرا', 'لا شكرًا', 'no', '0'].includes(answer)) {
      const db = getDB(); db.users[sender].islamicPackage.prayerEnabled = false; saveDB(db); clearSession(sender);
      await sock.sendMessage(jid, { text: '✅ تم الاشتراك في باقة طاعة الله. تذكيرات الصلاة متوقفة ويمكنك تفعيلها لاحقًا.' }, { quoted: m }); return true;
    }
    if (['نعم', 'ايوه', 'أيوه', 'اه', 'أه', 'yes', '1'].includes(answer)) {
      saveSession(sender, { mode: 'wake-time' });
      await sock.sendMessage(jid, { text: '🌅 اكتب وقت استيقاظك بصيغة 24 ساعة، مثال: 06:30' }, { quoted: m }); return true;
    }
    await sock.sendMessage(jid, { text: 'اكتب نعم لتفعيل التذكيرات أو لا لتخطيها.' }, { quoted: m }); return true;
  }
  if (session?.mode === 'wake-time') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب الوقت بصيغة HH:MM مثل 06:30.' }, { quoted: m }); return true;
    }
    const db = getDB(); db.users[sender].islamicPackage.wakeTime = trimmed; saveDB(db);
    saveSession(sender, { mode: 'sleep-time' });
    await sock.sendMessage(jid, { text: '🌙 اكتب وقت نومك بصيغة 24 ساعة، مثال: 23:00' }, { quoted: m }); return true;
  }
  if (session?.mode === 'sleep-time') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب الوقت بصيغة HH:MM مثل 23:00.' }, { quoted: m }); return true;
    }
    const db = getDB(); db.users[sender].islamicPackage.sleepTime = trimmed;
    db.users[sender].islamicPackage.prayerEnabled = true; saveDB(db); clearSession(sender);
    await sock.sendMessage(jid, { text: '✅ تم تفعيل باقة طاعة الله وتذكيرات الصلاة والأدعية التلقائية.\n🌅 الاستيقاظ: ' + db.users[sender].islamicPackage.wakeTime + '\n🌙 النوم: ' + trimmed + '\n🕌 ستصلك رسالة عند دخول وقت كل صلاة.' }, { quoted: m }); return true;
  }

  if (/^\d+(?:-\d+)?$/.test(numericText)) {
    const session = getSession(sender);
    if (!session) return false;
    const number = Number(numericText);
    if (session.mode === 'package-select') {
      if (number !== 1) { await sock.sendMessage(jid, { text: '⚠️ الاختيار المتاح حاليًا هو 1 — طاعة الله.' }, { quoted: m }); return true; }
      saveSession(sender, { mode: 'package-confirm' });
      await sock.sendMessage(jid, { text: packageDetails() }, { quoted: m }); return true;
    }
    if (session.mode === 'package-confirm') {
      if (number !== 1) { clearSession(sender); await sock.sendMessage(jid, { text: 'تم إلغاء الاشتراك. يمكنك الرجوع إلى .الباقات في أي وقت.' }, { quoted: m }); return true; }
      const db = getDB(); db.users[sender] ||= { jid: sender, nickname: 'عضو جديد' };
      db.users[sender].islamicPackage = { id: 'taat-allah', name: 'طاعة الله', activatedAt: new Date().toISOString(), active: true, prayerEnabled: false };
      saveDB(db); saveSession(sender, { mode: 'package-prayer-choice' });
      await sock.sendMessage(jid, { text: '✅ تم الاشتراك في باقة 🌿 طاعة الله مجانًا.\n\n🕌 هل تريد تفعيل نظام الصلاة الاختياري؟\nسيطلب منك وقت الاستيقاظ والنوم لإرسال الأدعية تلقائيًا.\n\nاكتب نعم أو لا.' }, { quoted: m }); return true;
    }
    if (session.mode === 'quran-mode-select') {
      if (number === 1) {
        saveSession(sender, { mode: 'quran-audio-surah' });
        await sock.sendMessage(jid, { text: '🎧 اكتب اسم السورة التي تريد سماعها.' }, { quoted: m });
        return true;
      }
      if (number === 2) {
        saveSession(sender, { mode: 'quran-select' });
        await sock.sendMessage(jid, { text: '📖 فهرس سور القرآن الكريم (114 سورة)\n\n' + surahList() + '\n\nاكتب رقم السورة، وبعدها اختر آية محددة أو مدى آيات أو السورة كاملة.' }, { quoted: m });
        return true;
      }
      await sock.sendMessage(jid, { text: '⚠️ اختر 1 للصوت أو 2 للنص.' }, { quoted: m });
      return true;
    }
    if ((session.mode === 'quran-select' || session.mode === 'tafsir-select') && /^\d+$/.test(numericText)) {
      if (number < 1 || number > 114) { await sock.sendMessage(jid, { text: '⚠️ اكتب رقمًا من 1 إلى 114.' }, { quoted: m }); return true; }
      const tafsir = session.mode === 'tafsir-select';
      saveSession(sender, { mode: tafsir ? 'tafsir-verse-select' : 'quran-verse-select', surah: number });
      await sock.sendMessage(jid, { text: '📖 اختر الآيات المطلوبة من سورة ' + surahs[number - 1][0] + ':\n• اكتب 0 لعرض السورة كاملة.\n• اكتب رقم آية واحدة، مثل 5.\n• أو مدى آيات، مثل 5-12.' }, { quoted: m }); return true;
    }
    if (session.mode === 'quran-verse-select' || session.mode === 'tafsir-verse-select') {
      const match = numericText.match(/^(\d+)(?:-(\d+))?$/);
      const info = surahs[session.surah - 1];
      let fromAyah = Number(match?.[1]), toAyah = match?.[2] ? Number(match[2]) : fromAyah;
      if (fromAyah === 0 && !match?.[2]) { fromAyah = 1; toAyah = info[1]; }
      if (!match || fromAyah < 1 || toAyah < fromAyah || toAyah > info[1]) {
        await sock.sendMessage(jid, { text: '⚠️ اختيار غير صحيح. اكتب 0 للسورة كاملة أو رقم آية أو مدى مثل 3-8.' }, { quoted: m }); return true;
      }
      const tafsir = session.mode === 'tafsir-verse-select';
      clearSession(sender);
      try { await showSurah(sock, jid, session.surah, tafsir, m, fromAyah, toAyah); }
      catch (error) { console.error('Islamic content:', error?.stack || error?.message || error); await sock.sendMessage(jid, { text: '❌ تعذر جلب المحتوى الآن. تحقق من اتصال الاستضافة وحاول مرة أخرى.' }, { quoted: m }); }
      return true;
    }
    if (session.mode === 'dua-select') {
      const item = duas[number - 1];
      if (!item) { await sock.sendMessage(jid, { text: '⚠️ اختر رقمًا من 1 إلى ' + duas.length + '.' }, { quoted: m }); return true; }
      clearSession(sender);
      await sock.sendMessage(jid, { text: '🤲 ' + item[0] + '\n\n' + item[1] + '\n\n📚 المصدر: ' + item[2] }, { quoted: m }); return true;
    }
  }
  return false;
}
