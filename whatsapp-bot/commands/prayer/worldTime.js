import fs from 'node:fs';
import { getDB, getUser, saveDB } from '../../database/db.js';

const regions = [
  { id: 'north-africa', name: 'شمال أفريقيا' },
  { id: 'levant', name: 'بلاد الشام والعراق' },
  { id: 'gulf', name: 'الخليج والجزيرة العربية' },
  { id: 'east-africa', name: 'شرق أفريقيا' }
];

const countries = [
  { id:'EG', region:'north-africa', name:'مصر', country:'Egypt', cities:[['القاهرة','Africa/Cairo','Cairo'],['الجيزة','Africa/Cairo','Giza'],['الإسكندرية','Africa/Cairo','Alexandria'],['القليوبية','Africa/Cairo','Qalyubia'],['البحيرة','Africa/Cairo','Beheira'],['مطروح','Africa/Cairo','Matrouh'],['كفر الشيخ','Africa/Cairo','Kafr El Sheikh'],['الغربية','Africa/Cairo','Gharbia'],['المنوفية','Africa/Cairo','Monufia'],['الدقهلية','Africa/Cairo','Dakahlia'],['دمياط','Africa/Cairo','Damietta'],['الشرقية','Africa/Cairo','Sharqia'],['بورسعيد','Africa/Cairo','Port Said'],['الإسماعيلية','Africa/Cairo','Ismailia'],['السويس','Africa/Cairo','Suez'],['شمال سيناء','Africa/Cairo','North Sinai'],['جنوب سيناء','Africa/Cairo','South Sinai'],['الفيوم','Africa/Cairo','Faiyum'],['بني سويف','Africa/Cairo','Beni Suef'],['المنيا','Africa/Cairo','Minya'],['أسيوط','Africa/Cairo','Asyut'],['سوهاج','Africa/Cairo','Sohag'],['قنا','Africa/Cairo','Qena'],['الأقصر','Africa/Cairo','Luxor'],['أسوان','Africa/Cairo','Aswan'],['البحر الأحمر','Africa/Cairo','Red Sea'],['الوادي الجديد','Africa/Cairo','New Valley']] },
  { id:'LY', region:'north-africa', name:'ليبيا', country:'Libya', cities:[['طرابلس','Africa/Tripoli','Tripoli'],['بنغازي','Africa/Tripoli','Benghazi'],['مصراتة','Africa/Tripoli','Misrata']] },
  { id:'TN', region:'north-africa', name:'تونس', country:'Tunisia', cities:[['تونس','Africa/Tunis','Tunis'],['صفاقس','Africa/Tunis','Sfax'],['سوسة','Africa/Tunis','Sousse']] },
  { id:'DZ', region:'north-africa', name:'الجزائر', country:'Algeria', cities:[['الجزائر','Africa/Algiers','Algiers'],['وهران','Africa/Algiers','Oran'],['قسنطينة','Africa/Algiers','Constantine']] },
  { id:'MA', region:'north-africa', name:'المغرب', country:'Morocco', cities:[['الرباط','Africa/Casablanca','Rabat'],['الدار البيضاء','Africa/Casablanca','Casablanca'],['مراكش','Africa/Casablanca','Marrakesh'],['طنجة','Africa/Casablanca','Tangier']] },
  { id:'MR', region:'north-africa', name:'موريتانيا', country:'Mauritania', cities:[['نواكشوط','Africa/Nouakchott','Nouakchott'],['نواذيبو','Africa/Nouakchott','Nouadhibou']] },
  { id:'JO', region:'levant', name:'الأردن', country:'Jordan', cities:[['عمّان','Asia/Amman','Amman'],['إربد','Asia/Amman','Irbid'],['العقبة','Asia/Amman','Aqaba']] },
  { id:'LB', region:'levant', name:'لبنان', country:'Lebanon', cities:[['بيروت','Asia/Beirut','Beirut'],['طرابلس','Asia/Beirut','Tripoli'],['صيدا','Asia/Beirut','Sidon']] },
  { id:'PS', region:'levant', name:'فلسطين', country:'Palestine', cities:[['القدس','Asia/Hebron','Jerusalem'],['غزة','Asia/Gaza','Gaza'],['رام الله','Asia/Hebron','Ramallah']] },
  { id:'SY', region:'levant', name:'سوريا', country:'Syria', cities:[['دمشق','Asia/Damascus','Damascus'],['حلب','Asia/Damascus','Aleppo'],['اللاذقية','Asia/Damascus','Latakia']] },
  { id:'IQ', region:'levant', name:'العراق', country:'Iraq', cities:[['بغداد','Asia/Baghdad','Baghdad'],['البصرة','Asia/Baghdad','Basra'],['الموصل','Asia/Baghdad','Mosul'],['أربيل','Asia/Baghdad','Erbil']] },
  { id:'SA', region:'gulf', name:'السعودية', country:'Saudi Arabia', cities:[['الرياض','Asia/Riyadh','Riyadh'],['مكة المكرمة','Asia/Riyadh','Mecca'],['جدة','Asia/Riyadh','Jeddah'],['الدمام','Asia/Riyadh','Dammam'],['المدينة المنورة','Asia/Riyadh','Medina']] },
  { id:'AE', region:'gulf', name:'الإمارات', country:'United Arab Emirates', cities:[['أبوظبي','Asia/Dubai','Abu Dhabi'],['دبي','Asia/Dubai','Dubai'],['الشارقة','Asia/Dubai','Sharjah']] },
  { id:'QA', region:'gulf', name:'قطر', country:'Qatar', cities:[['الدوحة','Asia/Qatar','Doha'],['الوكرة','Asia/Qatar','Al Wakrah']] },
  { id:'KW', region:'gulf', name:'الكويت', country:'Kuwait', cities:[['مدينة الكويت','Asia/Kuwait','Kuwait City'],['الجهراء','Asia/Kuwait','Al Jahra']] },
  { id:'BH', region:'gulf', name:'البحرين', country:'Bahrain', cities:[['المنامة','Asia/Bahrain','Manama'],['المحرق','Asia/Bahrain','Muharraq']] },
  { id:'OM', region:'gulf', name:'عُمان', country:'Oman', cities:[['مسقط','Asia/Muscat','Muscat'],['صلالة','Asia/Muscat','Salalah'],['صحار','Asia/Muscat','Sohar']] },
  { id:'YE', region:'gulf', name:'اليمن', country:'Yemen', cities:[['صنعاء','Asia/Aden','Sanaa'],['عدن','Asia/Aden','Aden'],['تعز','Asia/Aden','Taiz']] },
  { id:'SD', region:'east-africa', name:'السودان', country:'Sudan', cities:[['الخرطوم','Africa/Khartoum','Khartoum'],['أم درمان','Africa/Khartoum','Omdurman'],['بورتسودان','Africa/Khartoum','Port Sudan']] },
  { id:'SO', region:'east-africa', name:'الصومال', country:'Somalia', cities:[['مقديشو','Africa/Mogadishu','Mogadishu'],['هرجيسا','Africa/Mogadishu','Hargeisa']] },
  { id:'DJ', region:'east-africa', name:'جيبوتي', country:'Djibouti', cities:[['جيبوتي','Africa/Djibouti','Djibouti']] },
  { id:'KM', region:'east-africa', name:'جزر القمر', country:'Comoros', cities:[['موروني','Indian/Comoro','Moroni']] }
];

