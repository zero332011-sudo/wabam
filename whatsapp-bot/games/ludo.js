import { sendGameCard } from './controls.js';
const games=new Map();
const colors=['🔴','🔵','🟢','🟡'];
const starts=[0,13,26,39],safe=new Set([0,8,13,21,26,34,39,47]);
const mention=id=>'@'+String(id).split('@')[0].split(':')[0];
const trackPos=(player,step)=>((starts[player]+step)%52);
function board(g){
 return g.players.map((id,i)=>[colors[i]+' '+mention(id),...g.tokens[id].map((n,k)=>'قطعة '+(k+1)+': '+(n<0?'🏠':n>=57?'🏁':String(trackPos(i,n)+1)))]);
}
function movable(g,who){
 return g.tokens[who].map((v,i)=>({v,i})).filter(x=>x.v<57&&(x.v>=0||g.dice===6));
}
function miniBoard(g){
 const home=(playerIndex)=>{
  const id=g.players[playerIndex];
  if(!id)return '—';
  const pieces=g.tokens[id].map((step,index)=>step<0?'🏠'+(index+1):step>=57?'🏁'+(index+1):colors[playerIndex]+(index+1)+'@'+(trackPos(playerIndex,step)+1));
  return colors[playerIndex]+' '+pieces.join(' ');
 };
 return [[home(0),home(1)],[home(3),home(2)]];
}
async function state(sock,jid,g,extra=''){
 const who=g.players[g.turn], pieces=g.started&&g.dice?movable(g,who):[];
 const rows=pieces.map(x=>({title:'تحريك القطعة '+(x.i+1),description:'استخدم نتيجة النرد '+g.dice,id:'.حرك '+(x.i+1)}));
 await sendGameCard(sock,jid,{
  title:'🎲 لودو WABAM',
  subtitle:g.started?'لوحة اللعب — دورك':'تجهيز اللاعبين',
  lines:[...board(g).map(row=>row.join('  ')),'الدور: '+mention(who)+(g.dice?' — نتيجة النرد '+g.dice:' — اضغط رمي النرد'),extra].filter(Boolean),
  grid:miniBoard(g),
  buttons:g.started?[{label:'🎲 رمي النرد',id:'.نرد'},{label:'انسحاب',id:'.انسحب'}]:[{label:'بدء اللعبة',id:'.ابدأ لودو'},{label:'إلغاء',id:'.انهاء'}],
  options:rows,
  mentions:g.players
 });
}
export async function startLudo(sock,m,targets){
 const jid=m.key.remoteJid,owner=m.key.participant||jid;
 if(!jid.endsWith('@g.us')){await sock.sendMessage(jid,{text:'🎲 لودو متاحة داخل المجموعات فقط.'});return true;}
 if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد لعبة لودو جارية.'});return true;}
 const invited=[...new Set((targets||[]).filter(x=>x&&x!==owner))].slice(0,3);
 if(!invited.length){await sock.sendMessage(jid,{text:'🎲 اكتب .لودو مع منشن لاعب أو أكثر (حتى 3 لاعبين).'});return true;}
 const g={owner,players:[owner],invited,turn:0,tokens:{[owner]:[-1,-1,-1,-1]},dice:null,started:false};
 games.set(jid,g);
 await sendGameCard(sock,jid,{title:'🎲 تحدي لودو',subtitle:'بانتظار انضمام اللاعبين',lines:['المنظم: '+mention(owner),...invited.map((id,i)=>colors[i+1]+' '+mention(id)),'اضغط قبول الانضمام أو اكتب «تم».'],buttons:[{label:'قبول الانضمام',id:'تم'},{label:'بدء عند اكتمال اللاعبين',id:'.ابدأ لودو'}],mentions:[owner,...invited]});
 return true;
}
export async function ludoMessage(sock,m,text){
 const jid=m.key.remoteJid,g=games.get(jid),who=m.key.participant||jid;
 if(!g||!text)return false;
 const value=text.trim();
 if(value==='تم'&&!g.started&&g.invited.includes(who)&&!g.players.includes(who)){
  if(g.players.length>=4)return true;
  g.players.push(who);g.tokens[who]=[-1,-1,-1,-1];
  await state(sock,jid,g,'✅ انضم '+mention(who)+' للعبة.');
  return true;
 }
 if(value==='.ابدأ لودو'&&who===g.owner&&!g.started){
  if(g.players.length<2){await sock.sendMessage(jid,{text:'⚠️ تحتاج إلى لاعب آخر على الأقل.'});return true;}
  g.started=true;await state(sock,jid,g);return true;
 }
 if(!g.started)return false;
 if(value==='.انسحب'&&g.players.includes(who)){games.delete(jid);await sock.sendMessage(jid,{text:'🚪 '+mention(who)+' انسحب من لعبة لودو، وانتهت الجولة.',mentions:[who]});return true;}
 if(!g.players.includes(who))return false;
 if(who!==g.players[g.turn]){if(value==='.نرد'||value.startsWith('.حرك'))await sock.sendMessage(jid,{text:'⏳ انتظر دورك.'});return true;}
 if(value==='.نرد'){
  if(g.dice){await sock.sendMessage(jid,{text:'🎲 لديك رمية بالفعل. اختر القطعة من قائمة التحكم.'});return true;}
  g.dice=1+Math.floor(Math.random()*6);
  const available=movable(g,who);
  if(!available.length){g.dice=null;g.turn=(g.turn+1)%g.players.length;await state(sock,jid,g,'لم تسمح الرمية بتحريك قطعة.');return true;}
  await state(sock,jid,g,'🎲 النتيجة: '+g.dice+' — اختر القطعة من القائمة.');
  return true;
 }
 const match=value.match(/^\.حرك\s+([1-4])$/);
 if(match){
  if(!g.dice){await sock.sendMessage(jid,{text:'🎲 ارمِ النرد أولًا.'});return true;}
  const index=Number(match[1])-1,old=g.tokens[who][index],die=g.dice;
  if(old>=57||(old<0&&die!==6)){await sock.sendMessage(jid,{text:'❌ لا يمكن تحريك هذه القطعة بهذه الرمية.'});return true;}
  const next=old<0?0:old+die;
  if(next>57){await sock.sendMessage(jid,{text:'❌ تحتاج إلى رقم مناسب للوصول إلى النهاية.'});return true;}
  g.tokens[who][index]=next;
  if(next<57){
   const global=trackPos(g.players.indexOf(who),next);
   if(!safe.has(global))for(const other of g.players){if(other!==who)g.tokens[other]=g.tokens[other].map(v=>v>=0&&v<52&&trackPos(g.players.indexOf(other),v)===global?-1:v);}
  }
  g.dice=null;
  if(g.tokens[who].every(v=>v===57)){games.delete(jid);await sock.sendMessage(jid,{text:'🏆 فاز '+mention(who)+' في لودو!',mentions:[who]});return true;}
  if(die!==6)g.turn=(g.turn+1)%g.players.length;
  await state(sock,jid,g);
  return true;
 }
 return false;
}
export function endLudo(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';games.delete(jid);return'ended';}
