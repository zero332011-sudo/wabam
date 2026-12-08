import { getTargetJid } from '../utils/helpers.js';
import { getDB, getUser, saveDB } from '../database/db.js';
import { sendGameCard } from './controls.js';

const games = new Map();
const wins = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const WIN_REWARD = 20;
const whoOf = m => m.key.participant || m.key.remoteJid;
const mention = jid => '@' + String(jid).split('@')[0].split(':')[0];
const gameMentions = game => [game.owner, game.invited].filter(Boolean);
async function render(sock,jid,game,status=''){
 const options=game.players.size<2?[]:game.board.map((cell,i)=>cell.match(/^[1-9]$/)?({title:'الخانة '+(i+1),description:'اختيار مكان اللعب',id:String(i+1)}):null).filter(Boolean);
 await sendGameCard(sock,jid,{
  title:'❎ حلبة XO — WABAM',
  subtitle:'لوحة 3×3 تفاعلية',
  grid:[game.board.slice(0,3),game.board.slice(3,6),game.board.slice(6,9)],
  lines:['❌ '+mention(game.owner),'⭕ '+mention(game.invited||'بانتظار الخصم'),status].filter(Boolean),
  buttons:game.players.size===2?[{label:'انسحاب',id:'.انسحب'},{label:'إنهاء اللعبة',id:'.انهاء'}]:[{label:'قبول التحدي',id:'تم'},{label:'إلغاء',id:'.انهاء'}],
  options,
  mentions:gameMentions(game)
 });
}
export async function startXO(sock,m,opponent){
 const jid=m.key.remoteJid,owner=whoOf(m);
 if(!jid.endsWith('@g.us')){await sock.sendMessage(jid,{text:'❎ اللعبة متاحة في المجموعات فقط.'});return true;}
 if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ هناك لعبة جارية بالفعل.'});return true;}
 if(opponent===owner){await sock.sendMessage(jid,{text:'❎ لا يمكنك تحدي نفسك.'});return true;}
 const game={owner,players:new Set([owner]),invited:opponent||null,turn:null,board:['1','2','3','4','5','6','7','8','9']};
 games.set(jid,game);
 await render(sock,jid,game,opponent?'بانتظار قبول الخصم':'أول لاعب يضغط قبول التحدي ينضم.');
 return true;
}
export async function addXOInvite(sock,m,target){
 const jid=m.key.remoteJid,game=games.get(jid),sender=whoOf(m);
 if(!game)return false;
 if(sender!==game.owner){await sock.sendMessage(jid,{text:'⛔ صاحب لعبة XO فقط يستطيع دعوة الخصم.'});return true;}
 if(!target||target===game.owner){await sock.sendMessage(jid,{text:'👤 اعمل منشن للخصم أو رد على رسالته بالأمر .مشارك.'});return true;}
 if(game.players.size>=2){await sock.sendMessage(jid,{text:'⚠️ اللعبة بدأت بالفعل.'});return true;}
 game.invited=target;
 await render(sock,jid,game,'تمت دعوة '+mention(target)+' — ينتظر قبول التحدي.');
 return true;
}
export async function xoMessage(sock,m,text){
 const jid=m.key.remoteJid,game=games.get(jid),who=whoOf(m);
 if(!game||!text||text.startsWith('.'))return false;
 if(text.trim()==='تم'&&who!==game.owner&&game.players.size<2&&(!game.invited||who===game.invited)){
  game.invited=who;game.players.add(who);game.turn=game.owner;
  await render(sock,jid,game,'🎯 الدور على ❌ '+mention(game.turn));
  return true;
 }
 const raw=text.trim().replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[️⃣︎]/g,'');
 const move=raw;
 if(/^[1-9]$/.test(move)){await playXO(sock,m,move);return true;}
 return false;
}
export async function playXO(sock,m,n){
 const jid=m.key.remoteJid,game=games.get(jid),who=whoOf(m);
 if(!game)return false;
 if(n==='انهاء'){
  if(who!==game.owner){await sock.sendMessage(jid,{text:'⛔ صاحب اللعبة فقط يستطيع إنهاءها.'});return true;}
  games.delete(jid);await sock.sendMessage(jid,{text:'🛑 انتهت لعبة XO.'});return true;
 }
 if(n==='انسحب'){
  if(!game.players.has(who)){await sock.sendMessage(jid,{text:'⛔ أنت لست مشاركًا.'});return true;}
  games.delete(jid);await sock.sendMessage(jid,{text:'🚪 '+mention(who)+' انسحب، وانتهت اللعبة.',mentions:[who]});return true;
 }
 if(game.players.size<2||!game.turn||!game.players.has(who)){
  if(who===game.owner||who===game.invited)await sock.sendMessage(jid,{text:'✋ اللعبة لم تبدأ بعد. اقبل التحدي أولًا.'});
  return true;
 }
 if(who!==game.turn)return true;
 const i=Number(n)-1;
 if(!Number.isInteger(i)||i<0||i>8||!/^([1-9])$/.test(String(game.board[i]))){await sock.sendMessage(jid,{text:'❌ اختر خانة فارغة من اللوحة.'});return true;}
 game.board[i]=who===game.owner?'❌':'⭕';
 const won=wins.some(line=>line.every(x=>game.board[x]===game.board[line[0]]));
 const draw=!won&&game.board.every(x=>x==='❌'||x==='⭕');
 if(won||draw){
  games.delete(jid);
  if(won){const db=getDB(),user=getUser(who);user.wallet=(Number(user.wallet)||0)+WIN_REWARD;db.users[who]=user;saveDB(db);}
  await render(sock,jid,game,won?'🏆 الفائز: '+mention(who)+' — الجائزة '+WIN_REWARD+' ج':'🤝 تعادل — لا توجد جائزة.');
 }else{
  game.turn=[...game.players].find(player=>player!==who);
  await render(sock,jid,game,'🎯 الدور الآن: '+(game.turn===game.owner?'❌ ':'⭕ ')+mention(game.turn));
 }
 return true;
}
export function endXO(jid,requester){const game=games.get(jid);if(!game)return'not-found';if(requester&&requester!==game.owner)return'denied';games.delete(jid);return'ended';}
