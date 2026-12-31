import { getDB, getUser, saveDB } from '../../database/db.js';
import { config } from '../../config/settings.js';
import { getPrayerSchedule } from '../prayer/prayer.js';
import { reciters, surahs, parseSurahAudioRequest, sendSurahAudio } from './islamic.js';

const COMMANDS=[
 '.مواقيت الصلاة','.صلاه','.تحديد البلد','.تحديد المدينة','.تغيير المدينة',
 '.الفجر','.الشروق','.الظهر','.العصر','.المغرب','.العشاء',
 '.الصلاة القادمة','.الوقت المتبقي للصلاة','.إعدادات الصلاة','.اتجاه القبلة',
 '.التاريخ الهجري','.رمضان','.إمساكية','.أذكار الصباح','.أذكار المساء','.أذكار النوم',
 '.دعاء','.دعاء عشوائي','.سور','.آية','.بحث قرآن','.جزء','.صفحة قرآن',
 '.استماع قرآن','.قارئ','.قراء','.بحث حديث','.شرح حديث','.دعاء اليوم',
 '.تسبيح','.عداد التسبيح','.إعادة التسبيح','.ورد يومي','.إنجاز الورد','.أذكار بعد الصلاة','.تذكير الأذكار تشغيل','.تذكير الأذكار إيقاف','.حديث اليوم',
 '.سجل الورد','.معلومات إسلامية','.مصدر ديني'
];
const PRAYERS=[['Fajr','الفجر'],['Sunrise','الشروق'],['Dhuhr','الظهر'],['Asr','العصر'],['Maghrib','المغرب'],['Isha','العشاء']];
const DUAS=[
 ['دعاء الاستيقاظ','الحمد لله الذي أحيانا بعدما أماتنا وإليه النشور.','صحيح البخاري (6312)'],
 ['دعاء النوم','باسمك اللهم أموت وأحيا.','صحيح البخاري (6324)'],
 ['دعاء الخروج من المنزل','بسم الله، توكلت على الله، ولا حول ولا قوة إلا بالله.','سنن أبي داود (5095)'],
 ['دعاء الكرب','لا إله إلا الله العظيم الحليم، لا إله إلا الله رب السماوات والأرض ورب العرش العظيم.','صحيح البخاري (6346)، صحيح مسلم (2730)'],
 ['دعاء طلب العلم','رَبِّ زِدْنِي عِلْمًا.','القرآن الكريم — طه: 114'],
 ['دعاء جامع','رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ.','القرآن الكريم — البقرة: 201']
];
const HADITHS=[
 ['إنما الأعمال بالنيات، وإنما لكل امرئ ما نوى.','صحيح البخاري (1)، وصحيح مسلم (1907).','الحديث يبين أن قيمة العمل مرتبطة بالنية والمقصد.'],
 ['من كان يؤمن بالله واليوم الآخر فليقل خيرًا أو ليصمت.','صحيح البخاري (6018)، وصحيح مسلم (47).','يوجه الحديث إلى حفظ اللسان واختيار الكلام النافع.'],
 ['لا يؤمن أحدكم حتى يحب لأخيه ما يحب لنفسه.','صحيح البخاري (13)، وصحيح مسلم (45).','يدعو الحديث إلى محبة الخير للآخرين كما نحبه لأنفسنا.'],
 ['الكلمة الطيبة صدقة.','صحيح البخاري (2989)، وصحيح مسلم (1009).','يبين الحديث أن الكلام الطيب من وجوه الخير والصدقة.']
];
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[أإآ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[ًٌٍَُِّْـ]/g,'').trim();
const timeMinutes=value=>{const m=String(value||'').match(/(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):NaN;};
const clock=value=>String(value||'').slice(0,5);
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:config.timezone||'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function localMinutes(timeZone=config.timezone||'Africa/Cairo'){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone, hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date());
 const values=Object.fromEntries(parts.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 return Number(values.hour)*60+Number(values.minute);
}
async function quranJson(path){
 const response=await fetch('https://api.alquran.cloud/v1/'+path,{signal:AbortSignal.timeout(15000),headers:{accept:'application/json'}});
 if(!response.ok)throw new Error('Quran API HTTP '+response.status);
 const data=await response.json();
 if(data.code!==200||!data.data)throw new Error('Quran API returned no data');
 return data.data;
}
function verseText(verse){return '📖 '+(verse.surah?.name||'القرآن الكريم')+' — الآية '+(verse.numberInSurah||'')+'\n'+verse.text+'\n\n📚 سورة '+(verse.surah?.number||'')+'، الآية '+(verse.numberInSurah||'');}
function prayerSettings(user){return {city:user.prayerCity||config.prayerCity||'Cairo',country:user.prayerCountry||user.timezoneCountry||config.prayerCountry||'Egypt',timezone:user.timezone||config.timezone||'Africa/Cairo'};}
function ramadanText(timeZone){
 try{
  const fmt=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',{timeZone,month:'numeric',day:'numeric'});
  const parts=Object.fromEntries(fmt.formatToParts(new Date()).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
  if(parts.month===9)return '🌙 نحن في شهر رمضان المبارك.';
  return '🌙 موعد رمضان القادم تقريبي ويتحدد وفق رؤية الهلال والتقويم المعتمد في بلدك.';
 }catch{return '🌙 نسأل الله أن يبلغنا رمضان.';}
}
const send=(sock,jid,m,text,extra={})=>sock.sendMessage(jid,{text,...extra},{quoted:m});
function chooseDua(){return DUAS[Math.floor(Math.random()*DUAS.length)];}
function duaText(item){return '🤲 '+item[0]+'\n\n'+item[1]+'\n\n📚 المصدر: '+item[2];}
function listSurahs(){return '📖 فهرس سور القرآن الكريم\n'+surahs.map((item,i)=>(i+1)+'. '+item[0]+' — '+item[1]+' آية').join('\n')+'\n\nاستخدم .آية رقم السورة:رقم الآية لعرض آية محددة.';}

export async function sonIslamicCommand(sock,m,rawText){
 const jid=m.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(m.key.participantPn||m.key.participantAlt||m.key.participant||jid):(m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const command=COMMANDS.sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
 if(!command)return false;
 const db=getDB(),user=getUser(sender),args=text.slice(command.length).trim(),settings=prayerSettings(user);
 const reply=body=>send(sock,jid,m,body);
 if(command==='.تحديد البلد'){
  if(!args){await reply('🌍 البلد الحالي: '+settings.country+'\nالاستخدام: .تحديد البلد Egypt');return true;}
  user.prayerCountry=args.slice(0,80);user.timezoneCountry=args.slice(0,80);saveDB(db);
  await reply('✅ تم حفظ بلد مواقيت الصلاة: '+user.prayerCountry+'. حدّد المدينة باستخدام .تحديد المدينة.');
  return true;
 }
 if(command==='.تحديد المدينة'||command==='.تغيير المدينة'){
  if(!args){await reply('📍 المدينة الحالية: '+settings.city+'\nالاستخدام: .تحديد المدينة Cairo');return true;}
  user.prayerCity=args.slice(0,80);saveDB(db);
  await reply('✅ تم حفظ مدينة مواقيت الصلاة: '+user.prayerCity+'.');
  return true;
 }
 if(command==='.أذكار بعد الصلاة'){
  await reply('🤲 الذكر بعد الصلاة: اللهم أعنّي على ذكرك وشكرك وحسن عبادتك.\\n📚 المصدر: سنن أبي داود (1522).');
  return true;
 }
 if(command==='.تذكير الأذكار تشغيل'||command==='.تذكير الأذكار إيقاف'){
  if(!jid.endsWith('@g.us')&&!user?.islamicPackage?.active&&!isDeveloper(sender)){
   await reply('🔒 التذكيرات الشخصية متاحة ضمن باقة طاعة الله المجانية. اكتب .الباقات للاشتراك.');
   return true;
  }
  user.islamicPackage ||= { id:'taat-allah', name:'طاعة الله', activatedAt:new Date().toISOString(), active:true, prayerEnabled:false };
  user.islamicPackage.active = true;
  user.islamicPackage.adhkarEnabled = command==='.تذكير الأذكار تشغيل';
  saveDB(db);
  await reply(command==='.تذكير الأذكار تشغيل'
   ? '🌿 تم تشغيل تذكيرات الأذكار اليومية الاختيارية: أذكار الصباح 07:00 وأذكار المساء 18:00 حسب توقيتك المحفوظ.'
   : '🔕 تم إيقاف تذكيرات الأذكار اليومية.');
  return true;
 }
 if(command==='.إعدادات الصلاة'){
  await reply('🕌 إعدادات الصلاة\nالبلد: '+settings.country+'\nالمدينة: '+settings.city+'\nالمنطقة الزمنية: '+settings.timezone+'\nلتعديل البلد: .تحديد البلد اسم البلد\nلتعديل المدينة: .تحديد المدينة اسم المدينة');
  return true;
 }
 if(command==='.التاريخ الهجري'){
  const value=new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura',{timeZone:settings.timezone,day:'numeric',month:'long',year:'numeric'}).format(new Date());
  await reply('🌙 التاريخ الهجري اليوم: '+value);
  return true;
 }
 if(command==='.رمضان'){await reply(ramadanText(settings.timezone));return true;}
 if(command==='.أذكار الصباح'){
  await reply('🌅 أذكار الصباح\n1. أصبحنا وأصبح الملك لله، والحمد لله.\n2. اللهم بك أصبحنا وبك أمسينا وبك نحيا وبك نموت وإليك النشور.\n3. رضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.\n4. اللهم إني أسألك العفو والعافية في الدنيا والآخرة.\n\nتُقرأ الأذكار من مصادرها الموثوقة، ويُستحب المحافظة عليها.');
  return true;
 }
 if(command==='.أذكار المساء'){
  await reply('🌇 أذكار المساء\n1. أمسينا وأمسى الملك لله، والحمد لله.\n2. اللهم بك أمسينا وبك أصبحنا وبك نحيا وبك نموت وإليك المصير.\n3. رضيت بالله ربًا، وبالإسلام دينًا، وبمحمد ﷺ نبيًا.\n4. اللهم إني أسألك العفو والعافية في الدنيا والآخرة.');
  return true;
 }
 if(command==='.أذكار النوم'){await reply(duaText(DUAS.find(x=>x[0]==='دعاء النوم'))+'\n\nومن السنة قراءة آية الكرسي وخواتيم سورة البقرة والمعوذات.');return true;}
 if(command==='.دعاء'||command==='.دعاء عشوائي'||command==='.دعاء اليوم'){
  await reply(duaText(chooseDua()));return true;
 }
 if(command==='.مواقيت الصلاة'||command==='.صلاه'||command==='.إمساكية'||PRAYERS.some(([,name])=>command==='.'+name)||command==='.الصلاة القادمة'||command==='.الوقت المتبقي للصلاة'){
  try{
   const data=await getPrayerSchedule(settings.city,settings.country),timings=data.timings;
   if(command==='.مواقيت الصلاة'||command==='.صلاه'||command==='.إمساكية'){
    await reply('🕌 '+(command==='.إمساكية'?'إمساكية اليوم':'مواقيت الصلاة اليوم')+'\n📍 '+settings.city+'، '+settings.country+'\n📅 '+data.date+'\n'+PRAYERS.map(([key,name])=>name+': '+clock(timings[key])).join('\n'));
    return true;
   }
   if(command==='.الصلاة القادمة'||command==='.الوقت المتبقي للصلاة'){
    const now=localMinutes(settings.timezone);
    const upcoming=PRAYERS.filter(([key])=>key!=='Sunrise').map(([key,name])=>({name,time:clock(timings[key]),minutes:timeMinutes(timings[key])})).filter(x=>Number.isFinite(x.minutes)).sort((a,b)=>a.minutes-b.minutes);
    let next=upcoming.find(x=>x.minutes>now),remaining;
    if(next)remaining=next.minutes-now;
    else{next=upcoming[0];remaining=next?1440-now+next.minutes:NaN;}
    if(!next){await reply('❌ تعذر تحديد الصلاة القادمة من البيانات المتاحة.');return true;}
    await reply('🕌 الصلاة القادمة: '+next.name+'\n⏰ موعدها: '+next.time+'\n⏳ المتبقي: '+Math.floor(remaining/60)+' ساعة و'+(remaining%60)+' دقيقة.');
    return true;
   }
   const key=PRAYERS.find(([k,name])=>'.'+name===command)?.[0];
   await reply('🕌 موعد صلاة '+command.slice(1)+': '+clock(timings[key])+'\n📍 '+settings.city+'، '+settings.country);
  }catch(error){console.warn('SON prayer command:',error?.message||error);await reply('❌ تعذر جلب مواقيت الصلاة الآن. تأكد من كتابة البلد والمدينة بشكل صحيح ثم حاول مرة أخرى.');}
  return true;
 }
 if(command==='.اتجاه القبلة'){
  try{
   const url=new URL('https://geocoding-api.open-meteo.com/v1/search');
   url.search=new URLSearchParams({name:settings.city,count:'1',language:'en',format:'json'}).toString();
   const response=await fetch(url,{signal:AbortSignal.timeout(12000)}),data=await response.json();
   const place=data.results?.[0];
   if(!place)throw new Error('City not found');
   const lat1=place.latitude*Math.PI/180,lon1=place.longitude*Math.PI/180,lat2=21.4225*Math.PI/180,lon2=39.8262*Math.PI/180;
   const y=Math.sin(lon2-lon1)*Math.cos(lat2),x=Math.cos(lat1)*Math.sin(lat2)-Math.sin(lat1)*Math.cos(lat2)*Math.cos(lon2-lon1);
   const bearing=(Math.atan2(y,x)*180/Math.PI+360)%360;
   await reply('🕋 اتجاه القبلة التقريبي من '+settings.city+': '+Math.round(bearing)+'° من الشمال باتجاه عقارب الساعة.\nالنتيجة تقديرية اعتمادًا على إحداثيات المدينة.');
  }catch{await reply('❌ لم أستطع تحديد إحداثيات المدينة. حدّد مدينة معروفة باستخدام .تحديد المدينة.');}
  return true;
 }
 if(command==='.سور'){await reply(listSurahs());return true;}
 if(command==='.آية'){
  const ref=args.replace(/\s+/g,'');
  if(!/^\d{1,3}:\d{1,3}$/.test(ref)){await reply('📖 الاستخدام: .آية 2:255');return true;}
  try{const verse=await quranJson('ayah/'+encodeURIComponent(ref)+'/quran-uthmani');await reply(verseText(verse));}
  catch{await reply('❌ لم أجد الآية بهذا الرقم. تأكد من رقم السورة والآية.');}
  return true;
 }
 if(command==='.بحث قرآن'){
  if(!args){await reply('🔎 الاستخدام: .بحث قرآن كلمة أو عبارة من الآية');return true;}
  try{
   const data=await quranJson('search/'+encodeURIComponent(args)+'/all/ar');
   const matches=data.matches||[];
   await reply('🔎 نتائج البحث في القرآن\n'+(matches.length?matches.slice(0,8).map((v,i)=>(i+1)+'. '+v.surah.name+' — آية '+v.numberInSurah+'\n'+v.text).join('\n\n'):'لم يتم العثور على نتائج مطابقة.'));
  }catch{await reply('❌ تعذر البحث في القرآن الآن. حاول بعبارة أقصر.');}
  return true;
 }
 if(command==='.جزء'||command==='.صفحة قرآن'){
  const value=Number(args);
  const max=command==='.جزء'?30:604;
  if(!Number.isInteger(value)||value<1||value>max){await reply('⚠️ اكتب رقمًا من 1 إلى '+max+'. مثال: '+command+' 1');return true;}
  try{
   const data=await quranJson((command==='.جزء'?'juz/':'page/')+value+'/quran-uthmani');
   const verses=data.ayahs||[];
   await reply('📖 '+(command==='.جزء'?'الجزء ':'صفحة القرآن ')+value+'\n'+verses.slice(0,12).map(v=>'('+v.surah.number+':'+v.numberInSurah+') '+v.text).join('\n')+(verses.length>12?'\n\n... بقية الآيات في نفس الجزء/الصفحة.':''));
  }catch{await reply('❌ تعذر جلب هذا الجزء أو الصفحة الآن.');}
  return true;
 }
 if(command==='.استماع قرآن'){
  if(!args){await reply('🎧 اكتب اسم السورة والقارئ، مثال: .استماع قرآن الفاتحة المنشاوي');return true;}
  const parsed=parseSurahAudioRequest(args);
  if(!parsed.surahName||parsed.invalidReciter){await reply('⚠️ لم أتعرف على السورة أو القارئ. مثال: .استماع قرآن الفاتحة المنشاوي');return true;}
  await sendSurahAudio(sock,jid,parsed.surahName,m,parsed.reciter);
  return true;
 }
 if(command==='.قراء'){
  await reply('🎙️ القراء المتاحون\n'+reciters.map((item,i)=>(i+1)+'. '+item.name).join('\n')+'\n\nللاستماع: .استماع قرآن اسم السورة اسم القارئ');
  return true;
 }
 if(command==='.قارئ'){
  if(!args){await reply('🎙️ القارئ الافتراضي: '+reciters[0].name+'\nاكتب .قراء لعرض القائمة.');return true;}
  const wanted=normalize(args),item=reciters.find(x=>normalize(x.name)===wanted||x.aliases.some(a=>normalize(a)===wanted));
  if(!item){await reply('⚠️ لم أجد هذا القارئ. استخدم .قراء لعرض الأسماء.');return true;}
  user.preferredQuranReciter=item.id;saveDB(db);await reply('✅ تم حفظ القارئ المفضل: '+item.name+'.');return true;
 }
 if(command==='.حديث اليوم'){
  const item=HADITHS[Math.floor(Math.random()*HADITHS.length)];
  await reply('📜 حديث اليوم\\n«'+item[0]+'»\\n📚 '+item[1]+'\\n💡 '+item[2]);
  return true;
 }
 if(command==='.بحث حديث'||command==='.شرح حديث'){
  if(!args){await reply('🔎 اكتب كلمة من الحديث بعد الأمر.');return true;}
  const q=normalize(args),matches=HADITHS.filter(item=>normalize(item[0]).includes(q)||normalize(item[1]).includes(q));
  await reply((command==='.بحث حديث'?'🔎 نتائج البحث عن الحديث':'📚 شرح الحديث')+'\n'+(matches.length?matches.map(item=>'«'+item[0]+'»\n📚 '+item[1]+(command==='.شرح حديث'?'\n💡 '+item[2]:'')).join('\n\n'):'لم أجد حديثًا مطابقًا في المجموعة المختصرة المتاحة. لا يعني ذلك عدم وجوده في مصادر الحديث.'));
  return true;
 }
 if(command==='.تسبيح'){
  user.tasbihCount=Number(user.tasbihCount||0)+1;saveDB(db);
  await reply('📿 سبحان الله\nالعدد الحالي: '+user.tasbihCount+'\nاستخدم .عداد التسبيح لعرض العداد.');
  return true;
 }
 if(command==='.عداد التسبيح'){await reply('📿 عداد التسبيح الحالي: '+Number(user.tasbihCount||0));return true;}
 if(command==='.إعادة التسبيح'){
  if(args!=='تأكيد'){await reply('⚠️ لتصفير العداد اكتب: .إعادة التسبيح تأكيد');return true;}
  user.tasbihCount=0;saveDB(db);await reply('✅ تم تصفير عداد التسبيح.');return true;
 }
 if(command==='.ورد يومي'){
  const day=today(),done=user.dailyWird?.[day]===true;
  await reply('📖 وردك اليومي\nاقرأ ما تيسر لك من القرآن بتدبر.\nالحالة: '+(done?'✅ مكتمل اليوم':'⏳ لم تسجل إكماله بعد')+'\nبعد الانتهاء اكتب .إنجاز الورد.');
  return true;
 }
 if(command==='.إنجاز الورد'){
  const day=today();user.dailyWird||={};user.dailyWird[day]=true;
  user.wirdHistory||=[];user.wirdHistory.push({date:day,at:Date.now()});if(user.wirdHistory.length>90)user.wirdHistory=user.wirdHistory.slice(-90);
  saveDB(db);await reply('🌿 تقبل الله منك. تم تسجيل إنجاز الورد اليومي.');return true;
 }
 if(command==='.سجل الورد'){
  const history=(user.wirdHistory||[]).slice(-14).reverse();
  await reply('📚 سجل الورد اليومي\n'+(history.length?history.map((x,i)=>(i+1)+'. '+x.date).join('\n'):'لا توجد إنجازات مسجلة بعد.'));
  return true;
 }
 if(command==='.معلومات إسلامية'||command==='.مصدر ديني'){
  await reply('📚 مصادر المحتوى الديني في SON BOT\n• القرآن الكريم: AlQuran Cloud API.\n• التفسير: QuranEnc — التفسير الميسر في الخدمة الحالية.\n• مواقيت الصلاة: AlAdhan API.\n• الأحاديث والأدعية: النصوص المعروضة مرفقة بمراجعها قدر الإمكان.\nيرجى الرجوع إلى المصادر الأصلية عند التحقق أو طلب فتوى.');
  return true;
 }
 return false;
}