const administrativeDivisions = {
  EG: ['القاهرة','الجيزة','الإسكندرية','الدقهلية','البحر الأحمر','البحيرة','الفيوم','الغربية','الإسماعيلية','المنوفية','المنيا','القليوبية','الوادي الجديد','السويس','أسوان','أسيوط','بني سويف','بورسعيد','دمياط','الشرقية','جنوب سيناء','كفر الشيخ','مطروح','الأقصر','قنا','شمال سيناء','سوهاج'],
  LY: ['طرابلس','بنغازي','مصراتة','الجبل الأخضر','الجبل الغربي','المرقب','المرج','الواحات','النقاط الخمس','الزاوية','الكفرة','سرت','سبها','وادي الحياة','وادي الشاطئ','غات','الجفرة','درنة','طبرق','نالوت','أوباري','بني وليد'],
  TN: ['تونس','أريانة','بن عروس','منوبة','نابل','زغوان','بنزرت','باجة','جندوبة','الكاف','سليانة','سوسة','المنستير','المهدية','صفاقس','القيروان','القصرين','سيدي بوزيد','قابس','مدنين','تطاوين','قفصة','توزر','قبلي'],
  DZ: ['أدرار','الشلف','الأغواط','أم البواقي','باتنة','بجاية','بسكرة','بشار','البليدة','البويرة','تمنراست','تبسة','تلمسان','تيارت','تيزي وزو','الجزائر','الجلفة','جيجل','سطيف','سعيدة','سكيكدة','سيدي بلعباس','عنابة','قالمة','قسنطينة','المدية','مستغانم','المسيلة','معسكر','ورقلة','وهران','البيض','إليزي','برج بوعريريج','بومرداس','الطارف','تندوف','تيسمسيلت','الوادي','خنشلة','سوق أهراس','تيبازة','ميلة','عين الدفلى','النعامة','عين تموشنت','غرداية','غليزان','تيميمون','برج باجي مختار','أولاد جلال','بني عباس','عين صالح','عين قزام','تقرت','جانت','المغير','المنيعة'],
  MA: ['طنجة تطوان الحسيمة','الشرق','فاس مكناس','الرباط سلا القنيطرة','بني ملال خنيفرة','الدار البيضاء سطات','مراكش آسفي','درعة تافيلالت','سوس ماسة','كلميم واد نون','العيون الساقية الحمراء','الداخلة وادي الذهب'],
  MR: ['الحوض الشرقي','الحوض الغربي','لعصابة','كوركول','لبراكنة','ترارزة','آدرار','داخلت نواذيبو','تكانت','كيديماغا','تيرس زمور','إينشيري','نواكشوط الشمالية','نواكشوط الغربية','نواكشوط الجنوبية'],
  JO: ['عمّان','إربد','الزرقاء','البلقاء','المفرق','جرش','عجلون','مادبا','الكرك','الطفيلة','معان','العقبة'],
  LB: ['بيروت','جبل لبنان','الشمال','عكار','البقاع','بعلبك الهرمل','الجنوب','النبطية'],
  PS: ['القدس','جنين','طوباس','طولكرم','نابلس','قلقيلية','سلفيت','رام الله والبيرة','أريحا والأغوار','بيت لحم','الخليل','شمال غزة','غزة','دير البلح','خان يونس','رفح'],
  SY: ['دمشق','ريف دمشق','القنيطرة','درعا','السويداء','حمص','حماة','اللاذقية','طرطوس','إدلب','حلب','الرقة','دير الزور','الحسكة'],
  IQ: ['بغداد','البصرة','نينوى','أربيل','السليمانية','دهوك','كركوك','ديالى','الأنبار','بابل','كربلاء','النجف','القادسية','المثنى','ذي قار','ميسان','واسط','صلاح الدين','حلبجة'],
  SA: ['الرياض','مكة المكرمة','المدينة المنورة','القصيم','المنطقة الشرقية','عسير','تبوك','حائل','الحدود الشمالية','جازان','نجران','الباحة','الجوف'],
  AE: ['أبوظبي','دبي','الشارقة','عجمان','أم القيوين','رأس الخيمة','الفجيرة'],
  QA: ['الدوحة','الريان','الوكرة','أم صلال','الخور والذخيرة','الشمال','الظعاين','الشحانية'],
  KW: ['العاصمة','حولي','الفروانية','الأحمدي','الجهراء','مبارك الكبير'],
  BH: ['العاصمة','المحرق','الشمالية','الجنوبية'],
  OM: ['مسقط','ظفار','مسندم','البريمي','الداخلية','شمال الباطنة','جنوب الباطنة','شمال الشرقية','جنوب الشرقية','الظاهرة','الوسطى'],
  YE: ['صنعاء','عدن','تعز','الحديدة','إب','ذمار','حضرموت','شبوة','أبين','لحج','الضالع','المهرة','مأرب','الجوف','صعدة','حجة','عمران','المحويت','ريمة','سقطرى','البيضاء','أمانة العاصمة'],
  SD: ['الخرطوم','الجزيرة','القضارف','كسلا','البحر الأحمر','نهر النيل','الشمالية','النيل الأبيض','النيل الأزرق','سنار','شمال كردفان','جنوب كردفان','غرب كردفان','شمال دارفور','جنوب دارفور','شرق دارفور','وسط دارفور','غرب دارفور'],
  SO: ['أودل','أوغادين','باري','باي','بنادر','جلجدود','جدو','هيران','جوبا السفلى','جوبا الوسطى','جوبا العليا','مدج','نوغال','سناج','شبيلي الوسطى','شبيلي السفلى','سول','توجذير'],
  DJ: ['مدينة جيبوتي','علي صبيح','أرتا','دخل','أوبوك','تاجورة'],
  KM: ['القمر الكبرى','أنجوان','موهيلي']
};
for (const country of countries) {
  const names = administrativeDivisions[country.id] || [];
  const timezone = country.cities[0]?.[1] || 'Africa/Cairo';
  const prayerCity = country.cities[0]?.[2] || country.country;
  const existing = new Set(country.cities.map(city => city[0]));
  for (const name of names) if (!existing.has(name)) country.cities.push([name, timezone, prayerCity]);
}


