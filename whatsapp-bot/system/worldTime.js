import { getDB, getUser, saveDB } from '../database/db.js';

const regions = [
  { id: 'north-africa', name: 'شمال أفريقيا' },
  { id: 'levant', name: 'بلاد الشام والعراق' },
  { id: 'gulf', name: 'الخليج والجزيرة العربية' },
  { id: 'east-africa', name: 'شرق أفريقيا' }
];

const countries = [
  { id:'EG', region:'north-africa', name:'مصر', country:'Egypt', cities:[['القاهرة','Africa/Cairo'],['الإسكندرية','Africa/Cairo'],['سوهاج','Africa/Cairo'],['أسوان','Africa/Cairo'],['المنصورة','Africa/Cairo']] },
  { id:'LY', region:'north-africa', name:'ليبيا', country:'Libya', cities:[['طرابلس','Africa/Tripoli'],['بنغازي','Africa/Tripoli'],['مصراتة','Africa/Tripoli']] },
  { id:'TN', region:'north-africa', name:'تونس', country:'Tunisia', cities:[['تونس','Africa/Tunis'],['صفاقس','Africa/Tunis'],['سوسة','Africa/Tunis']] },
  { id:'DZ', region:'north-africa', name:'الجزائر', country:'Algeria', cities:[['الجزائر','Africa/Algiers'],['وهران','Africa/Algiers'],['قسنطينة','Africa/Algiers']] },
  { id:'MA', region:'north-africa', name:'المغرب', country:'Morocco', cities:[['الرباط','Africa/Casablanca'],['الدار البيضاء','Africa/Casablanca'],['مراكش','Africa/Casablanca'],['طنجة','Africa/Casablanca']] },
  { id:'MR', region:'north-africa', name:'موريتانيا', country:'Mauritania', cities:[['نواكشوط','Africa/Nouakchott'],['نواذيبو','Africa/Nouakchott']] },
  { id:'JO', region:'levant', name:'الأردن', country:'Jordan', cities:[['عمّان','Asia/Amman'],['إربد','Asia/Amman'],['العقبة','Asia/Amman']] },
  { id:'LB', region:'levant', name:'لبنان', country:'Lebanon', cities:[['بيروت','Asia/Beirut'],['طرابلس','Asia/Beirut'],['صيدا','Asia/Beirut']] },
  { id:'PS', region:'levant', name:'فلسطين', country:'Palestine', cities:[['القدس','Asia/Hebron'],['غزة','Asia/Gaza'],['رام الله','Asia/Hebron']] },
  { id:'SY', region:'levant', name:'سوريا', country:'Syria', cities:[['دمشق','Asia/Damascus'],['حلب','Asia/Damascus'],['اللاذقية','Asia/Damascus']] },
  { id:'IQ', region:'levant', name:'العراق', country:'Iraq', cities:[['بغداد','Asia/Baghdad'],['البصرة','Asia/Baghdad'],['الموصل','Asia/Baghdad'],['أربيل','Asia/Baghdad']] },
  { id:'SA', region:'gulf', name:'السعودية', country:'Saudi Arabia', cities:[['الرياض','Asia/Riyadh'],['مكة المكرمة','Asia/Riyadh'],['جدة','Asia/Riyadh'],['الدمام','Asia/Riyadh'],['المدينة المنورة','Asia/Riyadh']] },
  { id:'AE', region:'gulf', name:'الإمارات', country:'United Arab Emirates', cities:[['أبوظبي','Asia/Dubai'],['دبي','Asia/Dubai'],['الشارقة','Asia/Dubai']] },
  { id:'QA', region:'gulf', name:'قطر', country:'Qatar', cities:[['الدوحة','Asia/Qatar'],['الوكرة','Asia/Qatar']] },
  { id:'KW', region:'gulf', name:'الكويت', country:'Kuwait', cities:[['مدينة الكويت','Asia/Kuwait'],['الجهراء','Asia/Kuwait']] },
  { id:'BH', region:'gulf', name:'البحرين', country:'Bahrain', cities:[['المنامة','Asia/Bahrain'],['المحرق','Asia/Bahrain']] },
  { id:'OM', region:'gulf', name:'عُمان', country:'Oman', cities:[['مسقط','Asia/Muscat'],['صلالة','Asia/Muscat'],['صحار','Asia/Muscat']] },
  { id:'YE', region:'gulf', name:'اليمن', country:'Yemen', cities:[['صنعاء','Asia/Aden'],['عدن','Asia/Aden'],['تعز','Asia/Aden']] },
  { id:'SD', region:'east-africa', name:'السودان', country:'Sudan', cities:[['الخرطوم','Africa/Khartoum'],['أم درمان','Africa/Khartoum'],['بورتسودان','Africa/Khartoum']] },
  { id:'SO', region:'east-africa', name:'الصومال', country:'Somalia', cities:[['مقديشو','Africa/Mogadishu'],['هرجيسا','Africa/Mogadishu']] },
  { id:'DJ', region:'east-africa', name:'جيبوتي', country:'Djibouti', cities:[['جيبوتي','Africa/Djibouti']] },
  { id:'KM', region:'east-africa', name:'جزر القمر', country:'Comoros', cities:[['موروني','Indian/Comoro']] }
];

