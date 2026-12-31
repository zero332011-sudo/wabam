import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { findSonCommand, SON_COMMAND_COUNT } from './commandCatalog.js';
import { publicSiteUrl } from '../../../src/public-url.js';

const DAY=86400000;
const money=value=>Math.max(0,Math.floor(Number(value)||0)).toLocaleString('en-US')+' ج';
const clean=value=>String(value||'').trim().replace(/\s+/g,' ').slice(0,240);
const commandOf=text=>String(text||'').trim().split(/\s+/)[0];
const targetOf=message=>{
 const context=message?.message?.extendedTextMessage?.contextInfo||{};
 return context.mentionedJid?.[0]||context.mentionedJids?.[0]||context.participant||null;
};
const reply=(sock,jid,message,text,extra={})=>sock.sendMessage(jid,{text,...extra},{quoted:message});
function ensure(user){user.transactions||=[];user.experienceLog||=[];user.dailyClaims||={};user.preferences||={};user.profile||={};return user;}
function record(user,kind,amount,note){user.transactions.push({kind,amount, note,at:Date.now()});if(user.transactions.length>200)user.transactions=user.transactions.slice(-200);}
function parseAmount(text,prefix){const value=Number(String(text).slice(prefix.length).trim());return Number.isSafeInteger(value)&&value>0&&value<=100000000?value:0;}