const regionById = id => regions.find(item => item.id === id);
const countryById = id => countries.find(item => item.id === id);
const normalizeDigits = value => String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
const normalizeSearch = value => String(value || '').normalize('NFKD').toLocaleLowerCase('ar')
  .replace(/\p{M}/gu, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[_/.-]+/g, ' ').replace(/\s+/g, ' ').trim();
const validZone = zone => {
  if (typeof zone !== 'string' || !zone.trim()) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
};

const worldCountries = new Map();
const displayArabicCountry = new Intl.DisplayNames(['ar'], { type: 'region' });
const displayEnglishCountry = new Intl.DisplayNames(['en'], { type: 'region' });

function loadIanaZones() {
  let contents = '';
  for (const file of ['/usr/share/zoneinfo/zone.tab', '/usr/share/zoneinfo/zone1970.tab']) {
    try { contents = fs.readFileSync(file, 'utf8'); break; } catch {}
  }
  if (!contents) return [];
  const entries = [];
  for (const line of contents.split(/\r?\n/)) {
    if (!line || line.startsWith('#')) continue;
    const fields = line.split('\t');
    if (fields.length < 3) continue;
    const timezone = fields[2].trim();
    if (!validZone(timezone)) continue;
    for (const rawCode of fields[0].split(',')) {
      const countryCode = rawCode.trim().toUpperCase();
      if (!/^[A-Z]{2}$/.test(countryCode)) continue;
      let country = worldCountries.get(countryCode);
      if (!country) {
        let name = countryCode;
        let englishName = countryCode;
        try { name = displayArabicCountry.of(countryCode) || countryCode; } catch {}
        try { englishName = displayEnglishCountry.of(countryCode) || countryCode; } catch {}
        country = { id: countryCode, name, englishName };
        worldCountries.set(countryCode, country);
      }
      entries.push({ countryCode, timezone });
    }
  }
  return entries;
}