const regionById = id => regions.find(item => item.id === id);
const countryById = id => countries.find(item => item.id === id);
const normalizeDigits = value => String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
const validZone = zone => {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); return true; } catch { return false; }
};

function senderOf(message) {
  return message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn ||
    message.key.participantAlt || message.key.participant || message.key.remoteJid;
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
  await showList(sock, jid, '🌍 اختر المنطقة', 'اختر المنطقة التي توجد بها دولتك:', regions.map(region => ({
    id: 'worldtime:region:' + region.id, title: region.name
  })));
}

async function showCountryPicker(sock, jid, regionId) {
  const region = regionById(regionId);
  const list = countries.filter(country => country.region === regionId);
  if (!region || !list.length) return showRegionPicker(sock, jid);
  await showList(sock, jid, '🌐 اختر الدولة', 'المنطقة: ' + region.name + '\nاختر دولتك:', list.map(country => ({
    id: 'worldtime:country:' + country.id, title: country.name
  })));
}

async function showCityPicker(sock, jid, countryId) {
  const country = countryById(countryId);
  if (!country) return showRegionPicker(sock, jid);
  await showList(sock, jid, '📍 اختر المحافظة أو المدينة', 'الدولة: ' + country.name + '\nاختر أقرب مدينة لمكانك:', country.cities.map((city, index) => ({
    id: 'worldtime:city:' + country.id + ':' + index, title: city[0], description: country.name
  })));
}

export function getUserTimeZone(user = {}) {
  const timezone = validZone(user.timezone) ? user.timezone : 'Africa/Cairo';
  return { timezone, city: user.timezoneCity || 'القاهرة', country: user.timezoneCountry || 'Egypt' };
}

export function getLocalClock(timezone, date = new Date()) {
  if (!validZone(timezone)) timezone = 'Africa/Cairo';
  return timeLabel(timezone, date);
}

export async function worldTimeCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const command = String(text || '').trim();

  if (command === '.توقيت' || command === '.منطقتي') {
    const db = getDB();
    db.timezoneSessions ||= {};
    db.timezoneSessions[sender] = { step: 'region', updatedAt: Date.now() };
    saveDB(db);
    await showRegionPicker(sock, jid);
    return true;
  }

  if (command === '.وقتي' || command === '.الساعة') {
    const user = getUser(sender);
    const location = getUserTimeZone(user);
    await sock.sendMessage(jid, { text:
      '🕒 توقيتك المحلي\n📍 ' + location.city + '، ' + location.country +
      '\n🌍 ' + location.timezone + '\n⏰ ' + getLocalClock(location.timezone) +
      '\n\nلتغيير موقعك استخدم .توقيت'
    }, { quoted: message });
    return true;
  }

  const db = getDB();
  db.timezoneSessions ||= {};
  const session = db.timezoneSessions[sender];
  if (!session) return false;

  if (command === 'worldtime:cancel' || command === '.الغاء_التوقيت') {
    delete db.timezoneSessions[sender];
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم إلغاء اختيار التوقيت.' }, { quoted: message });
    return true;
  }

  let selected = command;
  const numeric = normalizeDigits(command);
  if (/^\d{1,2}$/.test(numeric)) {
    const index = Number(numeric) - 1;
    if (session.step === 'region') selected = 'worldtime:region:' + (regions[index]?.id || '');
    else if (session.step === 'country') {
      const choices = countries.filter(country => country.region === session.regionId);
      selected = 'worldtime:country:' + (choices[index]?.id || '');
    } else if (session.step === 'city') selected = 'worldtime:city:' + session.countryId + ':' + index;
  }

  if (selected.startsWith('worldtime:region:') && session.step === 'region') {
    const regionId = selected.split(':')[2];
    if (!regionById(regionId)) {
      await showRegionPicker(sock, jid);
      return true;
    }
    session.step = 'country';
    session.regionId = regionId;
    saveDB(db);
    await showCountryPicker(sock, jid, regionId);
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

  if (selected.startsWith('worldtime:city:') && session.step === 'city') {
    const [, , countryId, indexValue] = selected.split(':');
    const country = countryById(countryId);
    const city = country?.cities[Number(indexValue)];
    if (!country || countryId !== session.countryId || !city || !validZone(city[1])) {
      await showCityPicker(sock, jid, session.countryId);
      return true;
    }
    const user = getUser(sender);
    user.timezone = city[1];
    user.timezoneCity = city[0];
    user.timezoneCountry = country.country;
    user.timezoneCountryName = country.name;
    user.timezoneUpdatedAt = Date.now();
    db.users[sender] = user;
    delete db.timezoneSessions[sender];
    saveDB(db);
    await sock.sendMessage(jid, { text:
      '✅ تم حفظ توقيتك المحلي\n📍 الدولة: ' + country.name +
      '\n🏙️ المدينة: ' + city[0] +
      '\n🌍 المنطقة الزمنية: ' + city[1] +
      '\n⏰ الساعة الآن: ' + getLocalClock(city[1]) +
      '\n\nسيُستخدم هذا التوقيت في عرض مواعيدك وتنبيهاتك الشخصية.'
    }, { quoted: message });
    return true;
  }

  if (session.step === 'region') await showRegionPicker(sock, jid);
  else if (session.step === 'country') await showCountryPicker(sock, jid, session.regionId);
  else await showCityPicker(sock, jid, session.countryId);
  return true;
}
