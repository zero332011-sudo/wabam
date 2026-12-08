import { sendGameCard } from './controls.js';
const games=new Map();
const mention=id=>'@'+String(id).split('@')[0].split(':')[0];
const pool=[
 ['تنين العاصفة',1800,1200],['فارس اللهب',1600,1000],['حارسة القمر',1400,1800],['عملاق الصخر',2000,2000],
 ['ذئب الظلال',1700,900],['ساحر المرايا',1500,1500],['طائر البرق',1900,1100],['حارس البوابة',1200,2100],
 ['تنين الفجر',2200,1600],['محارب الرمال',1300,1300],['ملكة الجليد',1600,1700],['وحش الأعماق',2100,1400],
 ['سيف النور',1750,1250],['حارس الغابة',1450,1900],['فارس الكسوف',2050,1000],['روح البركان',1850,1500]
];
function deck(){return [...pool,...pool].sort(()=>Math.random()-.5);}
function view(g){
 const p=g.players[g.turn],other=g.players[1-g.turn];
 return [
  '⚔️ '+mention(g.players[0])+' — '+g.lp[g.players[0]]+' LP',
  '⚔️ '+mention(g.players[1])+' — '+g.lp[g.players[1]]+' LP',
  'الدور: '+mention(p),
  'يدك: '+g.hand[p].length+' ورقة',
  'وحشك: '+(g.field[p]?g.field[p].name+' (⚔️'+g.field[p].atk+' / 🛡️'+g.field[p].def+')':'لا يوجد'),
  'وحش الخصم: '+(g.field[other]?g.field[other].name+' (⚔️'+g.field[other].atk+' / 🛡️'+g.field[other].def+')':'لا يوجد')
 ];
}
async function render(sock,jid,g,extra=''){
 const p=g.players[g.turn];
 const rows=g.hand[p].map((c,i)=>({title:c[0],description:'⚔️ '+c[1]+' / 🛡️ '+c[2],id:'.استدعاء '+(i+1)}));
 await sendGameCard(sock,jid,{
  title:'🃏 مبارزة WABAM',
  subtitle:'لوحة أوراق وتحكم تفاعلية',
  lines:[...view(g),extra].filter(Boolean),
  grid:[[g.field[g.players[0]]?'🃏':'＋','⚔️',g.field[g.players[1]]?'🃏':'＋']],
  buttons:[{label:'⚔️ هجوم',id:'.هجوم'},{label:'إنهاء الدور',id:'.انهاء الدور'}],
  options:rows,
  mentions:g.players
 });
}
export async function startDuel(sock,m,target){
 const jid=m.key.remoteJid,owner=m.key.participant||jid;
 if(!jid.endsWith('@g.us')){await sock.sendMessage(jid,{text:'🃏 المبارزة متاحة داخل المجموعات فقط.'});return true;}
 if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد مبارزة جارية.'});return true;}
 if(!target||target===owner){await sock.sendMessage(jid,{text:'🃏 تحدَّ لاعبًا: .يوغي @الخصم'});return true;}
 const g={owner,players:[owner,target],turn:0,lp:{[owner]:4000,[target]:4000},deck:{[owner]:deck(),[target]:deck()},hand:{[owner]:[],[target]:[]},field:{[owner]:null,[target]:null},summoned:false,attacked:false,firstTurn:true,started:false};
 for(const p of g.players)for(let i=0;i<5;i++)g.hand[p].push(g.deck[p].pop());
 games.set(jid,g);
 await sendGameCard(sock,jid,{title:'🃏 تحدي المبارزة',subtitle:'نظام أوراق أصلي مبسط من WABAM',lines:[mention(owner)+' ضد '+mention(target),'4000 نقطة حياة لكل لاعب.','الخصم يضغط قبول المبارزة للبدء.'],buttons:[{label:'قبول المبارزة',id:'تم'},{label:'رفض',id:'.رفض يوغي'}],mentions:g.players});
 return true;
}
export async function duelMessage(sock,m,text){
 const jid=m.key.remoteJid,g=games.get(jid),who=m.key.participant||jid;
 if(!g||!text)return false;
 const cmd=text.trim();
 if(cmd==='.رفض يوغي'&&!g.started&&who===g.players[1]){games.delete(jid);await sock.sendMessage(jid,{text:'تم رفض المبارزة.'});return true;}
 if(cmd==='تم'&&!g.started&&who===g.players[1]){g.started=true;await render(sock,jid,g,'ابدأ يا '+mention(g.players[0]));return true;}
 if(!g.started||!g.players.includes(who))return false;
 if(cmd==='.يدي'){await sendGameCard(sock,jid,{title:'🃏 أوراقك',subtitle:'اختار ورقة من القائمة',lines:g.hand[who].map((c,i)=>(i+1)+'. '+c[0]+' — ⚔️'+c[1]+' / 🛡️'+c[2]),options:g.hand[who].map((c,i)=>({title:c[0],description:'⚔️ '+c[1]+' / 🛡️ '+c[2],id:'.استدعاء '+(i+1)}))});return true;}
 if(who!==g.players[g.turn])return true;
 const other=g.players[1-g.turn];
 if(cmd.startsWith('.استدعاء ')){
  if(g.summoned||g.field[who]){await sock.sendMessage(jid,{text:'⚠️ لا يمكنك استدعاء ورقة أخرى في هذا الدور.'});return true;}
  const i=Number(cmd.split(/\s+/)[1])-1;
  if(!Number.isInteger(i)||!g.hand[who][i]){await sock.sendMessage(jid,{text:'❌ الورقة غير موجودة.'});return true;}
  const c=g.hand[who].splice(i,1)[0];g.field[who]={name:c[0],atk:c[1],def:c[2]};g.summoned=true;
  await render(sock,jid,g,'⚔️ تم استدعاء '+c[0]);return true;
 }
 if(cmd==='.هجوم'){
  if(g.attacked){await sock.sendMessage(jid,{text:'⚠️ هاجمت بالفعل في هذا الدور.'});return true;}
  const a=g.field[who],d=g.field[other];
  if(!a){await sock.sendMessage(jid,{text:'❌ استدعِ وحشًا أولًا.'});return true;}
  if(g.turn===0&&g.firstTurn){await sock.sendMessage(jid,{text:'⏳ لا يمكن للاعب الأول الهجوم في أول دور.'});return true;}
  g.attacked=true;
  if(!d)g.lp[other]-=a.atk;
  else if(a.atk>d.atk){g.lp[other]-=a.atk-d.atk;g.field[other]=null;}
  else if(a.atk<d.atk){g.lp[who]-=d.atk-a.atk;g.field[who]=null;}
  else {g.field[who]=null;g.field[other]=null;}
  if(g.lp[who]<=0||g.lp[other]<=0){const winner=g.lp[who]>0?who:other;games.delete(jid);await sock.sendMessage(jid,{text:'🏆 انتهت المبارزة! الفائز: '+mention(winner),mentions:[winner]});return true;}
  await render(sock,jid,g,'تم تنفيذ الهجوم.');return true;
 }
 if(cmd==='.انهاء الدور'){
  g.turn=1-g.turn;g.summoned=false;g.attacked=false;if(g.turn===1)g.firstTurn=false;
  if(g.deck[g.players[g.turn]].length)g.hand[g.players[g.turn]].push(g.deck[g.players[g.turn]].pop());
  await render(sock,jid,g);return true;
 }
 return false;
}
export function endDuel(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';games.delete(jid);return'ended';}