const worldTimeEntries = loadIanaZones();

function zoneCity(timezone) {
  return timezone.split('/').at(-1).replaceAll('_', ' ');
}

function searchWorldTimeEntries(query) {
  const needle = normalizeSearch(query);
  if (!needle) return [];
  const terms = needle.split(' ');
  return worldTimeEntries.filter(entry => {
    const country = worldCountries.get(entry.countryCode);
    const searchable = normalizeSearch([
      entry.countryCode, country?.name, country?.englishName,
      entry.timezone, ...entry.timezone.split('/'), zoneCity(entry.timezone)
    ].join(' '));
    return terms.every(term => searchable.includes(term));
  });
}

export function getWorldTimeIndexSummary() {
  return { countries: worldCountries.size, timezones: worldTimeEntries.length };
}

export function searchWorldTimeLocations(query) {
  return searchWorldTimeEntries(query).map(entry => {
    const country = worldCountries.get(entry.countryCode);
    return { countryCode: entry.countryCode, country: country.name, countryEnglish: country.englishName,
      city: zoneCity(entry.timezone), timezone: entry.timezone };
  });
}

function senderOf(message) {
  const jid = message.key.remoteJid || '';
  if (jid.endsWith('@g.us')) {
    return message.key.participantPn || message.key.participantAlt || message.key.participant ||
      message.key.senderPn || jid;
  }
  return message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn ||
    message.key.participantAlt || message.key.participant || jid;
}

