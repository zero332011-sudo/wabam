import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';

const sections = [
 ['home','🌀 الرئيسية والخدمات',['.اوامر','.الاوامر','.رئيسيه','.مساعدة','.عن البوت','.حاله','.وقت','.تاريخ','.اصدار','.معلومات البوت','.الخدمات','.القائمة','.رجوع','.الغاء','.تحديث القائمة','.بلاغ','.اقتراح','.ملاحظات','.الدعم','.اللغة','.عربي','.انجليزي','.معلومات الحساب','.سياسة البوت','.نسخة الأوامر']],
 ['profile','👤 الملف الشخصي',['.بروفايل','.معلوماتي','.لقبي','.لقب','.تغيير لقبي','.رتبتي','.عمري','.بلدي','.مدينتي','.نبذة','.تعديل النبذة','.حذف النبذة','.صورتي','.تغيير صورتي','.حسابي','.تاريخ انضمامي','.نشاطي','.إنجازاتي','.أوسمتي','.بطاقتي','.تقييم حسابي','.خصوصيتي','.إخفاء ملفي','.إظهار ملفي','.حذف بياناتي']],
 ['ranks','⭐ الرتب والخبرة',['.رتب','.الخبرة','.مستواي','.ترتيبي','.لوحة الصدارة','.المتصدرين','.نقاطي','.إضافة خبرة','.خصم خبرة','.تصفير خبرة','.مكافأة مستوى','.استلام مكافأة مستوى','.سجل الخبرة','.إنجازات الرتب','.ترقية رتبتي','.رتبة العضو','.مقارنة الرتب','.مكافآت الرتب','.تحدي خبرة','.مهام الخبرة','.إنجاز يومي','.استلام إنجاز','.سجل الإنجازات','.أوسمة الرتب','.إحصائيات الرتب']],
 ['economy','💰 الاقتصاد والبنك',['.محفظة','.بنك','.إيداع','.سحب','.تحويل','.رصيدي','.نقاطي المالية','.يومي','.أسبوعي','.شهري','.مكافآتي','.سجل المعاملات','.آخر تحويل','.أعلى رصيد','.ثروتي','.قرض','.طلب قرض','.سداد قرض','.قروضي','.فوائد البنك','.استلام الفوائد','.ميزانيتي','.مصروفاتي','.دخلي','.كشف حساب']]
];
export const SON_FIRST_100 = sections.flatMap(s=>s[2]);
export function resolveSonFirst100Command(value) {
 const text=String(value||'').trim();
 const known=[...SON_FIRST_100,'.تأكيد حذف بياناتي'];
 return known.sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '))||text.split(/\s+/)[0];
}
const n = v => Math.max(0,Math.floor(Number(v)||0));
const fmt = v => n(v).toLocaleString('en-US');
const digits = v => String(v||'').replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const level = xp => Math.max(1,Math.floor(Math.sqrt(n(xp)/100))+1);
const send = (sock,jid,m,text,extra={}) => sock.sendMessage(jid,{text,...extra},{quoted:m});
const senderOf = m => m.key.remoteJid.endsWith('@g.us') ? (m.key.participantPn||m.key.participantAlt||m.key.senderPn||m.key.participant||m.key.remoteJid) : (m.key.remoteJidAlt||m.key.senderPn||m.key.participantPn||m.key.participantAlt||m.key.participant||m.key.remoteJid);
const targetOf = (m,sender) => { const info=m.message?.extendedTextMessage?.contextInfo||{}; return info.mentionedJid?.[0] || info.participant || m.key.participant || sender; };

