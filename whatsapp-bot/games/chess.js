import { Chess } from 'chess.js';
import { getTargetJid } from '../utils/helpers.js';

const games = new Map();
const glyph = { wk:'♔',wq:'♕',wr:'♖',wb:'♗',wn:'♘',wp:'♙',bk:'♚',bq:'♛',br:'♜',bb:'♝',bn:'♞',bp:'♟︎' };
const mention = id => '@' + String(id).split('@')[0].split(':')[0];
const playersOf = g => [g.white,g.black].filter(Boolean);
function boardText(game) {
  const board = game.chess.board();
  const rows = ['♜ ♞ ♝ ♛ ♚ ♝ ♞ ♜','♟︎ ♟︎ ♟︎ ♟︎ ♟︎ ♟︎ ♟︎ ♟︎'];
  const lines = [];
  for (let r=0;r<8;r++) {
    const cells = board[r].map(p => p ? glyph[(p.color==='w'?'w':'b')+p.type] : '·');
    lines.push((8-r)+'  '+cells.join(' '));
  }
  lines.push('   a b c d e f g h');
  return lines.join('\n');
}
function status(game) {
  const c=game.chess;
  if(c.isCheckmate()) return '♚ كش مات! الفائز: '+mention(c.turn()==='w'?game.black:game.white);
  if(c.isStalemate()) return '🤝 تعادل بسبب الجمود.';
  if(c.isDraw()) return '🤝 انتهت المباراة بالتعادل.';
  return (c.turn()==='w'?'⚪ الأبيض':'⚫ الأسود')+' عليه الدور'+(c.isCheck()?' — كش!':'');
}
function render(game) {
  return ['♟️ تحدي الشطرنج — WABAM','━━━━━━━━━━━━━━━━━━',boardText(game),'━━━━━━━━━━━━━━━━━━',
    '⚪ الأبيض: '+mention(game.white),'⚫ الأسود: '+(game.black?mention(game.black):'بانتظار الخصم'),
    status(game),'✍️ النقلة: .نقلة e2e4','📜 مثال: .نقلة g1f3'].join('\n');
}
export async function startChess(sock,m,opponent) {
  const jid=m.key.remoteJid, owner=m.key.participant||jid;
  if(!jid.endsWith('@g.us')) {await sock.sendMessage(jid,{text:'♟️ الشطرنج متاح داخل المجموعات فقط.'});return true;}
  if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد مباراة شطرنج جارية بالفعل.'});return true;}
  if(!opponent||opponent===owner){await sock.sendMessage(jid,{text:'♟️ ابدأ بتحدي لاعب: .شطرنج @الخصم'});return true;}
  const game={owner,white:owner,black:opponent,chess:new Chess(),started:false};
  games.set(jid,game);
  await sock.sendMessage(jid,{text:'♟️ تحدي شطرنج!\n⚪ الأبيض: '+mention(owner)+'\n⚫ الأسود: '+mention(opponent)+'\nعلى الخصم كتابة «تم» لقبول المباراة.',mentions:[owner,opponent]});
  return true;
}
export async function chessMessage(sock,m,text) {
  const jid=m.key.remoteJid, g=games.get(jid), who=m.key.participant||jid;
  if(!g||!text)return false;
  if(text.trim()==='تم'&&!g.started&&who===g.black){g.started=true;await sock.sendMessage(jid,{text:render(g),mentions:playersOf(g)});return true;}
  if(!g.started)return false;
  if(text.trim()==='.شطرنج'){await sock.sendMessage(jid,{text:render(g),mentions:playersOf(g)});return true;}
  if(!text.trim().startsWith('.نقلة'))return false;
  if(who!==g.white&&who!==g.black){await sock.sendMessage(jid,{text:'⛔ أنت لست أحد لاعبي المباراة.'});return true;}
  const expected=g.chess.turn()==='w'?g.white:g.black;
  if(who!==expected){await sock.sendMessage(jid,{text:'⏳ انتظر دورك.'});return true;}
  const move=text.trim().slice('.نقلة'.length).trim().toLowerCase();
  let result=null;
  try {
    if(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) result=g.chess.move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]||'q'});
    else result=g.chess.move(move);
  } catch {}
  if(!result){await sock.sendMessage(jid,{text:'❌ نقلة غير قانونية. استخدم مثلًا: .نقلة e2e4'});return true;}
  const ended=g.chess.isGameOver();
  await sock.sendMessage(jid,{text:render(g)+'\n\nآخر نقلة: '+result.san,mentions:playersOf(g)});
  if(ended)games.delete(jid);
  return true;
}
export function endChess(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';games.delete(jid);return'ended';}