async function showList(sock, jid, title, description, rows) {
  const safeRows = rows.slice(0, 10).map(row => ({
    id: row.id, title: row.title.slice(0, 24),
    ...(row.description ? { description: row.description.slice(0, 72) } : {})
  }));
  try {
    const { sendList } = await import('baileys-buttons');
    await sendList(sock, jid, {
      title, text: description, footer: '🌀 WABAM',
      buttonText: 'اختيار', sections: [{ title: 'الاختيارات', rows: safeRows }], ai: false
    });
  } catch (error) {
    console.warn('Timezone picker list fallback:', error?.message || error);
    await sock.sendMessage(jid, { text: description + '\n\n' + rows.map((row, index) => (index + 1) + '. ' + row.title).join('\n') + '\n\nأرسل رقم الاختيار.' });
  }
}

function timeLabel(timeZone, date = new Date()) {
  return new Intl.DateTimeFormat('ar-EG', {
    timeZone, hour: '2-digit', minute: '2-digit', hour12: true
  }).format(date);
}

async function showRegionPicker(sock, jid) {
  await showList(sock, jid, '🌍 اختر المنطقة', 'اختر المنطقة التي توجد بها دولتك، أو افتح البحث العالمي:', [...regions.map(region => ({
    id: 'worldtime:region:' + region.id, title: region.name
  })), { id: 'worldtime:world', title: '🌐 كل دول العالم — بحث' }]);
}

async function showCountryPicker(sock, jid, regionId) {
  const region = regionById(regionId);
  const list = countries.filter(country => country.region === regionId);
  if (!region || !list.length) return showRegionPicker(sock, jid);
  await showList(sock, jid, '🌐 اختر الدولة', 'المنطقة: ' + region.name + '\nاختر دولتك:', list.map(country => ({
    id: 'worldtime:country:' + country.id, title: country.name
  })));
}

function zoneEntryAt(index) {
  return Number.isInteger(index) && index >= 0 ? worldTimeEntries[index] || null : null;
}

async function showWorldResults(sock, jid, session) {
  const results = searchWorldTimeEntries(session.query || '');
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.max(0, Math.min(pageCount - 1, Number(session.resultPage) || 0));
  session.resultPage = page;
  if (!results.length) {
    await sock.sendMessage(jid, { text: '🌐 لم أجد دولة أو مدينة أو منطقة زمنية مطابقة. اكتب اسمًا آخر، مثل: Japan أو Asia/Tokyo.' });
    return;
  }
  const start = page * pageSize;
  const rows = results.slice(start, start + pageSize).map(entry => {
    const country = worldCountries.get(entry.countryCode);
    return {
      id: 'worldtime:zone:' + worldTimeEntries.indexOf(entry),
      title: zoneCity(entry.timezone),
      description: (country?.name || entry.countryCode) + ' — ' + entry.timezone
    };
  });
  if (page > 0) rows.push({ id: 'worldtime:page:' + (page - 1), title: '⬅️ السابق', description: 'الصفحة ' + page + ' من ' + pageCount });
  if (page + 1 < pageCount) rows.push({ id: 'worldtime:page:' + (page + 1), title: 'التالي ➡️', description: 'الصفحة ' + (page + 2) + ' من ' + pageCount });
  await showList(sock, jid, '🌐 نتائج التوقيت العالمي', 'البحث: ' + session.query + '\nالصفحة: ' + (page + 1) + '/' + pageCount + '\nاختر مدينة أو منطقة زمنية:', rows);
}

