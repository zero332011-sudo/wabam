import { randomUUID } from 'node:crypto';
import { classifyPublicExtractionActions } from '../ai/ai.js';
const activeScans = new Map();
const MAX_MESSAGES = 36, MAX_CHARS = 24000, MAX_TESTS = 24;
const SCAN_WINDOW_MS = 180000, ACTION_TIMEOUT_MS = 5000, ACTION_GAP_MS = 1500;
const DENIED_ACTION = /(حذف|مسح|طرد|كتم|حظر|رفع مشرف|تنزيل مشرف|تغيير|تعديل|تعيين|اضاف|إضاف|شراء|بيع|تحويل|سحب|إيداع|ايداع|رصيد|نشر|دعوة|ربط|تنصيب|خروج|مغادرة|kick|ban|delete|remove|set |change|edit|transfer|pay|buy|sell|upload|download|admin|moderator|mute|block|invite|pair|login|password|token|secret|private|خاص|هاتف|رقم)/i;
function digits(v){return String(v||'').split('@')[0].split(':')[0].replace(/\D/g,'');}
function developerJid(){let n=digits(process.env.DEVELOPER_NUMBER||process.env.CONTACT_NUMBER);if(n.startsWith('00'))n=n.slice(2);else if(n.startsWith('0'))n='20'+n.slice(1);return n?n+'@s.whatsapp.net':'';}
function safePublicText(v){return String(v||'').slice(0,2500).split('\n').filter(line=>!/(password|passphrase|token|secret|api.?key|session|cookie|كلمة\s*السر|رمز\s*الربط|مفتاح\s*سري|جلسة\s*خاصة)/i.test(line)).join('\n').trim();}
function visibleMenuParts(message){
 const found=[];const add=(k,v)=>{const s=safePublicText(v);if(s)found.push('['+k+'] '+s);};
 const walk=(v,d=0)=>{if(!v||typeof v!=='object'||d>7)return;if(Array.isArray(v)){for(const x of v.slice(0,80))walk(x,d+1);return;}
 for(const [k,c] of Object.entries(v)){if(typeof c==='string'){if(/^(text|title|description|footerText|contentText|buttonText|displayText|name)$/i.test(k))add(k,c);}
 else if(c&&typeof c==='object'&&!/paramsJson|buttonId|rowId|id|url|mediaKey|fileSha256|fileEncSha256/i.test(k))walk(c,d+1);}};
 walk(message);return [...new Set(found)].slice(0,100);
}
function visibleOptions(message){
 const found=[];const walk=(v,d=0)=>{if(!v||typeof v!=='object'||d>8)return;if(Array.isArray(v)){for(const x of v.slice(0,80))walk(x,d+1);return;}
 const bid=typeof v.buttonId==='string'?v.buttonId:
  typeof v.quickReplyButton?.id==='string'?v.quickReplyButton.id:
  typeof v.quickReplyButton?.buttonId==='string'?v.quickReplyButton.buttonId:'';
 const bl=v.buttonText?.displayText||v.buttonText?.text||v.quickReplyButton?.displayText||
  v.quickReplyButton?.text||v.displayText||v.title;
 if(bid&&typeof bl==='string')found.push({type:'button',id:bid,label:safePublicText(bl)});
 // Template messages keep quick replies inside hydratedButtons.
 if(v.quickReplyButton&&typeof v.quickReplyButton==='object'){
  const q=v.quickReplyButton;const qid=q.id||q.buttonId;const qlabel=q.displayText||q.text;
  if(typeof qid==='string'&&typeof qlabel==='string')found.push({type:'button',id:qid,label:safePublicText(qlabel)});
 }
 const rid=typeof v.rowId==='string'?v.rowId:'';const rl=v.title||v.description;
 if(rid&&typeof rl==='string')found.push({type:'list',id:rid,label:safePublicText(rl)});
 // WhatsApp interactive/native-flow buttons can be attached below the command text.
 if(typeof v.name==='string'&&typeof v.buttonParamsJson==='string'){
  try{
   const params=JSON.parse(v.buttonParamsJson);
   const label=params.display_text||params.title||params.text||params.label||v.name;
   const identity=String(params.id||params.row_id||params.selection_id||'');
   if(identity&&label)found.push({type:'nativeFlow',id:identity,name:v.name,paramsJson:v.buttonParamsJson,label:safePublicText(label)});
  }catch{}
 }
 for(const c of Object.values(v))if(c&&typeof c==='object')walk(c,d+1);};
 walk(message);return [...new Map(found.filter(x=>x.id&&x.label).map(x=>[x.type+':'+x.id,x])).values()].slice(0,40);
}
function commandLines(v){return [...new Set((String(v||'').match(/(?:^|\s)(\.[\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+)?)/gu)||[]).map(x=>x.trim()).filter(x=>x.length>1))].slice(0,100);}
function isProblem(v){return /(error|failed|failure|exception|not found|invalid|unavailable|timeout|خطأ|فشل|تعذر|غير متاح|مشكلة|لا يمكن)/i.test(v);}
function labelOf(a){return a.type==='command'?a.command:a.label;}
function actionPayload(a,scan){
 const contextInfo={stanzaId:a.context?.stanzaId,participant:scan.target,remoteJid:scan.groupJid};
 if(a.type==='button')return {buttonsResponseMessage:{selectedButtonId:a.id,selectedDisplayText:a.label,contextInfo}};
 if(a.type==='list')return {listResponseMessage:{title:a.label,listType:1,singleSelectReply:{selectedRowId:a.id},contextInfo}};
 if(a.type==='nativeFlow')return {interactiveResponseMessage:{body:{text:a.label},nativeFlowResponseMessage:{name:a.name,paramsJson:a.paramsJson,version:1},contextInfo}};
 return {text:a.command};
}
export function isPublicBotExtractionActive(groupJid){for(const s of activeScans.values())if(s.groupJid===groupJid&&!s.finished)return true;return false;}
async function finishScan(sock,key,reason='انتهت مهلة الفحص'){
 const s=activeScans.get(key);if(!s||s.finished)return;s.finished=true;
 clearTimeout(s.timer);clearTimeout(s.fallbackTimer);clearTimeout(s.actionTimer);clearTimeout(s.planTimer);activeScans.delete(key);
 const report=['🧠 تقرير فحص واستخراج الأوامر بالذكاء الاصطناعي','المجموعة: '+s.group,'البوت المستهدف: '+s.target,'النتيجة: '+reason,'',
 'الأوامر التي ظهرت في القائمة:',...(s.discovered.length?s.discovered.map(x=>'• '+x):['لم يتم العثور على أوامر نصية.']),'',
 'الاختيارات العامة التي ظهرت:',...(s.options.length?s.options.map(x=>'• '+x.label):['لم تظهر أزرار أو اختيارات قابلة للفحص.']),'',
 'نتائج اختبار الأوامر والاختيارات الآمنة:',...(s.results.length?s.results.map((x,i)=>(i+1)+'. '+x.action+'\n'+(x.response||'لم يصل رد خلال المهلة.')):['لم تُختبر إجراءات؛ تحقق من ضبط GEMINI_API_KEY أو ظهور قائمة الأوامر.']),'',
 'ملاحظات الأمان: استُبعدت الأوامر التي قد تغيّر البيانات أو الصلاحيات أو تؤثر على الأعضاء. لم يتم فحص المحادثات الخاصة أو الأسرار.'].join('\n').slice(0,22000);
 const dev=developerJid();if(dev){try{await sock.sendMessage(dev,{text:report});}catch(e){console.warn('Extraction report send failed:',e?.message||e);}}
 else console.warn('Extraction report destination is not configured.');
 try{await sock.sendMessage(s.groupJid,{text:'🧪 انتهى فحص الأوامر العامة. أُرسل التقرير والنتائج للمطور.'});}catch{}
}
async function runNextAction(sock,key){
 const s=activeScans.get(key);if(!s||s.finished)return;clearTimeout(s.actionTimer);
 if(s.currentAction){
  s.results.push({action:labelOf(s.currentAction),response:s.currentResponse||'لم يصل رد خلال المهلة.'});
  s.currentAction=null;s.currentResponse='';
 }
 // Classify and queue safe buttons revealed by a previous selection.
 if(s.pendingOptions?.length){
  const pending=s.pendingOptions.splice(0,MAX_TESTS);
  let approved=[];try{approved=await classifyPublicExtractionActions(pending.map(a=>({type:a.type,label:labelOf(a)})));}catch(e){console.warn('AI extraction follow-up classification failed:',e?.message||e);}
  const indices=new Set(Array.isArray(approved)?approved:[]);
  for(let i=0;i<pending.length;i++){
   const option=pending[i],optionKey=option.type+':'+option.id;
   if(indices.has(i)&&!DENIED_ACTION.test(labelOf(option))&&!s.testedOptionIds.has(optionKey)){
    s.testedOptionIds.add(optionKey);s.actions.push(option);
   }
  }
 }
 const a=s.actions.shift();if(!a){await finishScan(sock,key,'اكتمل اختبار كل الإجراءات العامة الآمنة التي وافق عليها الذكاء الاصطناعي');return;}
 s.currentAction=a;s.currentResponse='';
 if(a.type==='button'||a.type==='list'||a.type==='nativeFlow')s.testedOptionIds.add(a.type+':'+(a.id||a.paramsJson||''));
 try{await sock.sendMessage(s.groupJid,actionPayload(a,s));}catch(e){s.currentResponse='تعذر إرسال الاختيار: '+String(e?.message||e).slice(0,180);}
 s.actionTimer=setTimeout(()=>runNextAction(sock,key).catch(e=>console.warn('Extraction action loop failed:',e?.message||e)),ACTION_TIMEOUT_MS);s.actionTimer.unref?.();
}
async function planTests(sock,key){
 const s=activeScans.get(key);if(!s||s.finished||s.planning||s.actions.length)return;s.planning=true;
 const candidates=[...s.discovered.map(command=>({type:'command',command,label:command})),...s.options].slice(0,MAX_TESTS);
 if(!candidates.length){s.planning=false;return;}
 let approved=[];try{approved=await classifyPublicExtractionActions(candidates.map(a=>({type:a.type,label:labelOf(a)})));}catch(e){console.warn('AI extraction classification failed:',e?.message||e);}
 const indices=new Set(Array.isArray(approved)?approved:[]);
 s.actions=candidates.filter((a,i)=>indices.has(i)&&!DENIED_ACTION.test(labelOf(a)));s.planning=false;
 if(!s.actions.length){s.results.push({action:'تصنيف الذكاء الاصطناعي',response:'لم يُعتمد أي أمر أو اختيار للاختبار الآلي الآمن.'});return;}
 await runNextAction(sock,key);
}
export async function startPublicBotExtraction(sock,message,targetJid,quotedMenuMessage=null){
 const groupJid=message?.key?.remoteJid;if(!groupJid?.endsWith('@g.us'))return{ok:false,error:'يجب تشغيل الأمر داخل مجموعة.'};
 const n=digits(targetJid);if(!n&&!String(targetJid).endsWith('@lid'))return{ok:false,error:'تعذر تحديد هوية البوت من المنشن.'};
 if(isPublicBotExtractionActive(groupJid))return{ok:false,error:'يوجد فحص آخر جارٍ في هذه المجموعة بالفعل.'};
 const key=groupJid+':'+(n||targetJid);const s={id:randomUUID(),groupJid,group:groupJid,target:targetJid,targetNumber:n,receivedTargetMessage:false,messages:[],problems:[],options:[],pendingOptions:[],testedOptionIds:new Set(),discovered:[],results:[],actions:[],chars:0,finished:false,planning:false,currentAction:null,currentResponse:''};
 s.timer=setTimeout(()=>finishScan(sock,key,'انتهت مهلة الفحص').catch(e=>console.warn('Extraction finish failed:',e?.message||e)),SCAN_WINDOW_MS);s.timer.unref?.();activeScans.set(key,s);
 await sock.sendMessage(groupJid,{text:quotedMenuMessage
  ? '🧠 تم استلام رسالة القائمة التي رددت عليها. سأفحص محتواها وأختبر الأوامر والاختيارات الظاهرة فيها واحدًا واحدًا بعد تصنيفها. لن أرسل .اوامر أو .الاوامر.'
  : '🧠 بدأ الفحص الذكي. سأطلب قائمة الأوامر، ثم أختبر الأوامر والاختيارات العامة الآمنة واحدًا واحدًا. لن أنفذ أوامر الحذف أو الإدارة أو تغيير البيانات.'},{quoted:message});
 if(quotedMenuMessage){
  // Treat the replied-to message as the target bot's menu response.
  // Feed it into the same capture pipeline used for live target messages.
  const quotedKey=message?.message?.extendedTextMessage?.contextInfo?.stanzaId||'quoted-menu';
  const pseudoMessage={
   key:{remoteJid:groupJid,id:quotedKey,participant:targetJid},
   message:quotedMenuMessage
  };
  const quotedText=quotedMenuMessage?.conversation||
   quotedMenuMessage?.extendedTextMessage?.text||
   quotedMenuMessage?.buttonsMessage?.contentText||
   quotedMenuMessage?.templateMessage?.hydratedTemplate?.hydratedContentText||
   '';
  await capturePublicBotExtractionMessage(sock,pseudoMessage,quotedText,targetJid);
  if(!s.planning&&!s.actions.length){
   clearTimeout(s.planTimer);
   s.planTimer=setTimeout(()=>planTests(sock,key).catch(e=>console.warn('Extraction planning failed:',e?.message||e)),ACTION_GAP_MS);
   s.planTimer.unref?.();
  }
 }else{
  await sock.sendMessage(groupJid,{text:'.اوامر'});
  s.fallbackTimer=setTimeout(async()=>{if(!s.finished&&!s.receivedTargetMessage){try{await sock.sendMessage(groupJid,{text:'.الاوامر'});}catch{}}},6500);
  s.fallbackTimer.unref?.();
 }
 return{ok:true};
}
export async function capturePublicBotExtractionMessage(sock,message,text,sender){
 const groupJid=message?.key?.remoteJid;if(!groupJid?.endsWith('@g.us'))return false;const senderNumber=digits(sender);
 for(const [key,s] of activeScans){if(s.groupJid!==groupJid||s.finished)continue;
 const matches=s.targetNumber?senderNumber===s.targetNumber:String(sender)===String(s.target);if(!matches)continue;
 clearTimeout(s.fallbackTimer);s.receivedTargetMessage=true;const safeText=safePublicText(text);const raw=message?.message||{};const menu=visibleMenuParts(raw);
 for(const o of visibleOptions(raw)){
  o.context={stanzaId:message?.key?.id};
  const optionKey=o.type+':'+(o.id||o.paramsJson||'');
  if(!s.options.some(x=>x.type===o.type&&x.id===o.id))s.options.push(o);
  if(s.currentAction&&!s.testedOptionIds.has(optionKey)&&!s.pendingOptions.some(x=>x.type===o.type&&x.id===o.id))s.pendingOptions.push(o);
 }
 const entry=[safeText,...menu].filter(Boolean).join('\n').slice(0,3000);
 if(entry&&s.messages.length<MAX_MESSAGES&&s.chars<MAX_CHARS){const part=entry.slice(0,Math.min(3000,MAX_CHARS-s.chars));s.messages.push(part);s.chars+=part.length;}
 if(s.currentAction){const response=[safeText,...menu].filter(Boolean).join('\n').slice(0,1800);if(response)s.currentResponse=(s.currentResponse+'\n'+response).slice(0,2500);}
 else{s.discovered=[...new Set([...s.discovered,...commandLines(safeText)])].slice(0,100);
  if((s.messages.length||s.options.length||s.pendingOptions.length)&&!s.planning&&!s.actions.length){clearTimeout(s.planTimer);s.planTimer=setTimeout(()=>planTests(sock,key).catch(e=>console.warn('Extraction planning failed:',e?.message||e)),ACTION_GAP_MS);s.planTimer.unref?.();}}
 if(safeText&&isProblem(safeText)){const problem='⚠️ مشكلة ظهرت في رد البوت المذكور: '+safeText.slice(0,400);if(s.problems.length<5)s.problems.push(problem);try{await sock.sendMessage(groupJid,{text:problem});}catch{}}
 return true;
 }return false;
}