export async function catalogCommand(sock,message,rawText){
 const jid=message.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(message.key.participantPn||message.key.participantAlt||message.key.senderPn||message.key.participant||jid):(message.key.remoteJidAlt||message.key.senderPn||message.key.participantPn||message.key.participantAlt||message.key.participant||jid);
 const text=String(rawText||'').trim().replace(/\s+/g,' ');
 const matched=findSonCommand(text);
 const cmd=matched?.command||commandOf(text);
 const db=getDB(),user=ensure(getUser(sender));
 const send=body=>reply(sock,jid,message,body);
 const isAdmin=isDeveloper(sender);
 const name=user.nickname||'عضو SON BOT';
 const xp=Number(user.xp||0);
 const level=Math.max(1,Math.floor(xp/100)+1);
 const rank=Number(user.rank||1);

 if(['.مساعدة','.عن البوت','.الخدمات','.القائمة','.رجوع','.الغاء','.تحديث القائمة','.الدعم','.ملاحظات','.سياسة البوت','.نسخة الأوامر','.معلومات الحساب','.وقت','.تاريخ','.اصدار','.معلومات البوت','.الموقع','.حالة الموقع','.بلاغ','.اقتراح','.اللغة','.عربي','.انجليزي'].includes(cmd)){
  if(cmd==='.الموقع'){
   const websiteUrl=publicSiteUrl();
   try{const parsed=new URL(websiteUrl);if(!['http:','https:'].includes(parsed.protocol))throw new Error('invalid protocol');await send('🌐 موقع SON الرسمي:\n'+parsed.toString());}
   catch{await send('⚠️ تعذر تحديد رابط الموقع.');}
   return true;
  }
  if(cmd==='.حالة الموقع'){
   const websiteUrl=publicSiteUrl();
   try{const parsed=new URL(websiteUrl);if(!['http:','https:'].includes(parsed.protocol))throw new Error('invalid protocol');await send('🟢 رابط الموقع مضبوط في إعدادات SON BOT.\\nالرابط: '+parsed.toString());}
   catch{await send('⚠️ رابط الموقع غير مضبوط أو غير صالح.');}
   return true;
  }
  if(cmd==='.وقت'){await send('🕒 الوقت الحالي: '+new Date().toLocaleTimeString('ar-EG'));return true;}
  if(cmd==='.تاريخ'){await send('📅 التاريخ الحالي: '+new Date().toLocaleDateString('ar-EG'));return true;}
  if(cmd==='.اصدار'){await send('🌀 SON BOT\nالإصدار: '+String(process.env.BOT_VERSION||'2.x')+'\nالمنصة: WhatsApp');return true;}
  if(cmd==='.معلومات البوت'||cmd==='.عن البوت'){await send('🌀 SON BOT\nبوت واتساب للألعاب والأنمي والاقتصاد وإدارة المجموعات.\nعدد أوامر الكتالوج: '+SON_COMMAND_COUNT+'.');return true;}
  if(cmd==='.مساعدة'||cmd==='.الخدمات'||cmd==='.القائمة'||cmd==='.رجوع'||cmd==='.تحديث القائمة'||cmd==='.نسخة الأوامر'){await send('📚 لفتح القائمة التفاعلية اكتب .اوامر\nتصفح الأقسام واختر الأمر المطلوب.\nكل ميزة تخضع لصلاحياتها وإعداداتها.');return true;}
  if(cmd==='.الدعم'){await send('🛠️ دعم SON BOT: أرسل .بلاغ متبوعًا بوصف المشكلة، وسيتم حفظها للمطور.');return true;}
  if(cmd==='.سياسة البوت'){await send('📜 سياسة SON BOT\n• استخدم الأوامر دون إزعاج أو إساءة.\n• لا تحاول تجاوز الصلاحيات.\n• الاقتصاد والوظائف والمشتريات افتراضية داخل اللعبة فقط.\n• لا تشارك رموز الربط أو بياناتك الخاصة.');return true;}
  if(cmd==='.ملاحظات'){await send('ℹ️ اكتب الأمر كما يظهر في القائمة. أضف البيانات بعد اسم الأمر عند طلبها.');return true;}
  if(cmd==='.معلومات الحساب'){await send('👤 الحساب: '+name+'\n🆔 '+sender+'\n⭐ الرتبة: '+rank+'\n✨ الخبرة: '+xp+'\n💰 المحفظة: '+money(user.wallet)+'\n🏦 البنك: '+money(user.bank));return true;}
  if(cmd==='.اللغة'){await send('🌐 اللغة الحالية: '+(user.preferences.language||'العربية')+'\nاكتب .عربي أو .انجليزي للتغيير.');return true;}
  if(cmd==='.عربي'||cmd==='.انجليزي'){user.preferences.language=cmd==='.عربي'?'العربية':'English';saveDB(db);await send('✅ تم تغيير لغة ردود حسابك إلى '+user.preferences.language+'.');return true;}
  if(cmd==='.بلاغ'||cmd==='.اقتراح'){
   const body=clean(text.slice(cmd.length));
   if(!body){await send('اكتب وصفًا بعد الأمر. مثال: '+cmd+' زر الأوامر لا يعمل');return true;}
   db.supportInbox||=[];db.supportInbox.push({type:cmd==='.بلاغ'?'report':'suggestion',sender,chat:jid,body,at:Date.now(),status:'new'});saveDB(db);
   await send('✅ تم حفظ '+(cmd==='.بلاغ'?'البلاغ':'الاقتراح')+' وإرساله إلى قائمة متابعة المطور.');return true;
  }
 }

 if(['.حسابي','.رتبتي','.عمري','.بلدي','.مدينتي','.نبذة','.تعديل النبذة','.حذف النبذة','.خصوصيتي','.إخفاء ملفي','.إظهار ملفي','.حذف بياناتي','.نشاطي','.إنجازاتي','.بطاقتي','.تاريخ انضمامي','.صورتي','.تغيير صورتي','.تأكيد حذف بياناتي'].includes(cmd)||cmd==='.تأكيد'){
  if(cmd==='.حسابي'){await send('👤 ملف '+name+'\nالرتبة: '+rank+'\nالمستوى: '+level+'\nالخبرة: '+xp+'\nالبلد: '+(user.profile.country||'غير محدد')+'\nالمدينة: '+(user.profile.city||'غير محددة')+'\nالنبذة: '+(user.profile.bio||'لا توجد'));return true;}
  if(cmd==='.رتبتي'){await send('⭐ رتبتك الحالية: '+rank+'\nالمستوى: '+level+'\nالخبرة: '+xp);return true;}
  if(cmd==='.نشاطي'){
   const groups=Object.entries(db.messageStats||{}).map(([group,stats])=>({group,count:Number(stats.members?.[sender]||0)})).filter(x=>x.count>0).sort((a,b)=>b.count-a.count);
   await send('📊 نشاطك في المجموعات\nإجمالي الرسائل المسجلة: '+groups.reduce((n,x)=>n+x.count,0)+'\n'+(groups.length?groups.map(x=>'• '+x.group+' — '+x.count+' رسالة').join('\n'):'لا توجد إحصائيات نشاط مسجلة لك بعد.'));return true;
  }
  if(cmd==='.إنجازاتي'){
   const badges=[];if(level>=5)badges.push('⭐ صاحب مستوى 5');if(level>=10)badges.push('🌟 صاحب مستوى 10');if(Number(user.gameStats?.wins||0)>=10)badges.push('🎮 لاعب متمرس');if(Number(user.jobProfile?.completedTasks||0)>=10)badges.push('💼 موظف نشيط');if(Number(user.farm?.log?.length||0)>=20)badges.push('🌴 مزارع نشيط');
   await send('🏆 إنجازاتك'+'\n'+(badges.length?badges.map(x=>'• '+x).join('\n'):'لم تحصل على أوسمة بعد. استمر في استخدام أنظمة البوت لاكتساب الإنجازات.'));return true;
  }
  if(cmd==='.بطاقتي'){
   const score=Math.min(100,Math.round(rank*2+level*2+Math.min(30,xp/20)+Math.min(20,Number(user.gameStats?.wins||0)*2)));
   await send('╭───『 SON BOT 』───╮\n👤 '+name+'\n⭐ الرتبة: '+rank+' | المستوى: '+level+'\n✨ الخبرة: '+xp+' XP\n💰 الثروة: '+money(Number(user.wallet||0)+Number(user.bank||0))+'\n🎮 انتصارات الألعاب: '+Number(user.gameStats?.wins||0)+'\n📊 تقييم النشاط: '+score+'/100\n╰──────────────╯');return true;
  }
  if(cmd==='.تاريخ انضمامي'){const date=user.createdAt||user.registeredAt;await send(date?'📅 تاريخ تسجيل حسابك: '+new Date(date).toLocaleDateString('ar-EG'):'ℹ️ تاريخ التسجيل القديم غير محفوظ في قاعدة البيانات الحالية.');return true;}
  if(cmd==='.صورتي'){
   try{const url=await sock.profilePictureUrl(sender,'image');if(url){await sock.sendMessage(jid,{image:{url},caption:'🖼️ صورة حسابك على واتساب'},{quoted:message});return true;}}catch{}
   await send('لا توجد صورة ملف شخصي متاحة حسب إعدادات الخصوصية.');return true;
  }
  if(cmd==='.تغيير صورتي'){await send('لا يستطيع بوت واتساب تغيير صورة حسابك الشخصية نيابةً عنك. غيّرها من إعدادات ملفك في تطبيق واتساب.');return true;}
  if(cmd==='.عمري'||cmd==='.بلدي'||cmd==='.مدينتي'||cmd==='.نبذة'||cmd==='.تعديل النبذة'){
   const value=clean(text.slice(cmd.length));
   if(!value){await send('الاستخدام: '+cmd+' القيمة');return true;}
   if(cmd==='.عمري'){const n=Number(value);if(!Number.isInteger(n)||n<1||n>120){await send('أدخل عمرًا افتراضيًا صحيحًا من 1 إلى 120.');return true;}user.profile.age=n;}
   else if(cmd==='.بلدي')user.profile.country=value;
   else if(cmd==='.مدينتي')user.profile.city=value;
   else user.profile.bio=value;
   saveDB(db);await send('✅ تم تحديث بيانات ملفك الشخصي.');return true;
  }
  if(cmd==='.حذف النبذة'){delete user.profile.bio;saveDB(db);await send('✅ تم حذف النبذة.');return true;}
  if(cmd==='.خصوصيتي'){await send('🔐 إعدادات الخصوصية\nإخفاء الملف: '+(user.profile.hidden?'مفعل':'متوقف')+'\nيمكنك استخدام .إخفاء ملفي أو .إظهار ملفي.');return true;}
  if(cmd==='.إخفاء ملفي'||cmd==='.إظهار ملفي'){user.profile.hidden=cmd==='.إخفاء ملفي';saveDB(db);await send(cmd==='.إخفاء ملفي'?'🔒 تم إخفاء ملفك من عروض الملف العامة.':'🔓 تم إظهار ملفك مجددًا.');return true;}
  if(cmd==='.حذف بياناتي'){user.profileDeletionRequestedAt=Date.now();saveDB(db);await send('⚠️ تم تسجيل طلب حذف بيانات ملفك. لم تُحذف أي بيانات الآن. أرسل .تأكيد حذف بياناتي خلال 10 دقائق لإتمام الطلب.');return true;}
  if(text.startsWith('.تأكيد حذف بياناتي')){if(!user.profileDeletionRequestedAt||Date.now()-user.profileDeletionRequestedAt>10*60*1000){await send('انتهت مهلة التأكيد. أرسل .حذف بياناتي لبدء طلب جديد.');return true;}user.profile={};user.nickname='عضو جديد';delete user.profileDeletionRequestedAt;saveDB(db);await send('✅ تم حذف بيانات الملف الشخصي والنبذة والبلد والمدينة والعمر. احتفظنا برصيدك ونقاطك وسجلاتك وجلسات الأرقام حتى لا تفقد تقدمك.');return true;}
 }

 if(['.الخبرة','.ترتيبي','.لوحة الصدارة','.إضافة خبرة','.خصم خبرة','.تصفير خبرة','.مكافأة مستوى','.استلام مكافأة مستوى','.سجل الخبرة','.إنجازات الرتب','.رتبة العضو'].includes(cmd)){
  if(cmd==='.الخبرة'){await send('✨ خبرتك: '+xp+' نقطة\n⭐ مستواك: '+level+'\nالمتبقي للمستوى التالي: '+(level*100-xp));return true;}
  if(cmd==='.ترتيبي'||cmd==='.لوحة الصدارة'){
   const rows=Object.entries(db.users||{}).map(([id,u])=>({id,xp:Number(u.xp||0),name:u.nickname||id.split('@')[0]})).sort((a,b)=>b.xp-a.xp).slice(0,10);
   await send('🏆 لوحة صدارة الخبرة\n'+(rows.length?rows.map((x,i)=>(i+1)+'. '+x.name+' — '+x.xp+' XP').join('\n'):'لا توجد بيانات كافية.')+(cmd==='.ترتيبي'?'\nترتيبك التقريبي: '+(Object.values(db.users||{}).filter(u=>Number(u.xp||0)>xp).length+1):''));return true;
  }
  if(cmd==='.إضافة خبرة'||cmd==='.خصم خبرة'||cmd==='.تصفير خبرة'){
   if(!isAdmin||(cmd==='.تصفير خبرة'&&!isOwner(sender))){await send(cmd==='.تصفير خبرة'?'⛔ تصفير الخبرة للمطور الأصلي فقط.':'⛔ هذا الأمر للمطور المعتمد فقط.');return true;}
   const target=targetOf(message)||sender,amount=cmd==='.تصفير خبرة'?0:parseAmount(text,cmd);
   if(cmd!=='.تصفير خبرة'&&!amount){await send('حدد مبلغ خبرة صحيحًا.');return true;}
   const targetUser=ensure(getUser(target)),before=Number(targetUser.xp||0);
   targetUser.xp=cmd==='.تصفير خبرة'?0:Math.max(0,before+(cmd==='.إضافة خبرة'?amount:-amount));
   targetUser.experienceLog.push({kind:cmd,amount:Math.abs(targetUser.xp-before),by:sender,at:Date.now()});saveDB(db);
   await send('✅ تم تحديث خبرة العضو. الخبرة الحالية: '+targetUser.xp);return true;
  }
  if(cmd==='.مكافأة مستوى'){await send('🎁 مكافأة المستوى تُتاح عند بلوغ مستوى جديد. المستوى الحالي: '+level+'\nالمكافأة الافتراضية: '+money(level*100));return true;}
  if(cmd==='.استلام مكافأة مستوى'){
   user.levelRewardsClaimed||=[];const rewardLevel=level;
   if(user.levelRewardsClaimed.includes(rewardLevel)){await send('تم استلام مكافأة هذا المستوى من قبل.');return true;}
   const reward=rewardLevel*100;user.wallet=Number(user.wallet||0)+reward;user.levelRewardsClaimed.push(rewardLevel);record(user,'level-reward',reward,'مكافأة المستوى '+rewardLevel);saveDB(db);
   await send('🎁 استلمت '+money(reward)+' مكافأة المستوى '+rewardLevel+'.');return true;
  }
  if(cmd==='.سجل الخبرة'||cmd==='.إنجازات الرتب'){await send('📜 سجل الخبرة\n'+(user.experienceLog||[]).slice(-12).reverse().map(x=>'• '+x.kind+' '+x.amount+' XP').join('\n').replace(/^$/,'لا توجد عمليات مسجلة.'));return true;}
  if(cmd==='.رتبة العضو'){const target=targetOf(message);if(!target){await send('اعمل ردًا على رسالة العضو أو منشنه.');return true;}const u=getUser(target);await send('⭐ رتبة العضو: '+Number(u.rank||1)+'\nالخبرة: '+Number(u.xp||0));return true;}
 }

 if(cmd==='.سجل ترقياتي'){
  const history=Array.isArray(user.rankHistory)?user.rankHistory.slice(-15).reverse():[];
  await send('📜 سجل ترقياتك\n'+(history.length?history.map((item,index)=>(index+1)+'. الرتبة '+item.from+' ← '+item.to+'\n   التاريخ: '+new Date(item.at).toLocaleString('ar-EG')).join('\n'):'لا توجد ترقيات مسجلة بعد. عند ترقية رتبتك سيظهر السجل هنا.'));
  return true;
 }

 if(['.إيداع','.سحب','.بنك','.تحويل','.يومي','.أسبوعي','.شهري','.مكافآتي','.سجل المعاملات','.أعلى رصيد','.قرض','.طلب قرض','.سداد قرض','.قروضي','.فوائد البنك','.استلام الفوائد'].includes(cmd)){
  if(cmd==='.تحويل'){
   const target=targetOf(message);
   const amountText=String(text.slice(cmd.length)).replace(/[٠-٩]/g,digit=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
   const amountMatch=amountText.match(/(?:^|\s)(\d{1,9})(?=\s|$)/);
   const amount=amountMatch?Number(amountMatch[1]):0;
   if(!target){await send('لتحويل المال: اعمل منشن للعضو أو رد على رسالته، ثم اكتب .تحويل المبلغ.');return true;}
   if(target===sender){await send('لا يمكنك تحويل المال إلى نفسك.');return true;}
   if(!Number.isSafeInteger(amount)||amount<=0||amount>100000000){await send('الاستخدام: منشن العضو ثم .تحويل 500');return true;}
   if(Number(user.wallet||0)<amount){await send('رصيد محفظتك غير كافٍ. المتاح: '+money(user.wallet));return true;}
   const recipient=ensure(getUser(target));
   user.wallet=Number(user.wallet||0)-amount;
   recipient.wallet=Number(recipient.wallet||0)+amount;
   record(user,'تحويل صادر',amount,'إلى '+target);
   record(recipient,'تحويل وارد',amount,'من '+sender);
   saveDB(db);
   await send('✅ تم تحويل '+money(amount)+' إلى العضو بنجاح.\n💰 رصيد محفظتك الحالي: '+money(user.wallet));
   return true;
  }
  if(cmd==='.بنك'){await send('🏦 الحساب المالي\nالمحفظة: '+money(user.wallet)+'\nالبنك: '+money(user.bank)+'\nالإجمالي: '+money(Number(user.wallet||0)+Number(user.bank||0)));return true;}
  if(cmd==='.إيداع'||cmd==='.سحب'){
   const amount=parseAmount(text,cmd);
   if(!amount){await send('الاستخدام: '+cmd+' مبلغ');return true;}
   if(cmd==='.إيداع'){if(Number(user.wallet||0)<amount){await send('رصيد المحفظة غير كافٍ.');return true;}user.wallet-=amount;user.bank=Number(user.bank||0)+amount;}
   else {if(Number(user.bank||0)<amount){await send('رصيد البنك غير كافٍ.');return true;}user.bank-=amount;user.wallet=Number(user.wallet||0)+amount;}
   record(user,cmd,amount,'عملية بنكية');saveDB(db);await send('✅ تمت العملية: '+cmd+' '+money(amount));return true;
  }
  if(['.يومي','.أسبوعي','.شهري'].includes(cmd)){
   const period=cmd==='.يومي'?'daily':cmd==='.أسبوعي'?'weekly':'monthly',cooldown=period==='daily'?DAY:period==='weekly'?7*DAY:30*DAY;
   const reward=period==='daily'?250:period==='weekly'?1500:period==='monthly'?6000:0,now=Date.now(),last=Number(user.dailyClaims[period]||0);
   if(now-last<cooldown){await send('⏳ المكافأة غير متاحة الآن. المتبقي: '+Math.ceil((cooldown-(now-last))/3600000)+' ساعة.');return true;}
   user.dailyClaims[period]=now;user.wallet=Number(user.wallet||0)+reward;record(user,cmd,reward,'مكافأة دورية');saveDB(db);await send('🎁 استلمت '+money(reward)+' بنجاح.');return true;
  }
  if(cmd==='.مكافآتي'){await send('🎁 المكافآت: يومية 250 ج، أسبوعية 1,500 ج، شهرية 6,000 ج.');return true;}
  if(cmd==='.سجل المعاملات'){
   const rows=(user.transactions||[]).slice(-15).reverse();
   await send('📜 سجل المعاملات\n'+(rows.length?rows.map(x=>'• '+x.kind+' — '+money(x.amount)+(x.note?' — '+x.note:'')+' — '+new Date(x.at).toLocaleDateString('ar-EG')).join('\n'):'لا توجد معاملات مسجلة.'));return true;
  }
  if(cmd==='.أعلى رصيد'){const top=Object.entries(db.users||{}).map(([id,u])=>({id,total:Number(u.wallet||0)+Number(u.bank||0)})).sort((a,b)=>b.total-a.total).slice(0,10);await send('🏦 أعلى الأرصدة\n'+top.map((x,i)=>(i+1)+'. '+x.id.split('@')[0]+' — '+money(x.total)).join('\n'));return true;}
  if(cmd==='.قرض'){await send('🏦 قرض افتراضي داخل اللعبة\nالحد الأقصى: 10,000 ج\nرسوم ثابتة: 5%\nمدة السداد: 7 أيام\nللطلب: .طلب قرض 2000\nلا يمكن فتح قرض جديد قبل سداد الحالي.');return true;}
  if(cmd==='.قروضي'){const loan=user.loan;if(!loan){await send('لا يوجد قرض مستحق عليك.');return true;}await send('🏦 القرض الحالي: '+money(loan.total)+'\nالأصل: '+money(loan.principal)+'\nتاريخ الاستحقاق: '+new Date(loan.dueAt).toLocaleDateString('ar-EG')+'\nللسداد: .سداد قرض '+loan.total);return true;}
  if(cmd==='.طلب قرض'){const amount=parseAmount(text,cmd);if(!amount||amount>10000){await send('الاستخدام: .طلب قرض 2000 (الحد الأقصى 10,000 ج).');return true;}if(user.loan){await send('لديك قرض قائم. استخدم .قروضي لمعرفة تفاصيله.');return true;}const total=Math.ceil(amount*1.05);user.loan={principal:amount,total,createdAt:Date.now(),dueAt:Date.now()+7*DAY};user.wallet=Number(user.wallet||0)+amount;record(user,'loan',amount,'قرض افتراضي');saveDB(db);await send('✅ تمت الموافقة على القرض الافتراضي بقيمة '+money(amount)+'. إجمالي السداد بعد الرسوم: '+money(total)+'.');return true;}
  if(cmd==='.سداد قرض'){const amount=parseAmount(text,cmd),loan=user.loan;if(!loan){await send('لا يوجد قرض مستحق.');return true;}const pay=amount||Number(loan.total);if(pay!==Number(loan.total)){await send('يجب سداد إجمالي القرض دفعة واحدة: '+money(loan.total));return true;}if(Number(user.wallet||0)<pay){await send('رصيد المحفظة غير كافٍ لسداد '+money(pay)+'.');return true;}user.wallet-=pay;record(user,'loan-payment',pay,'سداد قرض');delete user.loan;saveDB(db);await send('✅ تم سداد القرض بالكامل.');return true;}
  if(cmd==='.فوائد البنك'){await send('🏦 عائد البنك الافتراضي: 0.5% كل 7 أيام على رصيد البنك، ويُستلم مرة واحدة لكل فترة.');return true;}
  if(cmd==='.استلام الفوائد'){const now=Date.now(),last=Number(user.bankInterestAt||0);if(now-last<7*DAY){await send('لم يحن موعد استلام العائد بعد.');return true;}const amount=Math.floor(Number(user.bank||0)*0.005);if(amount<1){await send('رصيد البنك لا ينتج عائدًا مستحقًا حاليًا.');return true;}user.bank=Number(user.bank||0)+amount;user.bankInterestAt=now;record(user,'bank-interest',amount,'عائد البنك');saveDB(db);await send('✅ أضيف عائد البنك '+money(amount)+' إلى حسابك.');return true;}
 }
 return false;
}