async function showCityPicker(sock, jid, countryId, page = 0) {
  const country = countryById(countryId);
  if (!country) return showRegionPicker(sock, jid);
  const pageSize = 8;
  const pageCount = Math.max(1, Math.ceil(country.cities.length / pageSize));
  page = Math.max(0, Math.min(pageCount - 1, Number(page) || 0));
  const start = page * pageSize;
  const rows = country.cities.slice(start, start + pageSize).map((city, offset) => ({
    id: 'worldtime:city:' + country.id + ':' + (start + offset), title: city[0], description: country.name
  }));
  if (page > 0) rows.push({ id: 'worldtime:city-page:' + country.id + ':' + (page - 1), title: '⬅️ السابق', description: 'الصفحة ' + page + ' من ' + pageCount });
  if (page + 1 < pageCount) rows.push({ id: 'worldtime:city-page:' + country.id + ':' + (page + 1), title: 'التالي ➡️', description: 'الصفحة ' + (page + 2) + ' من ' + pageCount });
  await showList(sock, jid, '📍 اختر المحافظة أو المدينة', 'الدولة: ' + country.name + '\nالصفحة: ' + (page + 1) + '/' + pageCount + '\nاختر أقرب مدينة لمكانك:', rows);
}
export function getUserTimeZone(user = {}) {
  const timezone = validZone(user.timezone) ? user.timezone : 'Africa/Cairo';
  return { timezone, city: user.timezoneCity || 'القاهرة', country: user.timezoneCountry || 'Egypt', countryName: user.timezoneCountryName || 'مصر', prayerCity: user.prayerCity || 'Cairo' };
}

export function getLocalClock(timezone, date = new Date()) {
  if (!validZone(timezone)) timezone = 'Africa/Cairo';
  return timeLabel(timezone, date);
}

