import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { downloadMediaMessage } from 'baileys';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { avTools } from '../media/avTools.js';
import { mediaSearchCommand } from '../downloads/mediaSearch.js';
import { isDeveloper } from '../../utils/permissions.js';

const root=path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.', 'son-backups');
const pending=new Map();
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const effects={
 'رمادي':i=>i.grayscale(), 'سيبيا':i=>i.tint('#b9956a'),
 'عكس':i=>i.negate(), 'مرآة':i=>i.flop(), 'قلب':i=>i.flip(),
 'حدة':i=>i.sharpen(), 'ضباب':i=>i.blur(3), 'ضباب قوي':i=>i.blur(8),
 'سطوع':i=>i.modulate({brightness:1.25}), 'تعتيم':i=>i.modulate({brightness:.75}),
 'تشبع':i=>i.modulate({saturation:1.6}), 'بهتان':i=>i.modulate({saturation:.5}),
 'بارد':i=>i.tint('#b7d8ff'), 'دافئ':i=>i.tint('#ffd2a0'),
 'يمين':i=>i.rotate(90), 'يسار':i=>i.rotate(270), 'نصف دورة':i=>i.rotate(180),
 'مربع':i=>i.resize(512,512,{fit:'cover'}), 'مصغر':i=>i.resize({width:320,withoutEnlargement:true}),
 'كبير':i=>i.resize({width:1200,withoutEnlargement:true}),
 'إطار':i=>i.extend({top:20,bottom:20,left:20,right:20,background:'#203454'}),
 'تباين':i=>i.linear(1.2,-20), 'ناعم':i=>i.median(3),
 'شفاف':i=>i.ensureAlpha(.65),
 'تدوير 45':i=>i.rotate(45), 'تدوير 135':i=>i.rotate(135),
 'تدوير 225':i=>i.rotate(225), 'تدوير 315':i=>i.rotate(315),
 'قص وسط':i=>i.resize(640,640,{fit:'cover'}),
 'صغير':i=>i.resize({width:160,withoutEnlargement:true}),
 'متوسط':i=>i.resize({width:800,withoutEnlargement:true}),
 'عريض':i=>i.resize(1200,675,{fit:'contain',background:'#ffffff'}),
 'طولي':i=>i.resize(675,1200,{fit:'contain',background:'#ffffff'}),
 'إطار أبيض':i=>i.extend({top:30,bottom:30,left:30,right:30,background:'#ffffff'}),
 'إطار أسود':i=>i.extend({top:30,bottom:30,left:30,right:30,background:'#000000'}),
 'إطار ذهبي':i=>i.extend({top:24,bottom:24,left:24,right:24,background:'#d4af37'}),
 'إطار أزرق':i=>i.extend({top:24,bottom:24,left:24,right:24,background:'#4388dd'}),
 'أبيض وأسود حاد':i=>i.grayscale().linear(1.3,-30),
 'أبيض وأسود ناعم':i=>i.grayscale().blur(1),
 'أحمر':i=>i.tint('#ef7777'), 'أخضر':i=>i.tint('#83cc91'),
 'أزرق':i=>i.tint('#82aaff'), 'بنفسجي':i=>i.tint('#bb99dd'),
 'برتقالي':i=>i.tint('#f2a866'), 'وردي':i=>i.tint('#f3a5c4'),
 'ضباب خفيف':i=>i.blur(1), 'ضباب متوسط':i=>i.blur(5),
 'حدة قوية':i=>i.sharpen(2), 'تباين قوي':i=>i.linear(1.5,-45),
 'إضاءة عالية':i=>i.modulate({brightness:1.5}),
 'تشبع قوي':i=>i.modulate({saturation:2}),
 'ألوان هادئة':i=>i.modulate({saturation:.7,brightness:1.1}),
 'رمادي داكن':i=>i.grayscale().modulate({brightness:.7}),
 'رمادي فاتح':i=>i.grayscale().modulate({brightness:1.3}),
 'قديم':i=>i.tint('#b49b79').modulate({saturation:.6}),
 'نيون':i=>i.modulate({saturation:2,brightness:1.2}).sharpen(),
 'انعكاس كامل':i=>i.flip().flop(),
 'خلفية بيضاء':i=>i.flatten({background:'#ffffff'}),
 'خلفية سوداء':i=>i.flatten({background:'#000000'})
};
const fmt=(title,lines)=>['🌌━━━━━━━━━━━━━━━━━━━━🌌','✨ SON BOT • '+title+' ✨','🌌━━━━━━━━━━━━━━━━━━━━🌌','',...lines,'','╰┈➤ SON • أدوات المحادثة'].join('\n');
const list=async()=>{await fs.mkdir(root,{recursive:true,mode:0o700});return (await fs.readdir(root)).filter(n=>/^\d{13}-[a-f0-9]{8}\.json$/.test(n)).sort().reverse();};
async function read(name){
 if(!(await list()).includes(name))throw Error('النسخة غير موجودة');
 const obj=JSON.parse(await fs.readFile(path.join(root,name),'utf8'));
 if(!obj.data || typeof obj.data.users!=='object'||!obj.data.users||hash(JSON.stringify(obj.data))!==obj.sha)throw Error('فشل فحص سلامة النسخة');
 return obj.data;
}
async function snapshot(){
 await fs.mkdir(root,{recursive:true,mode:0o700});
 const name=Date.now()+'-'+crypto.randomBytes(4).toString('hex')+'.json';
 const data=getDB();
 await fs.writeFile(path.join(root,name),JSON.stringify({data,sha:hash(JSON.stringify(data))}),{mode:0o600,flag:'wx'});
 return name;
}

