import { getDB, getUser, saveDB } from '../database/db.js';
import { sendGameCard } from './controls.js';

const games=new Map(),REGISTER_MS=60_000,DISCUSSION_MS=5*60_000,WORD_VOTE_MS=60_000;
const LOCATIONS=['المستشفى','المطار','المدرسة','المطعم','الملعب','محطة القطار','الفندق','الشاطئ','حديقة الحيوان','السوبر ماركت','السينما','المكتبة','مركز الشرطة','مدينة الملاهي','محطة الوقود','المتحف','الجامعة','المخبز','المسبح','محطة الأتوبيس'];
const mention=jid=>'@'+String(jid).split('@')[0].split(':')[0],shuffled=list=>[...list].sort(()=>Math.random()-.5);
function clearTimers(g){clearTimeout(g.registrationTimer);clearTimeout(g.discussionTimer);clearTimeout(g.wordTimer);}
function players(g){return [...g.players];}
async function finishWordVote(sock,jid,g){
 if(games.get(jid)!==g)return;
 const counts=new Map();for(const choice of g.wordVotes.values())counts.set(choice,(counts.get(choice)||0)+1);
 const max=Math.max(0,...counts.values()),winners=[...counts].filter(([,n])=>n===max).map(([choice])=>choice);
 const correct=winners.includes(g.secret);
 await sendGameCard(sock,jid,{title:'🔓 كشف سر الجولة',subtitle:'نتيجة تصويت الكلمات',lines:['🔐 الكلمة السرية: '+g.secret,correct?'تم اختيار الكلمة السرية!':'لم يتم اختيار الكلمة السرية.',...g.wordOptions.map((word,i)=>(i+1)+'. '+word)]});
 const db=getDB(),spyUser=getUser(g.spy);
 if(correct)spyUser.wallet=(Number(spyUser.wallet)||0)+20;
 else for(const id of g.players)if(id!==g.spy){const user=getUser(id);user.wallet=(Number(user.wallet)||0)+20;db.users[id]=user;}
 db.users[g.spy]=spyUser;saveDB(db);games.delete(jid);
}
async function revealSpy(sock,jid,g){
 if(games.get(jid)!==g||g.phase!=='discussion')return;
 g.phase='word';
 const counts=new Map();for(const vote of g.votes.values())counts.set(vote,(counts.get(vote)||0)+1);
 const max=Math.max(0,...counts.values()),leaders=[...counts].filter(([,n])=>n===max).map(([id])=>id);
 const caught=leaders.includes(g.spy);
 await sendGameCard(sock,jid,{
  title:'🕵️ نتيجة التصويت',
  subtitle:'اختروا الكلمة السرية',
  lines:['الجاسوس الحقيقي: '+mention(g.spy),caught?'🎉 تم كشف الجاسوس!':'😈 لم يتم كشف الجاسوس.','اختاروا الكلمة السرية من القائمة.'],
  options:g.wordOptions.map((word,i)=>({title:word,description:'اختيار الكلمة رقم '+(i+1),id:String(i+1)})),
  mentions:[...g.players,g.spy]
 });
 g.wordTimer=setTimeout(()=>finishWordVote(sock,jid,g).catch(error=>console.error('Spy word result:',error)),WORD_VOTE_MS);
}
async function beginDiscussion(sock,jid,g){
 if(games.get(jid)!==g||g.phase!=='registration')return;
 if(g.players.size<3){games.delete(jid);await sock.sendMessage(jid,{text:'❌ لعبة الجاسوس تحتاج 3 مشاركين على الأقل.'});return;}
 const list=players(g);g.spy=list[Math.floor(Math.random()*list.length)];g.secret=LOCATIONS[Math.floor(Math.random()*LOCATIONS.length)];
 g.wordOptions=shuffled([g.secret,...shuffled(LOCATIONS.filter(x=>x!==g.secret)).slice(0,4)]);g.phase='discussion';g.votes.clear();
 let failures=0;
 for(const player of list){try{await sock.sendMessage(player,{text:player===g.spy?'🕵️ أنت الجاسوس! لا تعرف الكلمة السرية. حاول اكتشافها دون أن يكشفوك.':'🎭 أنت لاعب عادي! الكلمة السرية هي: *'+g.secret+'*'});}catch{failures++;}}
 const voteRows=list.map((id,i)=>({title:'المشارك '+(i+1),description:mention(id),id:String(i+1)}));
 await sendGameCard(sock,jid,{
  title:'🕵️ لعبة الجاسوس',
  subtitle:'مرحلة الأسئلة والتصويت — 5 دقائق',
  lines:['🎭 تم توزيع الأدوار في الخاص.','🗣️ اسألوا بعض أسئلة عن المكان دون ذكر اسمه.','🗳️ اختروا الجاسوس من قائمة المشاركين.',failures?'تعذر إرسال الدور الخاص إلى '+failures+' لاعب.':''],
  options:voteRows,
  mentions:list
 });
 g.discussionTimer=setTimeout(()=>revealSpy(sock,jid,g).catch(error=>console.error('Spy reveal:',error)),DISCUSSION_MS);
}
export async function startSpy(sock,m){
 const jid=m.key.remoteJid;
 if(!jid?.endsWith('@g.us')){await sock.sendMessage(jid,{text:'🕵️ لعبة الجاسوس متاحة داخل المجموعات فقط.'});return true;}
 if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد جولة جاسوس جارية بالفعل.'});return true;}
 const g={owner:m.key.participant||jid,players:new Set(),votes:new Map(),wordVotes:new Map(),phase:'registration'};
 games.set(jid,g);
 await sendGameCard(sock,jid,{title:'🕵️ WABAM — لعبة الجاسوس',subtitle:'التسجيل لمدة دقيقة',lines:['اضغط زر الانضمام للمشاركة.','تحتاج اللعبة إلى 3 لاعبين على الأقل.'],buttons:[{label:'انضمام',id:'تم'},{label:'انسحاب',id:'.انسحب جاسوس'}]});
 g.registrationTimer=setTimeout(()=>beginDiscussion(sock,jid,g).catch(error=>console.error('Spy start:',error)),REGISTER_MS);
 return true;
}
export async function spyMessage(sock,m,text){
 const jid=m.key.remoteJid,g=games.get(jid);
 if(!g||!text)return false;
 const who=m.key.participant||jid,value=text.trim();
 if(g.phase==='registration'&&value==='.انسحب جاسوس'){g.players.delete(who);await sock.sendMessage(jid,{text:'تم إلغاء تسجيلك.'});return true;}
 if(g.phase==='registration'&&value==='تم'){
  if(g.players.has(who)){await sock.sendMessage(jid,{text:'✅ أنت مسجل بالفعل.'});return true;}
  g.players.add(who);await sendGameCard(sock,jid,{title:'🕵️ تسجيل الجاسوس',subtitle:'تم تسجيل لاعب جديد',lines:['المشاركون: '+g.players.size,'التسجيل مستمر حتى انتهاء الدقيقة.'],buttons:[{label:'تأكيد التسجيل',id:'تم'}],mentions:[who]});return true;
 }
 if(g.phase==='discussion'&&/^\d+$/.test(value)){
  if(!g.players.has(who)){await sock.sendMessage(jid,{text:'⛔ التصويت للمشاركين فقط.'});return true;}
  const n=Number(value);if(n<1||n>g.players.size){await sock.sendMessage(jid,{text:'اختر مشاركًا من القائمة.'});return true;}
  const target=players(g)[n-1];if(target===who){await sock.sendMessage(jid,{text:'⚠️ لا يمكنك التصويت لنفسك.'});return true;}
  g.votes.set(who,target);await sock.sendMessage(jid,{text:'🗳️ تم تسجيل تصويتك لـ '+mention(target),mentions:[target]});return true;
 }
 if(g.phase==='word'&&/^\d+$/.test(value)){
  if(!g.players.has(who)){await sock.sendMessage(jid,{text:'⛔ اختيار الكلمة للمشاركين فقط.'});return true;}
  const n=Number(value);if(n<1||n>g.wordOptions.length){await sock.sendMessage(jid,{text:'اختر كلمة من القائمة.'});return true;}
  g.wordVotes.set(who,g.wordOptions[n-1]);await sock.sendMessage(jid,{text:'🔐 تم تسجيل اختيارك للكلمة.'});return true;
 }
 return false;
}
export function endSpy(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';clearTimers(g);games.delete(jid);return'ended';}
