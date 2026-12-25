// Stateless text and utility commands. No external requests or persistent data.
import { randomInt } from 'node:crypto';
const groups = {
'نص': ['عدد','كلمات','سطور','حروف','عكس','كبير','صغير','مسافات','بدون مسافات','ترقيم'],
'حساب': ['جمع','طرح','ضرب','قسمة','باقي','مربع','مكعب','جذر','نسبة','متوسط'],
'عشوائي': ['رقم','عملة','نرد','اختيار','لون','يوم','شهر','حرف','اتجاه','حظ'],
'وقت': ['تاريخ','يوم اليوم','ساعة','شهر اليوم','سنة','ثواني','دقائق','ساعات','اسبوع','توقيت'],
'ترفيه': ['لغز','حله','معلومة','تحية','حماس','ايموجي','اسم فريق','اسم لعبة','تحدي','اختبار']
};
const pick = a => a[randomInt(a.length)];
const riddles = [['ما الشيء الذي له مفاتيح ولا يفتح الأبواب؟','البيانو'],['ما الشيء الذي كلما أخذت منه كبر؟','الحفرة'],['ما الشيء الذي يكتب ولا يقرأ؟','القلم']];
const facts = ['الأخطبوط له ثلاثة قلوب.','الضوء أسرع من الصوت.','تدور الأرض حول الشمس.'];
const colors = ['أزرق','أخضر','أحمر','بنفسجي','برتقالي'];
export async function extraUtilityCommand(sock,m,text) {
 const input=String(text||'').trim();
 if(input==='.ادوات' || input==='.أدوات') {
  await sock.sendMessage(m.key.remoteJid,{text:['🧰 أدوات SON — 50 أمرًا',...Object.entries(groups).flatMap(([g,items])=>['',g,...items.map(x=>'.ادوات '+g+' '+x)]),'','مثال: .ادوات حساب جمع 3 5'].join('\n')},{quoted:m}); return true;
 }
 if(!input.startsWith('.ادوات ')) return false;
 const rest=input.slice(7).trim();
 const group=Object.keys(groups).find(g=>rest.startsWith(g+' '));
 if(!group) {await sock.sendMessage(m.key.remoteJid,{text:'اكتب .ادوات لعرض الأوامر.'},{quoted:m});return true;}
 const tail=rest.slice(group.length+1); const cmd=[...groups[group]].sort((a,b)=>b.length-a.length).find(x=>tail===x||tail.startsWith(x+' '));
 const send=async value=>sock.sendMessage(m.key.remoteJid,{text:String(value)},{quoted:m});
 if(!cmd){await send('الأمر غير موجود. اكتب .ادوات');return true;}
 const arg=tail.slice(cmd.length).trim(); let out;
 if(group==='نص') {
  if(!arg){await send('اكتب النص بعد الأمر.');return true;}
  const words=arg.split(/\s+/);
  const ops={'عدد':arg.length,'كلمات':words.length,'سطور':arg.split('\n').length,'حروف':Array.from(arg).length,'عكس':Array.from(arg).reverse().join(''),'كبير':arg.toUpperCase(),'صغير':arg.toLowerCase(),'مسافات':arg.replace(/\s+/g,' '),'بدون مسافات':arg.replace(/\s/g,''),'ترقيم':words.map((w,i)=>(i+1)+'. '+w).join('\n')}; out=ops[cmd];
 } else if(group==='حساب') {
  const nums=arg.split(/\s+/).map(Number); const unary=['مربع','مكعب','جذر'].includes(cmd);
  if(!arg||nums.some(n=>!Number.isFinite(n))|| (unary?nums.length!==1:cmd==='متوسط'?nums.length<1:nums.length!==2)){await send('أرسل الأرقام بعد الأمر، مثال: .ادوات حساب جمع 3 5');return true;}
  const [a,b]=nums; const ops={'جمع':a+b,'طرح':a-b,'ضرب':a*b,'قسمة':a/b,'باقي':a%b,'مربع':a*a,'مكعب':a**3,'جذر':Math.sqrt(a),'نسبة':a*b/100,'متوسط':nums.reduce((s,n)=>s+n,0)/nums.length};
  out=Number.isFinite(ops[cmd])?ops[cmd]:'عملية غير صالحة.';
 } else if(group==='عشوائي') {
  const opts=arg.split('|').map(s=>s.trim()).filter(Boolean);
  const max=arg?Number(arg):100;
  const ops={'رقم':Number.isSafeInteger(max)&&max>=1&&max<=1000000?randomInt(1,max+1):'الحد من 1 إلى 1000000','عملة':pick(['وجه','كتابة']),'نرد':randomInt(1,7),'اختيار':opts.length>=2?pick(opts):'اكتب خيارين على الأقل بينهما |','لون':pick(colors),'يوم':pick(['السبت','الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة']),'شهر':pick(['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']),'حرف':pick(Array.from('ابتثجحخدذرزسشصضطظعغفقكلمنهوي')),'اتجاه':pick(['شمال','جنوب','شرق','غرب']),'حظ':randomInt(1,101)+'٪'};
  out=ops[cmd];
 } else if(group==='وقت') {
  const now=new Date(), tz='Africa/Cairo';
  const fmt=opts=>new Intl.DateTimeFormat('ar-EG',{timeZone:tz,...opts}).format(now);
  const ops={'تاريخ':fmt({dateStyle:'full'}),'يوم اليوم':fmt({weekday:'long'}),'ساعة':fmt({timeStyle:'medium'}),'شهر اليوم':fmt({month:'long'}),'سنة':fmt({year:'numeric'}),'ثواني':Math.floor(now.getTime()/1000),'دقائق':Math.floor(now.getTime()/60000),'ساعات':Math.floor(now.getTime()/3600000),'اسبوع':fmt({weekday:'long',day:'numeric',month:'long'}),'توقيت':tz};out=ops[cmd];
 } else {
  const ops={'لغز':pick(riddles)[0],'حله':riddles.map(r=>r.join(' — ')).join('\n'),'معلومة':pick(facts),'تحية':'أهلًا وسهلًا!','حماس':'ابدأ بخطوة صغيرة اليوم!','ايموجي':pick(['✨','🎉','🌟','🎮','🚀']),'اسم فريق':pick(['النجوم','الصقور','البرق']),'اسم لعبة':pick(['رحلة القمر','مغامرة الجزيرة','عالم الألغاز']),'تحدي':'اذكر خمس كلمات تبدأ بحرف الميم.','اختبار':'ما عاصمة مصر؟ الإجابة: القاهرة.'};out=ops[cmd];
 }
 await send(out);return true;
}