const TEXT_TOOL_COMMANDS = [
 '.عدد الكلمات','.عدد الحروف','.عدد الأسطر','.عكس النص','.تنظيف النص',
 '.إزالة التشكيل','.ترقيم الأسطر','.ترتيب الأسطر','.عكس ترتيب الأسطر',
 '.حذف الأسطر المكررة','.دمج الأسطر','.تقسيم النص','.تكرار النص',
 '.اختصار النص','.ترميز نص','.فك ترميز نص','.تحويل الأرقام','.حساب',
 '.نسبة','.مقارنة نصين'
];
const PERSONAL_COMMANDS = [
 '.ملاحظاتي','.ملاحظة','.حذف ملاحظة','.تعديل ملاحظة','.بحث ملاحظة',
 '.تثبيت ملاحظة','.إلغاء تثبيت ملاحظة','.نسخ ملاحظة','.إحصائيات ملاحظاتي',
 '.مسح ملاحظاتي','.تأكيد مسح ملاحظاتي','.مهامي','.مهمة','.إنجاز مهمة',
 '.حذف مهمة','.تعديل مهمة','.أولوية مهمة','.مهام مكتملة','.بحث مهمة',
 '.مسح المهام المكتملة','.إحصائيات مهامي'
];
const normalizeArabicText=value=>String(value||'').normalize('NFKC').replace(/[ًٌٍَُِّْـ]/g,'').replace(/\s+/g,' ').trim();
const replaceDigits=(value,toArabic=false)=>String(value||'').replace(/[0-9٠-٩]/g,d=>{
 const latin='0123456789',arabic='٠١٢٣٤٥٦٧٨٩';
 const index=/[٠-٩]/.test(d)?arabic.indexOf(d):latin.indexOf(d);
 return toArabic?arabic[index]:latin[index];
});
function calculateSafeExpression(source){
 const input=String(source||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/,/g,'.');
 let index=0;
 const skip=()=>{while(/\s/.test(input[index]||''))index++;};
 const number=()=>{skip();const start=index;while(/[0-9.]/.test(input[index]||''))index++;const raw=input.slice(start,index);if(!raw||raw==='.')throw Error('رقم غير صالح');const n=Number(raw);if(!Number.isFinite(n))throw Error('رقم غير صالح');return n;};
 const factor=()=>{skip();if(input[index]==='+'){index++;return factor();}if(input[index]==='-'){index++;return -factor();}if(input[index]==='('){index++;const v=expression();skip();if(input[index]!==')')throw Error('قوس إغلاق مفقود');index++;return v;}return number();};
 const term=()=>{let v=factor();while(true){skip();const op=input[index];if(op!=='*'&&op!=='/'&&op!=='%')break;index++;const n=factor();if((op==='/'||op==='%')&&n===0)throw Error('لا يمكن القسمة على صفر');v=op==='*'?v*n:op==='/'?v/n:v%n;}return v;};
 const expression=()=>{let v=term();while(true){skip();const op=input[index];if(op!=='+'&&op!=='-')break;index++;const n=term();v=op==='+'?v+n:v-n;}return v;};
 const result=expression();skip();if(index!==input.length||!Number.isFinite(result))throw Error('استخدم أرقامًا وعمليات حسابية فقط');return result;
}
function textSimilarity(a,b){
 const left=Array.from(a),right=Array.from(b);if(!left.length&&!right.length)return 100;
 let previous=Array.from({length:right.length+1},(_,i)=>i);
 for(let i=1;i<=left.length;i++){const current=[i];for(let j=1;j<=right.length;j++)current[j]=Math.min(current[j-1]+1,previous[j]+1,previous[j-1]+(left[i-1]===right[j-1]?0:1));previous=current;}
 return Math.round((1-previous[right.length]/Math.max(left.length,right.length))*100);
}
function getNumberedItem(items,id){return items.find(item=>Number(item.id)===Number(id));}
async function sonTextUtility(sock,m,text,reply){
 const command=TEXT_TOOL_COMMANDS.slice().sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
 if(!command)return false;
 const args=text.slice(command.length).trim();
 if(command==='.عدد الكلمات'||command==='.عدد الحروف'||command==='.عدد الأسطر'){
  if(!args){await reply('اكتب النص بعد الأمر.');return true;}
  const count=command==='.عدد الكلمات'?args.split(/\s+/).filter(Boolean).length:command==='.عدد الحروف'?Array.from(args.replace(/\s/g,'')).length:args.split(/\r?\n/).length;
  await reply('📊 '+command.slice(1)+'\nالنتيجة: '+count);return true;
 }
 if(command==='.عكس النص'){if(!args){await reply('الاستخدام: .عكس النص اكتب النص');return true;}await reply(Array.from(args).reverse().join(''));return true;}
 if(command==='.تنظيف النص'){if(!args){await reply('الاستخدام: .تنظيف النص اكتب النص');return true;}await reply(args.replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').trim());return true;}
 if(command==='.إزالة التشكيل'){if(!args){await reply('الاستخدام: .إزالة التشكيل اكتب النص');return true;}await reply(args.normalize('NFKC').replace(/[ًٌٍَُِّْـ]/g,''));return true;}
 if(command==='.ترقيم الأسطر'||command==='.ترتيب الأسطر'||command==='.عكس ترتيب الأسطر'||command==='.حذف الأسطر المكررة'||command==='.دمج الأسطر'){
  if(!args){await reply('أرسل النص متعدد الأسطر بعد الأمر.');return true;}
  let lines=args.split(/\r?\n/);
  if(command==='.ترقيم الأسطر')lines=lines.map((line,i)=>(i+1)+'. '+line);
  if(command==='.ترتيب الأسطر')lines=lines.sort((a,b)=>a.localeCompare(b,'ar'));
  if(command==='.عكس ترتيب الأسطر')lines=lines.reverse();
  if(command==='.حذف الأسطر المكررة')lines=[...new Set(lines)];
  await reply(command==='.دمج الأسطر'?lines.join(' '):lines.join('\n'));return true;
 }
 if(command==='.تقسيم النص'||command==='.تكرار النص'||command==='.اختصار النص'){
  const match=args.match(/^(\d{1,4})\s*\|\s*([\s\S]+)$/);
  if(!match){await reply('الاستخدام: '+command+' العدد | النص');return true;}
  const amount=Number(match[1]),value=match[2];
  if(command==='.تقسيم النص'){if(amount<20||amount>1000){await reply('حجم الجزء يجب أن يكون من 20 إلى 1000 حرف.');return true;}const parts=Array.from({length:Math.ceil(value.length/amount)},(_,i)=>value.slice(i*amount,(i+1)*amount));await reply('✂️ عدد الأجزاء: '+parts.length+'\n\n'+parts.map((p,i)=>'〔'+(i+1)+'〕\n'+p).join('\n\n'));return true;}
  if(command==='.تكرار النص'){if(amount<1||amount>10){await reply('عدد التكرار من 1 إلى 10.');return true;}const out=Array(amount).fill(value).join('\n');await reply(out.slice(0,3500));return true;}
  if(amount<10||amount>2000){await reply('عدد الحروف المطلوب من 10 إلى 2000.');return true;}await reply(value.length>amount?value.slice(0,amount-1)+'…':value);return true;
 }
 if(command==='.ترميز نص'){if(!args){await reply('الاستخدام: .ترميز نص اكتب النص');return true;}await reply(Buffer.from(args,'utf8').toString('base64'));return true;}
 if(command==='.فك ترميز نص'){if(!args||!/^[A-Za-z0-9+/]*={0,2}$/.test(args)){await reply('أرسل نص Base64 صالحًا.');return true;}try{const decoded=Buffer.from(args,'base64').toString('utf8');if(decoded.includes('\uFFFD'))throw Error('invalid');await reply(decoded.slice(0,3500));}catch{await reply('تعذر فك الترميز.');}return true;}
 if(command==='.تحويل الأرقام'){
  const match=args.match(/^(عربي|عربية|انجليزي|إنجليزي)\s*\|\s*([\s\S]+)$/);
  if(!match){await reply('الاستخدام: .تحويل الأرقام عربي | 12345\nأو: .تحويل الأرقام انجليزي | ١٢٣٤٥');return true;}
  await reply(replaceDigits(match[2],/عربي/.test(match[1])));return true;
 }
 if(command==='.حساب'){
  if(!args){await reply('الاستخدام: .حساب (25 + 5) * 2');return true;}
  try{const result=calculateSafeExpression(args);await reply('🧮 الناتج: '+Number(result.toFixed(8)));}catch(error){await reply('⚠️ '+error.message);}return true;
 }
 if(command==='.نسبة'){
  const match=args.match(/^(-?\d+(?:\.\d+)?)\s*(?:%|بالمئة)?\s*(?:من|\/)\s*(-?\d+(?:\.\d+)?)$/);
  if(!match){await reply('الاستخدام: .نسبة 20 من 300');return true;}
  const part=Number(match[1]),total=Number(match[2]);if(total===0){await reply('لا يمكن حساب نسبة من صفر.');return true;}
  await reply('📊 '+part+' من '+total+' = '+Number((part/total*100).toFixed(4))+'%');return true;
 }
 if(command==='.مقارنة نصين'){
  const pair=args.split('|');if(pair.length!==2||!pair[0].trim()||!pair[1].trim()){await reply('الاستخدام: .مقارنة نصين النص الأول | النص الثاني');return true;}
  const a=pair[0].trim(),b=pair[1].trim();await reply('🔎 نتيجة المقارنة\nالتطابق التقريبي: '+textSimilarity(a,b)+'%\nالنصان '+(a===b?'متطابقان تمامًا.':'غير متطابقين تمامًا.'));return true;
 }
 return true;
}

const SON_EXTENDED_TEXT_COMMANDS = [
 '.استخراج الروابط','.استخراج الأرقام','.استخراج الإيميلات','.استخراج الهاشتاقات','.استخراج المنشنات',
 '.استخراج الإيموجي','.حذف الإيموجي','.عكس ترتيب الكلمات','.ترتيب الكلمات','.حذف الكلمات المكررة',
 '.عد الكلمات المكررة','.أطول كلمة','.أقصر كلمة','.تحويل النص لأحرف كبيرة','.تحويل النص لأحرف صغيرة',
 '.تبديل حالة الأحرف','.حذف علامات الترقيم','.تنسيق قائمة','.حذف التكرار من قائمة','.ترتيب أرقام',
 '.جمع أرقام','.متوسط أرقام','.وسيط أرقام','.منوال أرقام','.أكبر رقم','.أصغر رقم','.مدى الأرقام',
 '.تحويل حرارة','.تحويل طول','.تحويل وزن','.تحويل بيانات',
 ".استخراج التواريخ",
 ".استخراج الألوان",
 ".استخراج الاقتباسات",
 ".تطبيع Unicode",
 ".تحويل إلى عنوان",
 ".تنسيق اقتباس",
 ".تنسيق كود",
 ".تحويل CSV إلى قائمة",
 ".تحويل قائمة إلى CSV",
 ".تنسيق JSON",
 ".ضغط JSON",
 ".فحص JSON",
 ".استخراج مفاتيح JSON",
 ".عدد بايتات النص",
 ".بصمة النص",
 ".توليد UUID",
 ".توليد رمز عشوائي",
 ".تحويل ثواني",
 ".تحويل مدة إلى ثواني",
 ".حساب الأيام بين تاريخين",
 ".إضافة أيام لتاريخ",
 ".اليوم من التاريخ",
 ".حساب العمر",
 ".حساب فرق الوقت",
 ".تحويل تاريخ",
 ".تنسيق قائمة نقطية",
 ".تحويل نص إلى slug"
];
function sonExtendedNumbers(value){
 const normalized=String(value||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g,'.');
 const values=normalized.split(/[,\s|،;؛]+/).filter(Boolean).map(Number);
 if(!values.length||values.some(n=>!Number.isFinite(n)))throw Error('أدخل أرقامًا صحيحة مفصولة بمسافات أو فواصل.');
 return values;
}
function sonExtendedTextResult(command,args){
 const requireText=()=>{if(!args)throw Error('اكتب النص بعد الأمر.');return args;};
 const words=()=>requireText().split(/\s+/).filter(Boolean);
 if(command==='.استخراج الروابط')return [...new Set(requireText().match(/https?:\/\/[^\s<>()]+|www\.[^\s<>()]+/gi)||[])].join('\n')||'لم يتم العثور على روابط.';
 if(command==='.استخراج الأرقام')return (requireText().match(/[+-]?\d+(?:[.,٫]\d+)?/g)||[]).join('\n')||'لم يتم العثور على أرقام.';
 if(command==='.استخراج الإيميلات')return [...new Set(requireText().match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[])].join('\n')||'لم يتم العثور على عناوين بريد.';
 if(command==='.استخراج الهاشتاقات')return [...new Set(requireText().match(/#[\p{L}\p{N}_]+/gu)||[])].join('\n')||'لم يتم العثور على هاشتاقات.';
 if(command==='.استخراج المنشنات')return [...new Set(requireText().match(/@\d{5,20}/g)||[])].join('\n')||'لم يتم العثور على منشنات أرقام.';
 if(command==='.استخراج الإيموجي')return [...new Set(Array.from(requireText()).filter(c=>/\p{Extended_Pictographic}/u.test(c)))].join(' ')||'لم يتم العثور على إيموجي.';
 if(command==='.حذف الإيموجي')return requireText().replace(/\p{Extended_Pictographic}/gu,'').replace(/\s{2,}/g,' ').trim();
 if(command==='.عكس ترتيب الكلمات')return words().reverse().join(' ');
 if(command==='.ترتيب الكلمات')return words().sort((a,b)=>a.localeCompare(b,'ar')).join('\n');
 if(command==='.حذف الكلمات المكررة')return [...new Set(words())].join(' ');
 if(command==='.عد الكلمات المكررة'){
  const counts=new Map();for(const w of words()){const k=w.toLocaleLowerCase('ar');counts.set(k,(counts.get(k)||0)+1);}
  const repeated=[...counts].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]);
  return repeated.length?repeated.map(([w,n])=>w+' — '+n+' مرات').join('\n'):'لا توجد كلمات مكررة.';
 }
 if(command==='.أطول كلمة'||command==='.أقصر كلمة'){
  const list=words().sort((a,b)=>Array.from(a).length-Array.from(b).length);
  return command==='.أطول كلمة'?list[list.length-1]+' ('+Array.from(list[list.length-1]).length+' حرفًا)':list[0]+' ('+Array.from(list[0]).length+' حرفًا)';
 }
 if(command==='.تحويل النص لأحرف كبيرة')return requireText().toLocaleUpperCase('en');
 if(command==='.تحويل النص لأحرف صغيرة')return requireText().toLocaleLowerCase('en');
 if(command==='.تبديل حالة الأحرف')return Array.from(requireText()).map(c=>c===c.toUpperCase()?c.toLowerCase():c.toUpperCase()).join('');
 if(command==='.حذف علامات الترقيم')return requireText().replace(/[\p{P}\p{S}]/gu,' ').replace(/\s+/g,' ').trim();
 if(command==='.تنسيق قائمة'||command==='.حذف التكرار من قائمة'){
  const list=requireText().split(/[،,;؛|]/).map(x=>x.trim()).filter(Boolean);
  const unique=command==='.حذف التكرار من قائمة'?[...new Set(list)]:list;
  return unique.map((x,i)=>(i+1)+'. '+x).join('\n')||'القائمة فارغة.';
 }
 if(command==='.ترتيب أرقام'){
  const values=sonExtendedNumbers(requireText());return values.sort((a,b)=>a-b).join('\n');
 }
 if(['.جمع أرقام','.متوسط أرقام','.وسيط أرقام','.منوال أرقام','.أكبر رقم','.أصغر رقم','.مدى الأرقام'].includes(command)){
  const values=sonExtendedNumbers(requireText()),sorted=[...values].sort((a,b)=>a-b);
  if(command==='.جمع أرقام')return 'المجموع: '+values.reduce((a,b)=>a+b,0);
  if(command==='.متوسط أرقام')return 'المتوسط: '+(values.reduce((a,b)=>a+b,0)/values.length);
  if(command==='.وسيط أرقام'){const mid=Math.floor(sorted.length/2);return 'الوسيط: '+(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2);}
  if(command==='.منوال أرقام'){const counts=new Map();for(const n of values)counts.set(n,(counts.get(n)||0)+1);const max=Math.max(...counts.values());return max===1?'لا يوجد منوال؛ كل الأرقام مختلفة.':'المنوال: '+[...counts].filter(([,n])=>n===max).map(([n])=>n).join('، ');}
  if(command==='.أكبر رقم')return 'أكبر رقم: '+Math.max(...values);
  if(command==='.أصغر رقم')return 'أصغر رقم: '+Math.min(...values);
  return 'المدى: '+(Math.max(...values)-Math.min(...values));
 }
 if(command==='.تحويل حرارة'||command==='.تحويل طول'||command==='.تحويل وزن'||command==='.تحويل بيانات'){
  const match=requireText().match(/^\s*(-?\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)\s*(?:إلى|الى|to)\s*([a-zA-Z]+)\s*$/i);
  if(!match)throw Error('الصيغة: .'+command.slice(1)+' 25 C إلى F');
  const value=Number(match[1].replace(',','.')),from=match[2].toLowerCase(),to=match[3].toLowerCase();
  const maps={
   '.تحويل حرارة':{c: v=>v,f:v=>v*9/5+32,k:v=>v+273.15},
   '.تحويل طول':{mm:v=>v/1000,cm:v=>v/100,m:v=>v,km:v=>v*1000,in:v=>v*.0254,ft:v=>v*.3048},
   '.تحويل وزن':{mg:v=>v/1000000,g:v=>v/1000,kg:v=>v,t:v=>v*1000,lb:v=>v*.45359237},
   '.تحويل بيانات':{b:v=>v,kb:v=>v*1024,mb:v=>v*1024**2,gb:v=>v*1024**3,tb:v=>v*1024**4}
  };
  const units=maps[command];if(!units[from]||!units[to])throw Error('الوحدات غير مدعومة. حرارة: C/F/K، طول: mm/cm/m/km/in/ft، وزن: mg/g/kg/t/lb، بيانات: B/KB/MB/GB/TB.');
  let base=units[from](value),result;
  if(command==='.تحويل حرارة'){
   if(from==='c')base=value;else if(from==='f')base=(value-32)*5/9;else base=value-273.15;
   result=to==='c'?base:to==='f'?base*9/5+32:base+273.15;
  }else result=base/(to==='b'?1:to==='kb'?1024:to==='mb'?1024**2:to==='gb'?1024**3:to==='tb'?1024**4:to==='mm'?0.001:to==='cm'?0.01:to==='m'?1:to==='km'?1000:to==='in'?0.0254:to==='ft'?0.3048:to==='mg'?0.000001:to==='g'?0.001:to==='kg'?1:to==='t'?1000:to==='lb'?0.45359237:1);
  return value+' '+from.toUpperCase()+' = '+Number(result.toPrecision(10))+' '+to.toUpperCase();
 }

  const dateOnly=v=>{const m=String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return null;const d=new Date(Date.UTC(+m[1],+m[2]-1,+m[3]));return d.getUTCFullYear()===+m[1]&&d.getUTCMonth()===+m[2]-1&&d.getUTCDate()===+m[3]?d:null;};
  if(command==='.استخراج التواريخ')return [...new Set(requireText().match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g)||[])].join('\n')||'لا توجد تواريخ.';
  if(command==='.استخراج الألوان')return [...new Set(requireText().match(/#[0-9a-fA-F]{3,8}\b/g)||[])].join('\n')||'لا توجد أكواد ألوان.';
  if(command==='.استخراج الاقتباسات')return [...new Set([...requireText().matchAll(/["“”«»](.+?)["“”«»]/g)].map(m=>m[1]))].join('\n')||'لا توجد اقتباسات.';
  if(command==='.تطبيع Unicode'){const m=requireText().match(/^(NFC|NFD|NFKC|NFKD)\s*\|\s*([\s\S]+)$/i);if(!m)throw Error('الاستخدام: .تطبيع Unicode NFC | النص');return m[2].normalize(m[1].toUpperCase());}
  if(command==='.تحويل إلى عنوان')return words().map(w=>w[0].toLocaleUpperCase('en')+w.slice(1).toLocaleLowerCase('en')).join(' ');
  if(command==='.تنسيق اقتباس')return requireText().split(/\r?\n/).map(x=>'> '+x).join('\n');
  if(command==='.تنسيق كود'){const f=String.fromCharCode(96).repeat(3);return f+'\n'+requireText()+'\n'+f;}
  if(command==='.تحويل CSV إلى قائمة')return requireText().split(/\r?\n/).flatMap(x=>x.split(/[,،;]/)).map(x=>x.trim()).filter(Boolean).map((x,i)=>(i+1)+'. '+x).join('\n');
  if(command==='.تحويل قائمة إلى CSV')return requireText().split(/\r?\n/).map(x=>x.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim()).filter(Boolean).map(x=>'"'+x.replace(/"/g,'""')+'"').join(',');
  if(['.تنسيق JSON','.ضغط JSON','.فحص JSON','.استخراج مفاتيح JSON'].includes(command)){let v;try{v=JSON.parse(requireText());}catch{throw Error('JSON غير صالح.');}if(command==='.فحص JSON')return 'JSON صالح.';if(command==='.تنسيق JSON')return JSON.stringify(v,null,2);if(command==='.ضغط JSON')return JSON.stringify(v);return v&&typeof v==='object'&&!Array.isArray(v)?Object.keys(v).join('\n'):'الجذر ليس كائنًا.';}
  if(command==='.عدد بايتات النص')return 'الأحرف: '+Array.from(requireText()).length+'\nUTF-8: '+Buffer.byteLength(args,'utf8')+' بايت.';
  if(command==='.بصمة النص')return crypto.createHash('sha256').update(requireText()).digest('hex');
  if(command==='.توليد UUID')return crypto.randomUUID();
  if(command==='.توليد رمز عشوائي'){const n=Number(args);if(!Number.isInteger(n)||n<8||n>64)throw Error('الطول من 8 إلى 64.');return crypto.randomBytes(Math.ceil(n/2)).toString('hex').slice(0,n);}
  if(command==='.تحويل ثواني'){const n=Number(requireText());if(!Number.isFinite(n)||n<0)throw Error('أدخل عدد ثوانٍ موجبًا.');const s=Math.floor(n);return Math.floor(s/86400)+' يوم، '+Math.floor(s%86400/3600)+' ساعة، '+Math.floor(s%3600/60)+' دقيقة، '+s%60+' ثانية.';}
  if(command==='.تحويل مدة إلى ثواني'){const m=requireText().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/);if(!m||+m[2]>59||+m[3]>59)throw Error('الصيغة: HH:MM:SS أو MM:SS');return String((+(m[1]||0))*3600+(+m[2])*60+(+m[3]))+' ثانية.';}
  if(command==='.حساب الأيام بين تاريخين'){const p=requireText().split('|').map(x=>dateOnly(x.trim()));if(p.length!==2||p.some(x=>!x))throw Error('استخدم YYYY-MM-DD | YYYY-MM-DD');return Math.abs(p[1]-p[0])/86400000+' يوم.';}
  if(command==='.إضافة أيام لتاريخ'){const m=requireText().match(/^(\d{4}-\d{2}-\d{2})\s*\|\s*(-?\d+)$/),d=m&&dateOnly(m[1]);if(!m||!d)throw Error('استخدم YYYY-MM-DD | عدد الأيام');d.setUTCDate(d.getUTCDate()+Number(m[2]));return d.toISOString().slice(0,10);}
  if(command==='.اليوم من التاريخ'){const d=dateOnly(requireText());if(!d)throw Error('استخدم YYYY-MM-DD');return new Intl.DateTimeFormat('ar-EG',{weekday:'long',timeZone:'UTC'}).format(d);}
  if(command==='.حساب العمر'){const d=dateOnly(requireText()),n=new Date();if(!d||d>n)throw Error('تاريخ غير صالح؛ استخدم YYYY-MM-DD');let a=n.getUTCFullYear()-d.getUTCFullYear();if(n.getUTCMonth()<d.getUTCMonth()||(n.getUTCMonth()===d.getUTCMonth()&&n.getUTCDate()<d.getUTCDate()))a--;return a+' سنة.';}
  if(command==='.حساب فرق الوقت'){const m=requireText().match(/^(\d{1,2}):(\d{2})\s*\|\s*(\d{1,2}):(\d{2})$/);if(!m||+m[1]>23||+m[3]>23||+m[2]>59||+m[4]>59)throw Error('استخدم 09:30 | 17:15');const n=Math.abs((+m[3]*60 + +m[4])-(+m[1]*60 + +m[2]));return Math.floor(n/60)+' ساعة و'+n%60+' دقيقة.';}
  if(command==='.تحويل تاريخ'){const d=new Date(requireText());if(!Number.isFinite(d.getTime()))throw Error('تاريخ غير صالح.');return new Intl.DateTimeFormat('ar-EG',{dateStyle:'full',timeZone:'UTC'}).format(d);}
  if(command==='.تنسيق قائمة نقطية')return requireText().split(/\r?\n|[،,]/).map(x=>x.trim()).filter(Boolean).map(x=>'• '+x).join('\n');
  if(command==='.تحويل نص إلى slug')return requireText().normalize('NFKC').toLocaleLowerCase('en').trim().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'');
 return null;
}
async function sonExtendedTextUtility(text,reply){
 const command=SON_EXTENDED_TEXT_COMMANDS.slice().sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
 if(!command)return false;
 try{
  const args=text.slice(command.length).trim();
  if(!args){await reply('الاستخدام: '+command+' ثم البيانات المطلوبة.');return true;}
  const result=sonExtendedTextResult(command,args);
  await reply(String(result??'تعذر تنفيذ العملية.').slice(0,3500));
 }catch(error){await reply('⚠️ '+String(error.message||'تعذر تنفيذ الأمر.').slice(0,220));}
 return true;
}

async function sonPersonalTools(sock,m,text,sender,reply){
 const command=PERSONAL_COMMANDS.slice().sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
 if(!command)return false;
 const jid=m.key.remoteJid;
 if(jid.endsWith('@g.us')){await reply('🔒 الملاحظات والمهام الشخصية متاحة في الخاص فقط حفاظًا على خصوصيتك.');return true;}
 const user=getUser(sender);user.sonNotes=Array.isArray(user.sonNotes)?user.sonNotes:[];user.sonTasks=Array.isArray(user.sonTasks)?user.sonTasks:[];
 const args=text.slice(command.length).trim(),save=()=>saveDB(getDB()),now=()=>Date.now();
 const noteById=id=>getNumberedItem(user.sonNotes,id),taskById=id=>getNumberedItem(user.sonTasks,id);
 if(command==='.ملاحظة'){
  if(!args){await reply('📝 الاستخدام: .ملاحظة اكتب ملاحظتك');return true;}
  if(args.length>1200){await reply('الملاحظة طويلة. الحد الأقصى 1200 حرف.');return true;}
  const item={id:(Number(user.sonNextNoteId)||0)+1,text:args,pinned:false,createdAt:now(),updatedAt:now()};user.sonNextNoteId=item.id;user.sonNotes.push(item);save();await reply('✅ تم حفظ الملاحظة رقم '+item.id+'.');return true;
 }
 if(command==='.ملاحظاتي'){
  const items=user.sonNotes.slice().sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.id-a.id).slice(0,30);
  await reply('📝 ملاحظاتي ('+user.sonNotes.length+')\n'+(items.length?items.map(x=>(x.pinned?'📌 ':'• ')+'#'+x.id+' — '+x.text.slice(0,120)).join('\n'):'لا توجد ملاحظات محفوظة.'));return true;
 }
 if(command==='.حذف ملاحظة'||command==='.تثبيت ملاحظة'||command==='.إلغاء تثبيت ملاحظة'||command==='.نسخ ملاحظة'){
  const id=Number(args),item=noteById(id);if(!Number.isInteger(id)||!item){await reply('رقم الملاحظة غير صحيح. استخدم .ملاحظاتي لعرض الأرقام.');return true;}
  if(command==='.حذف ملاحظة'){user.sonNotes=user.sonNotes.filter(x=>x.id!==id);save();await reply('🗑️ تم حذف الملاحظة #'+id+'.');return true;}
  if(command==='.تثبيت ملاحظة'){item.pinned=true;save();await reply('📌 تم تثبيت الملاحظة #'+id+'.');return true;}
  if(command==='.إلغاء تثبيت ملاحظة'){item.pinned=false;save();await reply('تم إلغاء تثبيت الملاحظة #'+id+'.');return true;}
  const copy={...item,id:(Number(user.sonNextNoteId)||0)+1,pinned:false,createdAt:now(),updatedAt:now()};user.sonNextNoteId=copy.id;user.sonNotes.push(copy);save();await reply('📄 تم نسخ الملاحظة إلى رقم '+copy.id+'.');return true;
 }
 if(command==='.تعديل ملاحظة'){
  const match=args.match(/^(\d+)\s*\|\s*([\s\S]+)$/),item=match&&noteById(Number(match[1]));if(!match||!item){await reply('الاستخدام: .تعديل ملاحظة رقم | النص الجديد');return true;}
  if(match[2].length>1200){await reply('الحد الأقصى 1200 حرف.');return true;}item.text=match[2];item.updatedAt=now();save();await reply('✏️ تم تعديل الملاحظة #'+item.id+'.');return true;
 }
 if(command==='.بحث ملاحظة'){
  if(!args){await reply('الاستخدام: .بحث ملاحظة كلمة البحث');return true;}
  const found=user.sonNotes.filter(x=>normalizeArabicText(x.text).includes(normalizeArabicText(args))).slice(0,15);
  await reply('🔎 نتائج الملاحظات\n'+(found.length?found.map(x=>'#'+x.id+' — '+x.text.slice(0,180)).join('\n'):'لا توجد نتائج.'));return true;
 }
 if(command==='.إحصائيات ملاحظاتي'){await reply('📊 ملاحظاتك\nالإجمالي: '+user.sonNotes.length+'\nالمثبتة: '+user.sonNotes.filter(x=>x.pinned).length+'\nآخر إضافة: '+(user.sonNotes.length?new Date(user.sonNotes[user.sonNotes.length-1].createdAt).toLocaleString('ar-EG'):'لا يوجد'));return true;}
 if(command==='.مسح ملاحظاتي'){user.sonClearNotesUntil=now()+120000;save();await reply('⚠️ لتأكيد حذف كل ملاحظاتك خلال دقيقتين اكتب: .تأكيد مسح ملاحظاتي');return true;}
 if(command==='.تأكيد مسح ملاحظاتي'){
  if(Number(user.sonClearNotesUntil||0)<now()){await reply('انتهت مهلة التأكيد. اكتب .مسح ملاحظاتي لبدء طلب جديد.');return true;}
  user.sonNotes=[];delete user.sonClearNotesUntil;save();await reply('✅ تم مسح جميع ملاحظاتك.');return true;
 }
 if(command==='.مهمة'){
  if(!args){await reply('📌 الاستخدام: .مهمة اكتب وصف المهمة');return true;}
  if(args.length>300){await reply('الحد الأقصى لوصف المهمة 300 حرف.');return true;}
  const item={id:(Number(user.sonNextTaskId)||0)+1,text:args,status:'open',priority:'متوسطة',createdAt:now(),completedAt:null};user.sonNextTaskId=item.id;user.sonTasks.push(item);save();await reply('✅ تمت إضافة المهمة #'+item.id+'.');return true;
 }
 if(command==='.مهامي'||command==='.مهام مكتملة'){
  const items=user.sonTasks.filter(x=>command==='.مهام مكتملة'?x.status==='done':x.status!=='done').slice(-30).reverse();
  await reply((command==='.مهام مكتملة'?'🏁 المهام المكتملة':'📌 مهامي')+'\n'+(items.length?items.map(x=>'#'+x.id+' '+(x.status==='done'?'✅':'▫️')+' ['+x.priority+'] '+x.text).join('\n'):'لا توجد مهام في هذه القائمة.'));return true;
 }
 if(command==='.إنجاز مهمة'||command==='.حذف مهمة'){
  const id=Number(args),item=taskById(id);if(!Number.isInteger(id)||!item){await reply('رقم المهمة غير صحيح. استخدم .مهامي.');return true;}
  if(command==='.إنجاز مهمة'){item.status='done';item.completedAt=now();save();await reply('🏁 تم إنجاز المهمة #'+id+'.');return true;}
  user.sonTasks=user.sonTasks.filter(x=>x.id!==id);save();await reply('🗑️ تم حذف المهمة #'+id+'.');return true;
 }
 if(command==='.تعديل مهمة'){
  const match=args.match(/^(\d+)\s*\|\s*([\s\S]+)$/),item=match&&taskById(Number(match[1]));if(!match||!item){await reply('الاستخدام: .تعديل مهمة رقم | الوصف الجديد');return true;}
  if(match[2].length>300){await reply('الحد الأقصى 300 حرف.');return true;}item.text=match[2];save();await reply('✏️ تم تعديل المهمة #'+item.id+'.');return true;
 }
 if(command==='.أولوية مهمة'){
  const match=args.match(/^(\d+)\s+(عالية|متوسطة|منخفضة)$/),item=match&&taskById(Number(match[1]));if(!match||!item){await reply('الاستخدام: .أولوية مهمة رقم عالية|متوسطة|منخفضة');return true;}
  item.priority=match[2];save();await reply('⭐ تم تغيير أولوية المهمة #'+item.id+' إلى '+item.priority+'.');return true;
 }
 if(command==='.بحث مهمة'){
  if(!args){await reply('الاستخدام: .بحث مهمة كلمة البحث');return true;}
  const found=user.sonTasks.filter(x=>normalizeArabicText(x.text).includes(normalizeArabicText(args))).slice(0,15);
  await reply('🔎 نتائج المهام\n'+(found.length?found.map(x=>'#'+x.id+' — '+(x.status==='done'?'مكتملة':'مفتوحة')+' — '+x.text).join('\n'):'لا توجد نتائج.'));return true;
 }
 if(command==='.مسح المهام المكتملة'){
  const before=user.sonTasks.length;user.sonTasks=user.sonTasks.filter(x=>x.status!=='done');save();await reply('🧹 تم حذف '+(before-user.sonTasks.length)+' مهمة مكتملة.');return true;
 }
 if(command==='.إحصائيات مهامي'){await reply('📊 إحصائيات المهام\nالإجمالي: '+user.sonTasks.length+'\nالمفتوحة: '+user.sonTasks.filter(x=>x.status!=='done').length+'\nالمكتملة: '+user.sonTasks.filter(x=>x.status==='done').length);return true;}
 return true;
}

export async function extraTools(sock,m,raw,sender){
 const text=String(raw||'').trim().replace(/\s+/g,' ');
 const jid=m.key.remoteJid;
 const reply=t=>sock.sendMessage(jid,{text:t},{quoted:m});
 if(await sonExtendedTextUtility(text,reply))return true;
 if(await sonTextUtility(sock,m,text,reply))return true;
 if(await sonPersonalTools(sock,m,text,sender,reply))return true;
 if(await avTools(sock,m,text))return true;
 if(['.وسائط','.ادوات وسائط','.أدوات وسائط'].includes(text)){
  await reply(fmt('مختبر الوسائط',[
   '╭─〔 🖼️ الصور 〕','│ .تأثير صورة','│ .تأثير صورة رمادي','│ .معلومات صورة','│ .قص صورة','│ .ضغط صورة','│ .تدوير صورة','╰────────',
   '╭─〔 🎭 الملصقات 〕','│ .ملصق','│ .ملصق متحرك','│ .ملصق نص','│ .ملصقات','╰────────',
   '╭─〔 🎧 الصوت والفيديو 〕','│ .ادوات صوت','│ .ادوات فيديو','╰────────','╭─〔 🔎 البحث 〕','│ .وسائط صورة كلمة','│ .صوت كلمة','│ .فيديو كلمة','│ .مكتبة وسائط','╰────────',
   '✦ رد على صورة ثم اكتب .تأثير صورة لعرض '+Object.keys(effects).length+' تأثيرًا.',
   '✦ النسخ الاحتياطي للمطور: .النسخ الاحتياطي'
  ]));return true;
 }
 if(text==='.تأثير صورة'){
  await reply(fmt('تأثيرات الصور',['رد على صورة ثم اكتب .تأثير صورة اسم التأثير','',...Object.keys(effects).map((n,i)=>'✦ '+(i+1)+' • '+n)]));return true;
 }
 if(text.startsWith('.تأثير صورة ')){
  const name=text.slice('.تأثير صورة '.length);
  const effect=Object.hasOwn(effects,name) ? effects[name] : Object.values(effects)[Number(name)-1];
  if(!effect){await reply('⚠️ اكتب .تأثير صورة لعرض التأثيرات.');return true;}
  try{
   const ctx=m.message?.extendedTextMessage?.contextInfo||m.message?.imageMessage?.contextInfo||{};
   const q=ctx.quotedMessage?{key:{remoteJid:jid,id:ctx.stanzaId,participant:ctx.participant},message:ctx.quotedMessage}:m;
   if(!q.message?.imageMessage && !q.message?.stickerMessage)throw Error('رد على صورة أو ملصق.');
   const b=await downloadMediaMessage(q,'buffer',{},{});
   if(b.length>15*1024*1024)throw Error('الصورة أكبر من 15 ميجابايت.');
   const out=await effect(sharp(b,{limitInputPixels:25000000}).rotate()).png().toBuffer();
   await sock.sendMessage(jid,{image:out,caption:'✨ '+name},{quoted:m});
  }catch(e){await reply('⚠️ تعذر تعديل الصورة: '+String(e.message).slice(0,120));}
  return true;
 }
 if(text.startsWith('.بحث صور ') || text.startsWith('.بحث صوت ') || text.startsWith('.بحث فيديو ')){
  const match=text.match(/^\.بحث (صور|صوت|فيديو) (.+)$/);
  if(match) return await mediaSearchCommand(sock,m,'.وسائط '+({صور:'صورة',صوت:'صوت',فيديو:'فيديو'}[match[1]])+' '+match[2]);
 }
 if(['.بحث','.مركز البحث'].includes(text)){
  await reply(fmt('مركز البحث',['╭─〔 🌐 المعرفة 〕','│ .بحث سؤالك','│ .بحث ويب سؤالك','│ .بحث انمي اسم','│ .بحث شخصية اسم','│ .بحث قرآن كلمة','╰────────','╭─〔 🎞️ الوسائط 〕','│ .بحث صور كلمة','│ .بحث فيديو كلمة','│ .بحث صوت كلمة','│ .مكتبة وسائط','╰────────','✦ النتائج حسب المصادر المتاحة.']));return true;
 }
 if(!/^\.(النسخ الاحتياطي|نسخ|النسخ|فحص نسخة|استرجاع نسخة|تأكيد استرجاع|حذف نسخة|تأكيد حذف نسخة|حالة النسخ)(?: |$)/.test(text))return false;
 if(!isDeveloper(sender)||jid.endsWith('@g.us')){await reply('⛔ أدوات النسخ الاحتياطي للمطور في الخاص فقط.');return true;}
 try{
  const [cmd,...rest]=text.slice(1).split(' ');
  const arg=rest.join(' ');
  if(text==='.النسخ الاحتياطي'||text==='.حالة النسخ'||text==='.النسخ'){
   const names=await list();
   await reply(fmt('النسخ الاحتياطي',['📦 نسخ قاعدة البيانات: '+names.length,...names.slice(0,20).map(n=>'• '+n),'','✦ .نسخ','✦ .فحص نسخة اسم','✦ .استرجاع نسخة اسم','✦ .حذف نسخة اسم','🔒 لا تشمل جلسة واتساب أو ملفات المشروع.']));return true;
  }
  if(text==='.نسخ'){await reply('✅ تم إنشاء نسخة قاعدة البيانات: '+await snapshot());return true;}
  if(text.startsWith('.فحص نسخة ')){await read(text.slice('.فحص نسخة '.length));await reply('✅ اجتازت النسخة فحص سلامة المحتوى.');return true;}
  const match=text.match(/^\.(استرجاع نسخة|حذف نسخة|تأكيد استرجاع|تأكيد حذف نسخة) (.+)$/);
  if(match){
   const [,op,name]=match;
   const data=op.startsWith('تأكيد')?null:await read(name);
   const action=op.includes('استرجاع')?'restore':'delete';
   const key=String(sender);
   if(!op.startsWith('تأكيد')){
    const token=crypto.randomBytes(4).toString('hex');
    pending.set(key,{action,name,token,expires:Date.now()+120000});
    await reply('⚠️ '+(action==='restore'?'سيتم استبدال قاعدة البيانات الحالية بعد أخذ نسخة منها.':'سيتم حذف النسخة المحددة.')+'\nللتأكيد خلال دقيقتين: .'+(action==='restore'?'تأكيد استرجاع':'تأكيد حذف نسخة')+' '+token);
   }else{
    const p=pending.get(key);
    if(!p||p.action!==action||p.token!==name||p.expires<Date.now())throw Error('التأكيد غير صالح؛ ابدأ العملية مجددًا.');
    pending.delete(key);
    if(action==='restore'){const restored=await read(p.name);const before=await snapshot();saveDB(restored);await reply('✅ تم استرجاع قاعدة البيانات. النسخة السابقة: '+before);}
    else{await fs.unlink(path.join(root,p.name));await reply('🗑️ تم حذف النسخة.');}
   }
   return true;
  }
  await reply('📦 اكتب .النسخ لعرض النسخ والتعليمات.');
 }catch(e){await reply('⚠️ '+String(e.message).slice(0,160));}
 return true;
}
