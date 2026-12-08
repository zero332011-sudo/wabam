import { getMentioned } from '../utils/helpers.js';
const games=new Map();
const colors=['🔴','🔵','🟢','🟡'];
const starts=[0,13,26,39], safe=new Set([0,8,13,21,26,34,39,47]);
const mention=id=>'@'+String(id).split('@')[0].split(':')[0];
const trackPos=(player,step)=>((starts[player]+step)%52);
function board(g){
 return g.players.map((id,i)=>colors[i]+' '+mention(id)+'\n'+g.tokens[id].map((n,k)=>'  '+(k+1)+': '+(n<0?'🏠':n>=57?'🏁':String(trackPos(i,n+1)+1))).join('  ')).join('\n\n');
}
function current(g){return g.players[g.turn];}
function state(g){return ['🎲 لودو WABAM','━━━━━━━━━━━━━━━━━━',board(g),'━━━━━━━━━━━━━━━━━━','الدور: '+mention(current(g))+(g.dice?' — النرد '+g.dice:' — ارمِ النرد بـ .نرد')].join('\n');}
export async function startLudo(sock,m,targets){
 const jid=m.key.remoteJid,owner=m.key.participant||jid;
 if(!jid.endsWith('@g.us')){await sock.sendMessage(jid,{text:'🎲 لودو متاحة داخل المجموعات فقط.'});return true;}
 if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد لعبة لودو جارية.'});return true;}
 const invited=[...new Set((targets||[]).filter(x=>x&&x!==owner))].slice(0,3);
 if(!invited.length){await sock.sendMessage(jid,{text:'🎲 اكتب .لودو مع منشن لاعب أو أكثر (حتى 3 لاعبين).'});return true;}
 const g={owner,players:[owner],invited,turn:0,tokens:{[owner]:[-1,-1,-1,-1]},dice:null,waiting:false};
 games.set(jid,g);
 await sock.sendMessage(jid,{text:'🎲 بدأ تسجيل لاعبي لودو!\n'+invited.map((id,i)=>colors[i+1]+' '+mention(id)).join('\n')+'\nكل لاعب مدعو يكتب «تم» للانضمام. عند اكتمال اللاعبين اكتبوا .ابدأ لودو.',mentions:[owner,...invited]});
 return true;
}
export async function ludoMessage(sock,m,text){
 const jid=m.key.remoteJid, g=games.get(jid),who=m.key.participant||jid;
 if(!g||!text)return false;
 if(text.trim()==='تم'&&!g.started&&g.invited.includes(who)&&!g.players.includes(who)){
  if(g.players.length>=4)return true;
  g.players.push(who);g.tokens[who]=[-1,-1,-1,-1];
  await sock.sendMessage(jid,{text:'✅ انضم '+mention(who)+' للودو. عدد اللاعبين: '+g.players.length,mentions:[who]});return true;
 }
 if(text.trim()==='.ابدأ لودو'&&who===g.owner&&!g.started){
  if(g.players.length<2){await sock.sendMessage(jid,{text:'⚠️ تحتاج إلى لاعب آخر على الأقل.'});return true;}
  g.started=true;await sock.sendMessage(jid,{text:state(g),mentions:g.players});return true;
 }
 if(!g.started)return false;
 if(!g.players.includes(who))return false;
 if(who!==current(g)){if(text.trim()==='.نرد'||text.trim().startsWith('.حرك'))await sock.sendMessage(jid,{text:'⏳ انتظر دورك.'});return true;}
 if(text.trim()==='.نرد'){
  if(g.dice){await sock.sendMessage(jid,{text:'🎲 لديك رمية بالفعل. اختر قطعة بـ .حرك 1'});return true;}
  g.dice=1+Math.floor(Math.random()*6);
  const pieces=g.tokens[who];
  const movable=pieces.map((v,i)=>({v,i})).filter(x=>x.v<57&&(x.v>=0||g.dice===6));
  if(!movable.length){g.dice=null;g.turn=(g.turn+1)%g.players.length;await sock.sendMessage(jid,{text:'🎲 النتيجة لا تسمح بتحريك أي قطعة. الدور التالي.\n'+state(g),mentions:g.players});return true;}
  await sock.sendMessage(jid,{text:state(g)+'\nاختر رقم القطعة: .حرك 1',mentions:g.players});return true;
 }
 const match=text.trim().match(/^\.حرك\s+([1-4])$/);
 if(match){
  if(!g.dice){await sock.sendMessage(jid,{text:'🎲 ارمِ النرد أولًا بكتابة .نرد'});return true;}
  const index=Number(match[1])-1,old=g.tokens[who][index],die=g.dice;
  if(old>=57||(old<0&&die!==6)){await sock.sendMessage(jid,{text:'❌ لا يمكن تحريك هذه القطعة بهذه الرمية.'});return true;}
  const next=old<0?0:old+die;
  if(next>57){await sock.sendMessage(jid,{text:'❌ تحتاج إلى رقم مناسب للوصول إلى النهاية بالضبط.'});return true;}
  g.tokens[who][index]=next;
  if(next<57){
   const global=trackPos(g.players.indexOf(who),next);
   if(!safe.has(global)){
    for(const other of g.players){if(other===who)continue;g.tokens[other]=g.tokens[other].map(v=>{if(v>=0&&v<52&&trackPos(g.players.indexOf(other),v)===global)return -1;return v;});}
   }
  }
  g.dice=null;
  if(g.tokens[who].every(v=>v===57)){games.delete(jid);await sock.sendMessage(jid,{text:'🏆 فاز '+mention(who)+' في لودو!',mentions:[who]});return true;}
  if(die!==6)g.turn=(g.turn+1)%g.players.length;
  await sock.sendMessage(jid,{text:state(g),mentions:g.players});return true;
 }
 return false;
}
export function endLudo(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';games.delete(jid);return'ended';}