export async function first100Command(sock,m,raw) {
 const jid=m.key.remoteJid, sender=senderOf(m), text=String(raw||'').trim();
 if(!text.startsWith('.')) return false;
 const cmd=resolveSonFirst100Command(text);
 const arg=text.slice(cmd.length).trim();
 if(['.اوامر','.الاوامر'].includes(cmd)) return false;
 const db=getDB(), user=getUser(sender), dev=isDeveloper(sender), now=Date.now();
 if(['.مساعدة','.عن البوت','.الخدمات','.معلومات البوت','.سياسة البوت','.ملاحظات','.الدعم'].includes(cmd)){
  const copy={
   '.مساعدة':'اكتب الأمر كما يظهر في القائمة. أرسل .اوامر لفتح أقسام SON BOT.',
   '.عن البوت':'SON BOT مساعد واتساب لخدمات الملف الشخصي والرتب والاقتصاد والألعاب والمجموعات.',
   '.الخدمات':'الملف الشخصي، الرتب والخبرة، الاقتصاد، المتجر، الوظائف، المزرعة، الألعاب، الأنمي وإدارة المجموعات حسب التفعيل.',
   '.معلومات البوت':'الاسم: SON BOT\nالمنصة: WhatsApp\nالحالة: يعمل\nمدة التشغيل: '+Math.floor(process.uptime())+' ثانية',
   '.سياسة البوت':'الأرصدة والوظائف والممتلكات داخل البوت افتراضية وليست أموالًا أو وظائف حقيقية. لا تشارك رموز الربط أو بياناتك الخاصة.',
   '.ملاحظات':'قد تختلف الخدمات المتاحة حسب صلاحياتك وإعدادات البوت ودعم واتساب.',
   '.الدعم':'لإرسال بلاغ استخدم .بلاغ ثم اكتب وصف المشكلة.'
  };
  await send(sock,jid,m,'🌀 『 SON BOT 』\n'+copy[cmd]); return true;
 }
 if(cmd==='.وقت'||cmd==='.تاريخ'||cmd==='.اصدار'){
  const value=cmd==='.وقت'?new Date().toLocaleTimeString('ar'):cmd==='.تاريخ'?new Date().toLocaleDateString('ar'):'SON BOT • First 100';
  await send(sock,jid,m,(cmd==='.وقت'?'🕒 الوقت: ':cmd==='.تاريخ'?'📅 التاريخ: ':'🏷️ الإصدار: ')+value);return true;
 }
 if(cmd==='.حاله'){await send(sock,jid,m,'🟢 SON BOT يعمل\n⏱️ '+Math.floor(process.uptime())+' ثانية\n💾 الذاكرة: '+Math.round(process.memoryUsage().rss/1048576)+' MB');return true;}
 if(['.اوامر','.الاوامر'].includes(cmd)) return false;
 if(cmd==='.نسخة الأوامر'){const lines=SON_FIRST_100.map((x,i)=>(i+1)+'. '+x);for(let i=0;i<lines.length;i+=35) await send(sock,jid,m,'📜 SON BOT — نسخة الأوامر\n'+lines.slice(i,i+35).join('\n'));return true;}
 if(cmd==='.القائمة'||cmd==='.رجوع'||cmd==='.تحديث القائمة') return false;
 if(cmd==='.الغاء'){delete user.pendingProfileDelete;saveDB(db);await send(sock,jid,m,'✅ تم إلغاء العملية المعلقة.');return true;}
 if(cmd==='.بلاغ'||cmd==='.اقتراح'){
  if(!arg){await send(sock,jid,m,'اكتب التفاصيل بعد الأمر. مثال: '+cmd+' وصف مختصر');return true;}
  db.sonFeedback||=[];db.sonFeedback.push({type:cmd==='.بلاغ'?'report':'suggestion',from:sender,text:arg.slice(0,1500),at:now,status:'new'});saveDB(db);
  await send(sock,jid,m,cmd==='.بلاغ'?'✅ تم تسجيل البلاغ للمراجعة.':'✅ تم حفظ اقتراحك للمراجعة.');return true;
 }
 if(cmd==='.اللغة'||cmd==='.عربي'||cmd==='.انجليزي'){
  const lang=cmd==='.عربي'?'ar':cmd==='.انجليزي'?'en':/^(en|english|انجليزي)$/i.test(arg)?'en':/^(ar|arabic|عربي)$/i.test(arg)?'ar':'';
  if(!lang){await send(sock,jid,m,'اللغة الحالية: '+(user.language||'ar')+'\nاستخدم .عربي أو .انجليزي.');return true;}
  user.language=lang;saveDB(db);await send(sock,jid,m,'✅ تم حفظ اللغة: '+(lang==='ar'?'العربية':'English'));return true;
 }
 if(['.معلومات الحساب','.معلوماتي','.حسابي','.تاريخ انضمامي'].includes(cmd)){
  user.registeredAt||=now;saveDB(db);
  await send(sock,jid,m,'👤 『 SON BOT — حسابي 』\n🏷️ اللقب: '+(user.nickname||'عضو جديد')+'\n🌍 البلد: '+(user.country||'غير محدد')+'\n🏙️ المدينة: '+(user.city||'غير محددة')+'\n⭐ الخبرة: '+n(user.xp)+'\n🏅 المستوى: '+level(user.xp)+'\n📅 التسجيل: '+new Date(user.registeredAt).toLocaleDateString('ar')+'\n💵 المحفظة: '+n(user.wallet)+' ج\n🏦 البنك: '+n(user.bank)+' ج');return true;
 }
 if(cmd==='.بروفايل'||cmd==='.صورتي'||cmd==='.تغيير صورتي'||cmd==='.لقبي'||cmd==='.لقب'||cmd==='.رتب'||cmd==='.رتبتي'||cmd==='.إنجازاتي'||cmd==='.نقاطي') return false;
 if(cmd==='.عمري'){
  const age=Number(digits(arg));if(!arg){await send(sock,jid,m,'العمر الافتراضي: '+(user.gameAge||'غير محدد')+'\nلتحديثه: .عمري 18');return true;}
  if(!Number.isInteger(age)||age<1||age>120){await send(sock,jid,m,'⚠️ أدخل عمرًا افتراضيًا من 1 إلى 120.');return true;}
  user.gameAge=age;saveDB(db);await send(sock,jid,m,'✅ تم حفظ العمر الافتراضي.');return true;
 }
 if(cmd==='.بلدي'||cmd==='.مدينتي'){
  if(!arg){await send(sock,jid,m,(cmd==='.بلدي'?'البلد: '+(user.country||'غير محدد'):'المدينة: '+(user.city||'غير محددة'))+'\nاكتب الأمر ثم الاسم.');return true;}
  user[cmd==='.بلدي'?'country':'city']=arg.slice(0,60);saveDB(db);await send(sock,jid,m,'✅ تم حفظ البيانات في ملفك.');return true;
 }
 if(cmd==='.نبذة'||cmd==='.تعديل النبذة'){
  if(!arg){await send(sock,jid,m,'اكتب نبذتك بعد الأمر.');return true;}user.bio=arg.slice(0,240);saveDB(db);await send(sock,jid,m,'✅ تم حفظ النبذة.');return true;
 }
 if(cmd==='.حذف النبذة'){delete user.bio;saveDB(db);await send(sock,jid,m,'✅ تم حذف النبذة.');return true;}
 if(cmd==='.نشاطي'){await send(sock,jid,m,'📊 نشاطك\n💬 الرسائل: '+n(user.xpMessageCount)+'\n⭐ الخبرة: '+n(user.xp)+' XP\n🏅 المستوى: '+level(user.xp));return true;}
 if(cmd==='.أوسمتي'||cmd==='.أوسمة الرتب'){await send(sock,jid,m,'🎖️ أوسمتك\n'+((user.badges||[]).length?user.badges.map(x=>'• '+x).join('\n'):'لا توجد أوسمة مكتسبة بعد.'));return true;}
 if(cmd==='.بطاقتي'||cmd==='.تقييم حسابي'){
  const score=Math.min(100,Math.floor(n(user.xp)/25)+n(user.xpMessageCount)+(user.nickname&&user.nickname!=='عضو جديد'?10:0));
  await send(sock,jid,m,'🪪 『 SON BOT — بطاقتي 』\n🏷️ '+(user.nickname||'عضو جديد')+'\n⭐ المستوى: '+level(user.xp)+'\n✨ الخبرة: '+n(user.xp)+' XP\n🌍 '+(user.country||'غير محدد')+' / '+(user.city||'غير محددة')+'\n📈 تقييم النشاط: '+score+'/100');return true;
 }
 if(cmd==='.خصوصيتي'){await send(sock,jid,m,'🔐 الملف: '+(user.profileHidden?'مخفي':'ظاهر')+'\n.إخفاء ملفي أو .إظهار ملفي');return true;}
 if(cmd==='.إخفاء ملفي'||cmd==='.إظهار ملفي'){user.profileHidden=cmd==='.إخفاء ملفي';saveDB(db);await send(sock,jid,m,user.profileHidden?'🔒 تم إخفاء ملفك.':'✅ تم إظهار ملفك.');return true;}
 if(cmd==='.حذف بياناتي'){
  user.pendingProfileDelete=true;
  user.pendingProfileDeleteAt=now;
  saveDB(db);
  await send(sock,jid,m,'⚠️ تم تسجيل طلب حذف بيانات الملف الشخصي فقط. لن نحذف رصيدك أو نقاطك أو ممتلكاتك أو وظيفتك أو جلسات أرقامك. للتأكيد خلال 10 دقائق أرسل .تأكيد حذف بياناتي، أو .الغاء للإلغاء.');
  return true;
 }
 if(cmd==='.تأكيد حذف بياناتي'){
  if(user.pendingProfileDelete!==true||now-n(user.pendingProfileDeleteAt)>10*60*1000){
   delete user.pendingProfileDelete;
   delete user.pendingProfileDeleteAt;
   saveDB(db);
   await send(sock,jid,m,'⌛ انتهت مهلة التأكيد أو لا يوجد طلب حذف معلّق. أرسل .حذف بياناتي لبدء طلب جديد.');
   return true;
  }
  delete user.country;
  delete user.city;
  delete user.bio;
  delete user.gameAge;
  user.nickname='عضو جديد';
  user.profileHidden=false;
  delete user.pendingProfileDelete;
  delete user.pendingProfileDeleteAt;
  user.profileDeletedAt=now;
  saveDB(db);
  await send(sock,jid,m,'✅ تم حذف بيانات الملف الشخصي فقط. احتفظنا برصيدك ونقاطك وممتلكاتك ووظيفتك وسجلاتك وجلسات الأرقام حتى لا تفقد تقدمك.');
  return true;
 }
 if(['.الخبرة','.مستواي','.ترتيبي','.لوحة الصدارة','.المتصدرين'].includes(cmd)){
  const sorted=Object.entries(db.users||{}).filter(([,u])=>!u.profileHidden).sort((a,b)=>n(b[1].xp)-n(a[1].xp));
  if(cmd==='.لوحة الصدارة'||cmd==='.المتصدرين'){await send(sock,jid,m,'🏆 『 SON BOT — الصدارة 』\n'+(sorted.slice(0,10).map(([id,u],i)=>(i+1)+'. '+(u.nickname||id.split('@')[0])+' — '+n(u.xp)+' XP').join('\n')||'لا توجد بيانات.'));return true;}
  if(cmd==='.ترتيبي'){await send(sock,jid,m,'🏆 ترتيبك: #'+(sorted.findIndex(([id])=>id===sender)+1)+' من '+sorted.length);return true;}
  await send(sock,jid,m,'⭐ المستوى: '+level(user.xp)+'\n✨ الخبرة: '+n(user.xp)+' XP\n📈 المتبقي للمستوى التالي: '+Math.max(0,level(user.xp)**2*100-n(user.xp))+' XP');return true;
 }
 if(cmd==='.إضافة خبرة'||cmd==='.خصم خبرة'||cmd==='.تصفير خبرة'){
  if(!dev){await send(sock,jid,m,'⛔ للمطور الأصلي فقط.');return true;}
  const target=targetOf(m,sender), amount=Number(digits(arg.replace(/^@\d+\s*/,'')));
  if(cmd!=='.تصفير خبرة'&&(!Number.isSafeInteger(amount)||amount<1||amount>1000000)){await send(sock,jid,m,'استخدم الأمر مع الرد على العضو والمبلغ.');return true;}
  const u=getUser(target);u.xp=cmd==='.تصفير خبرة'?0:cmd==='.إضافة خبرة'?n(u.xp)+amount:Math.max(0,n(u.xp)-amount);saveDB(db);await send(sock,jid,m,'✅ تم تحديث الخبرة إلى '+u.xp+' XP.');return true;
 }
 if(cmd==='.مكافأة مستوى'||cmd==='.استلام مكافأة مستوى'){
  const lv=level(user.xp),claimed=n(user.levelRewardClaimed);
  if(cmd==='.مكافأة مستوى'){await send(sock,jid,m,'🎁 مكافأة المستوى '+lv+': '+lv*100+' ج\n'+(claimed>=lv?'تم استلامها.':'استخدم .استلام مكافأة مستوى'));return true;}
  if(claimed>=lv){await send(sock,jid,m,'⚠️ لا توجد مكافأة جديدة.');return true;}user.wallet=n(user.wallet)+lv*100;user.levelRewardClaimed=lv;saveDB(db);await send(sock,jid,m,'🎉 استلمت '+lv*100+' ج.');return true;
 }
 if(cmd==='.سجل الخبرة'||cmd==='.سجل الإنجازات'){const h=user.xpHistory||[];await send(sock,jid,m,'📜 السجل\n'+(h.slice(-15).map(x=>'• '+new Date(x.at).toLocaleDateString('ar')+' — '+x.reason+' (+'+x.amount+' XP)').join('\n')||'لا يوجد سجل بعد.'));return true;}
 if(cmd==='.إنجازات الرتب'||cmd==='.إحصائيات الرتب'){await send(sock,jid,m,'⭐ الرتبة: '+n(user.rank||1)+'\n🏅 المستوى: '+level(user.xp)+'\n✨ الخبرة: '+n(user.xp)+' XP');return true;}
 if(cmd==='.ترقية رتبتي'){const r=Math.max(1,n(user.rank));const need=r*250;if(n(user.xp)<need){await send(sock,jid,m,'🔒 تحتاج '+(need-n(user.xp))+' XP للترقية.');return true;}user.rank=Math.min(44,r+1);user.xp-=need;saveDB(db);await send(sock,jid,m,'🎉 تمت ترقيتك إلى الرتبة '+user.rank+'.');return true;}
 if(cmd==='.رتبة العضو'||cmd==='.مقارنة الرتب'||cmd==='.مكافآت الرتب'){const target=targetOf(m,sender),u=getUser(target);await send(sock,jid,m,cmd==='.مكافآت الرتب'?'🎁 مكافأة الرتبة '+n(user.rank||1)+': '+n(user.rank||1)*25+' ج': '👑 رتبة العضو: '+n(u.rank||1)+'\n⭐ الخبرة: '+n(u.xp)+' XP');return true;}
 if(cmd==='.تحدي خبرة'||cmd==='.مهام الخبرة'||cmd==='.إنجاز يومي'||cmd==='.استلام إنجاز'){
  const day=new Date().toISOString().slice(0,10),count=n(user.xpMessageCount);
  if(cmd==='.مهام الخبرة'||cmd==='.تحدي خبرة'){await send(sock,jid,m,'⚡ تحدي الخبرة اليومي\nأرسل 10 رسائل مفيدة غير مزعجة. المكافأة 25 XP.\nتابع التقدم عبر .إنجاز يومي.');return true;}
  if(cmd==='.إنجاز يومي'){await send(sock,jid,m,'📅 الرسائل المسجلة: '+count+'/10\nالحالة: '+(user.dailyXpClaimed===day?'مستلم':count>=10?'مكتمل':'قيد التنفيذ'));return true;}
  if(user.dailyXpClaimed===day||count<10){await send(sock,jid,m,user.dailyXpClaimed===day?'⚠️ استلمت مكافأتك اليوم.':'لم يكتمل الإنجاز؛ المطلوب 10 رسائل مسجلة.');return true;}
  user.xp=n(user.xp)+25;user.dailyXpClaimed=day;user.xpHistory||=[];user.xpHistory.push({at:now,amount:25,reason:'إنجاز يومي'});saveDB(db);await send(sock,jid,m,'🎉 استلمت 25 XP.');return true;
 }
 if(['.محفظة','.محفظه','.بنك','.رصيدي','.كشف حساب'].includes(cmd)){await send(sock,jid,m,'💳 『 SON BOT — كشف الحساب 』\n👛 المحفظة: '+(dev?'∞':n(user.wallet)+' ج')+'\n🏦 البنك: '+(dev?'∞':n(user.bank)+' ج')+'\n💎 الإجمالي: '+(dev?'∞':n(user.wallet)+n(user.bank)+' ج'));return true;}
 if(cmd==='.إيداع'||cmd==='.سحب'){
  const amount=Number(digits(arg));if(!Number.isSafeInteger(amount)||amount<=0||amount>1000000000){await send(sock,jid,m,'اكتب مبلغًا صحيحًا. مثال: '+cmd+' 100');return true;}
  const from=cmd==='.إيداع'?'wallet':'bank',to=cmd==='.إيداع'?'bank':'wallet';if(!dev&&n(user[from])<amount){await send(sock,jid,m,'❌ الرصيد غير كافٍ.');return true;}
  if(!dev){user[from]=n(user[from])-amount;user[to]=n(user[to])+amount;}db.transactions||=[];db.transactions.push({type:cmd==='.إيداع'?'deposit':'withdraw',user:sender,amount,at:now});saveDB(db);await send(sock,jid,m,'✅ تمت العملية بقيمة '+fmt(amount)+' ج.');return true;
 }
 if(cmd==='.نقاطي المالية'){await send(sock,jid,m,'💎 نقاطك المالية: '+n(user.moneyPoints));return true;}
 if(['.يومي','.أسبوعي','.شهري'].includes(cmd)){
  const key=cmd==='.يومي'?'daily':cmd==='.أسبوعي'?'weekly':'monthly',period=cmd==='.يومي'?86400000:cmd==='.أسبوعي'?604800000:2592000000,reward=cmd==='.يومي'?50:cmd==='.أسبوعي'?350:1500;
  user.rewardClaims||={};const last=n(user.rewardClaims[key]);if(now-last<period){await send(sock,jid,m,'⏳ المكافأة التالية بعد '+Math.ceil((period-(now-last))/3600000)+' ساعة تقريبًا.');return true;}
  user.wallet=n(user.wallet)+reward;user.rewardClaims[key]=now;db.transactions||=[];db.transactions.push({type:key+'-reward',user:sender,amount:reward,at:now});saveDB(db);await send(sock,jid,m,'🎁 استلمت '+reward+' ج.');return true;
 }
 if(cmd==='.مكافآتي'){await send(sock,jid,m,'🎁 المكافآت\nيومي: 50 ج\nأسبوعي: 350 ج\nشهري: 1500 ج\nمكافأة مستوى: '+level(user.xp)*100+' ج');return true;}
 if(['.سجل المعاملات','.مصروفاتي','.ميزانيتي','.دخلي'].includes(cmd)){
  const tx=(db.transactions||[]).filter(x=>x.user===sender);const transfers=(db.transfers||[]).filter(x=>x.from===sender||x.to===sender).map(x=>({type:x.from===sender?'تحويل صادر':'تحويل وارد',amount:x.amount,at:x.at}));const all=[...tx,...transfers].sort((a,b)=>a.at-b.at).slice(-15);await send(sock,jid,m,'📒 '+cmd.slice(1)+'\n'+(all.map(x=>'• '+x.type+' — '+fmt(x.amount)+' ج').join('\n')||'لا توجد معاملات مسجلة.'));return true;
 }
 if(cmd==='.آخر تحويل'){const t=(db.transfers||[]).filter(x=>x.from===sender||x.to===sender).at(-1);await send(sock,jid,m,t?'💸 آخر تحويل: '+fmt(t.amount)+' ج — '+new Date(t.at).toLocaleString('ar'):'لا توجد تحويلات.');return true;}
 if(cmd==='.أعلى رصيد'){const top=Object.entries(db.users||{}).sort((a,b)=>n(b[1].bank)+n(b[1].wallet)-n(a[1].bank)-n(a[1].wallet)).slice(0,10);await send(sock,jid,m,'🏆 أعلى الأرصدة\n'+top.map(([id,u],i)=>(i+1)+'. '+(u.nickname||id.split('@')[0])+' — '+fmt(n(u.bank)+n(u.wallet))+' ج').join('\n'));return true;}
 if(cmd==='.ثروتي'){await send(sock,jid,m,'💎 ثروتك النقدية: '+fmt(n(user.bank)+n(user.wallet))+' ج\n🏠 الممتلكات: راجع .ممتلكاتي');return true;}
 if(cmd==='.قرض'){await send(sock,jid,m,'🏦 قرض افتراضي بحد أقصى 5000 ج، دون فوائد، والسداد خلال 30 يومًا.\nاستخدم .طلب قرض 1000');return true;}
 if(cmd==='.طلب قرض'){
  const amount=Number(digits(arg));if(!Number.isSafeInteger(amount)||amount<100||amount>5000||n(user.loan?.balance)>0){await send(sock,jid,m,'⚠️ اطلب من 100 إلى 5000 ج، مع عدم وجود قرض قائم.');return true;}
  user.loan={balance:amount,issuedAt:now,dueAt:now+30*86400000};user.bank=n(user.bank)+amount;db.transactions||=[];db.transactions.push({type:'loan',user:sender,amount,at:now});saveDB(db);await send(sock,jid,m,'✅ تمت الموافقة على قرض افتراضي '+amount+' ج.');return true;
 }
 if(cmd==='.قروضي'){await send(sock,jid,m,user.loan?.balance?'📄 القرض: '+user.loan.balance+' ج\nالاستحقاق: '+new Date(user.loan.dueAt).toLocaleDateString('ar'):'لا توجد قروض.');return true;}
 if(cmd==='.سداد قرض'){
  const amount=Number(digits(arg||String(user.loan?.balance||0)));if(!n(user.loan?.balance)||!Number.isSafeInteger(amount)||amount<=0||amount>user.loan.balance||n(user.bank)<amount){await send(sock,jid,m,'⚠️ مبلغ السداد غير صحيح أو رصيد البنك غير كافٍ.');return true;}
  user.bank=n(user.bank)-amount;user.loan.balance-=amount;if(!user.loan.balance)user.loan=null;db.transactions||=[];db.transactions.push({type:'loan-payment',user:sender,amount,at:now});saveDB(db);await send(sock,jid,m,'✅ تم سداد '+amount+' ج.');return true;
 }
 if(cmd==='.فوائد البنك'){await send(sock,jid,m,'🏦 عائد افتراضي 1% كل 7 أيام على الرصيد البنكي.');return true;}
 if(cmd==='.استلام الفوائد'){
  if(!n(user.bankInterestAt)){user.bankInterestAt=now;saveDB(db);await send(sock,jid,m,'⏳ بدأ احتساب فترة العائد الآن. يمكنك استلام العائد بعد 7 أيام.');return true;}
  if(now-n(user.bankInterestAt)<7*86400000){await send(sock,jid,m,'⏳ لم تكتمل مدة 7 أيام منذ آخر استلام.');return true;}
  const amount=Math.floor(n(user.bank)*0.01);if(!amount){await send(sock,jid,m,'لا يوجد عائد مستحق حاليًا.');return true;}
  user.bank=n(user.bank)+amount;user.bankInterestAt=now;saveDB(db);await send(sock,jid,m,'🎉 أضيف عائد '+amount+' ج إلى البنك.');return true;
 }
 if(cmd==='.تحويل') return false;
 return false;
}