export async function worldTimeCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const command = String(text || '').trim();
  const sessionKey = sender + ':' + jid;

  if (command === '.توقيت_الجروب' || String(text || '').trim() === '.توقيت الجروب') {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: 'استخدم .توقيت الجروب داخل المجموعة.' }, { quoted: message });
      return true;
    }
    let allowed = false;
    try {
      const metadata = await sock.groupMetadata(jid);
      const senderNumber = String(sender).split('@')[0].split(':')[0].replace(/\D/g, '');
      const member = (metadata.participants || []).find(item =>
        [item.id, item.phoneNumber, item.lid].filter(Boolean).some(id =>
          id === sender || String(id).split('@')[0].split(':')[0].replace(/\D/g, '') === senderNumber
        )
      );
      allowed = ['admin', 'superadmin'].includes(member?.admin);
    } catch {}
    if (!allowed) {
      await sock.sendMessage(jid, { text: '⛔ تغيير توقيت المجموعة متاح لمشرفيها فقط.' }, { quoted: message });
      return true;
    }
    const db = getDB();
    db.timezoneSessions ||= {};
    db.timezoneSessions[sessionKey] = { step: 'region', targetGroup: jid, updatedAt: Date.now() };
    saveDB(db);
    await showRegionPicker(sock, jid);
    return true;
  }

  const timezoneCommand = command.match(/^(?:\.توقيت|\.منطقتي|\.تغير التوقيت)(?:\s+([\s\S]*))?$/u);
  if (timezoneCommand) {
    const query = String(timezoneCommand[1] || '').trim();
    const db = getDB();
    db.timezoneSessions ||= {};
    db.timezoneSessions[sessionKey] = { step: query ? 'world-results' : 'region', ...(query ? { query, resultPage: 0 } : {}), updatedAt: Date.now() };
    saveDB(db);
    if (query) await showWorldResults(sock, jid, db.timezoneSessions[sessionKey]);
    else await showRegionPicker(sock, jid);
    return true;
  }

  if (command === '.وقتي' || command === '.الساعة') {
    const user = getUser(sender);
    const location = getUserTimeZone(user);
    await sock.sendMessage(jid, { text:
      '🕒 توقيتك المحلي\n📍 ' + location.city + '، ' + location.countryName +
      '\n🌍 ' + location.timezone + '\n⏰ ' + getLocalClock(location.timezone) +
      '\n\nلتغيير موقعك استخدم .توقيت'
    }, { quoted: message });
    return true;
  }

  const db = getDB();
  db.timezoneSessions ||= {};
  const session = db.timezoneSessions[sessionKey];
  if (!session) return false;
  if (Date.now() - Number(session.updatedAt || 0) > 10 * 60 * 1000) {
    delete db.timezoneSessions[sessionKey];
    saveDB(db);
    return false;
  }
  if (command === 'worldtime:cancel' || command === '.الغاء التوقيت' || command === '.الغاء_التوقيت') {
    delete db.timezoneSessions[sessionKey];
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم إلغاء اختيار التوقيت.' }, { quoted: message });
    return true;
  }

  // Leave unrelated bot commands for commandHandler; the user can resume this picker later.
  if (command.startsWith('.')) return false;
  session.updatedAt = Date.now();

  let selected = command;
  const numeric = normalizeDigits(command);
  if (/^\d{1,2}$/.test(numeric)) {
    const index = Number(numeric) - 1;
    if (session.step === 'region') selected = index === regions.length ? 'worldtime:world' : 'worldtime:region:' + (regions[index]?.id || '');
    else if (session.step === 'country') {
      const choices = countries.filter(country => country.region === session.regionId);
      selected = 'worldtime:country:' + (choices[index]?.id || '');
    } else if (session.step === 'city') selected = 'worldtime:city:' + session.countryId + ':' + ((Number(session.cityPage || 0) * 8) + index);
  }

  if (selected === 'worldtime:world' && session.step === 'region') {
    session.step = 'world-search';
    session.query = '';
    session.resultPage = 0;
    session.updatedAt = Date.now();
    saveDB(db);
    await sock.sendMessage(jid, { text: '🔎 اكتب اسم الدولة أو المدينة أو المنطقة الزمنية، مثل: Japan أو JP أو Asia/Tokyo.' }, { quoted: message });
    return true;
  }

  if (selected.startsWith('worldtime:region:') && session.step === 'region') {
    const regionId = selected.split(':')[2];
    if (!regionById(regionId)) { await showRegionPicker(sock, jid); return true; }
    session.step = 'country';
    session.regionId = regionId;
    saveDB(db);
    await showCountryPicker(sock, jid, regionId);
    return true;
  }

  if (session.step === 'world-search') {
    session.query = command;
    session.step = 'world-results';
    session.resultPage = 0;
    session.updatedAt = Date.now();
    saveDB(db);
    await showWorldResults(sock, jid, session);
    return true;
  }

  if (session.step === 'world-results' && selected.startsWith('worldtime:page:')) {
    session.resultPage = Number(selected.split(':')[2]);
    session.updatedAt = Date.now();
    saveDB(db);
    await showWorldResults(sock, jid, session);
    return true;
  }

  if (session.step === 'world-results' && selected.startsWith('worldtime:zone:')) {
    const entry = zoneEntryAt(Number(selected.split(':')[2]));
    const country = entry && worldCountries.get(entry.countryCode);
    if (!entry || !country || !validZone(entry.timezone)) {
      await showWorldResults(sock, jid, session);
      return true;
    }
    const city = zoneCity(entry.timezone);
    if (session.targetGroup) {
      const group = db.groups[session.targetGroup] ||= {};
      group.timezone = entry.timezone;
      group.timezoneCity = city;
      group.prayerCity = city;
      group.prayerCountry = country.englishName;
      group.prayerCityLabel = city + '، ' + country.name;
    } else {
      const user = getUser(sender);
      user.timezone = entry.timezone;
      user.timezoneCity = city;
      user.prayerCity = city;
      user.timezoneCountry = country.englishName;
      user.timezoneCountryName = country.name;
      user.timezoneUpdatedAt = Date.now();
      db.users[sender] = user;
    }
    delete db.timezoneSessions[sessionKey];
    saveDB(db);
    await sock.sendMessage(jid, { text:
      '✅ تم حفظ التوقيت المحلي' + (session.targetGroup ? ' للمجموعة' : ' لك') +
      '\n📍 الدولة: ' + country.name + ' (' + country.englishName + ')' +
      '\n🏙️ المدينة/المنطقة: ' + city +
      '\n🌍 المنطقة الزمنية: ' + entry.timezone +
      '\n⏰ الساعة الآن: ' + getLocalClock(entry.timezone) +
      (session.targetGroup ? '\n\nستُستخدم هذه المنطقة لمواعيد المجموعة وتنبيهات الصلاة.' : '\n\nسيُستخدم هذا التوقيت في عرض مواعيدك وتنبيهاتك الشخصية.')
    }, { quoted: message });
    return true;
  }

  if (session.step === 'world-results') {
    session.query = command;
    session.resultPage = 0;
    session.updatedAt = Date.now();
    saveDB(db);
    await showWorldResults(sock, jid, session);
    return true;
  }

  if (selected.startsWith('worldtime:country:') && session.step === 'country') {
    const countryId = selected.split(':')[2];
    const country = countryById(countryId);
    if (!country || country.region !== session.regionId) {
      await showCountryPicker(sock, jid, session.regionId);
      return true;
    }
    session.step = 'city';
    session.countryId = countryId;
    saveDB(db);
    await showCityPicker(sock, jid, countryId);
    return true;
  }

  if (selected.startsWith('worldtime:city-page:') && session.step === 'city') {
    const [, , countryId, pageValue] = selected.split(':');
    if (countryId !== session.countryId) {
      await showCityPicker(sock, jid, session.countryId, session.cityPage || 0);
      return true;
    }
    session.cityPage = Math.max(0, Number(pageValue) || 0);
    saveDB(db);
    await showCityPicker(sock, jid, session.countryId, session.cityPage);
    return true;
  }

  if (selected.startsWith('worldtime:city:') && session.step === 'city') {
    const [, , countryId, indexValue] = selected.split(':');
    const country = countryById(countryId);
    const city = country?.cities[Number(indexValue)];
    if (!country || countryId !== session.countryId || !city || !validZone(city[1])) {
      await showCityPicker(sock, jid, session.countryId, session.cityPage || 0);
      return true;
    }
    if (session.targetGroup) {
      const group = db.groups[session.targetGroup] ||= {};
      group.timezone = city[1];
      group.timezoneCity = city[0];
      group.prayerCity = city[2] || country.cities[0][2] || 'Cairo';
      group.prayerCountry = country.country;
      group.prayerCityLabel = city[0];
    } else {
      const user = getUser(sender);
      user.timezone = city[1];
      user.timezoneCity = city[0];
      user.prayerCity = city[2] || country.cities[0][2] || 'Cairo';
      user.timezoneCountry = country.country;
      user.timezoneCountryName = country.name;
      user.timezoneUpdatedAt = Date.now();
      db.users[sender] = user;
    }
    delete db.timezoneSessions[sessionKey];
    saveDB(db);
    await sock.sendMessage(jid, { text:
      '✅ تم حفظ التوقيت المحلي' + (session.targetGroup ? ' للمجموعة' : ' لك') +
      '\n📍 الدولة: ' + country.name +
      '\n🏙️ المدينة: ' + city[0] +
      '\n🌍 المنطقة الزمنية: ' + city[1] +
      '\n⏰ الساعة الآن: ' + getLocalClock(city[1]) +
      (session.targetGroup ? '\n\nستُستخدم هذه المنطقة لمواعيد المجموعة وتنبيهات الصلاة.' : '\n\nسيُستخدم هذا التوقيت في عرض مواعيدك وتنبيهاتك الشخصية.')
    }, { quoted: message });
    return true;
  }

  if (session.step === 'region') await showRegionPicker(sock, jid);
  else if (session.step === 'country') await showCountryPicker(sock, jid, session.regionId);
  else await showCityPicker(sock, jid, session.countryId, session.cityPage || 0);
  return true;
}
