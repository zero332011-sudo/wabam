import { Chess } from 'chess.js';
import { sendGameCard } from './controls.js';

const games = new Map();
const glyph = { wk:'♔',wq:'♕',wr:'♖',wb:'♗',wn:'♘',wp:'♙',bk:'♚',bq:'♛',br:'♜',bb:'♝',bn:'♞',bp:'♟' };
const mention = id => '@' + String(id).split('@')[0].split(':')[0];
const playersOf = g => [g.white,g.black].filter(Boolean);

function boardGrid(game) {
  return game.chess.board().map(row => row.map(piece => piece ? glyph[(piece.color === 'w' ? 'w' : 'b') + piece.type] : ''));
}
function status(game) {
  const c = game.chess;
  if (c.isCheckmate()) return '♚ كش مات! الفائز: ' + mention(c.turn() === 'w' ? game.black : game.white);
  if (c.isStalemate()) return '🤝 تعادل بسبب الجمود.';
  if (c.isDraw()) return '🤝 انتهت المباراة بالتعادل.';
  return (c.turn() === 'w' ? '⚪ الأبيض' : '⚫ الأسود') + ' عليه الدور' + (c.isCheck() ? ' — كش!' : '');
}
async function render(sock,jid,g,extra='') {
  const c = g.chess;
  const allMoves = c.isGameOver() ? [] : c.moves({ verbose: true });
  const pageCount = Math.max(1, Math.ceil(allMoves.length / 10));
  g.movePage = Math.min(g.movePage || 0, pageCount - 1);
  const moves = allMoves.slice(g.movePage * 10, (g.movePage + 1) * 10).map(move => ({
    title: move.san + '  (' + move.from + '→' + move.to + ')',
    description: 'النقلة القانونية',
    id: '.نقلة ' + move.from + move.to + (move.promotion || '')
  }));
  await sendGameCard(sock,jid,{
    title:'♟️ تحدي الشطرنج — WABAM',
    subtitle:'لوحة شطرنج تفاعلية',
    grid:boardGrid(g),
    lines:[
      '⚪ الأبيض: ' + mention(g.white),
      '⚫ الأسود: ' + mention(g.black),
      status(g),
      extra
    ].filter(Boolean),
    buttons:c.isGameOver()?[]:[{label:pageCount > 1 ? 'نقلات أخرى' : 'تحديث اللوحة',id:pageCount > 1 ? '.نقلات' : '.شطرنج'},{label:'إنهاء المباراة',id:'.انهاء'}],
    options:moves,
    mentions:playersOf(g)
  });
}
export async function startChess(sock,m,opponent) {
  const jid=m.key.remoteJid, owner=m.key.participant||jid;
  if(!jid.endsWith('@g.us')){await sock.sendMessage(jid,{text:'♟️ الشطرنج متاح داخل المجموعات فقط.'});return true;}
  if(games.has(jid)){await sock.sendMessage(jid,{text:'⚠️ توجد مباراة شطرنج جارية بالفعل.'});return true;}
  if(!opponent||opponent===owner){await sock.sendMessage(jid,{text:'♟️ ابدأ بتحدي لاعب: .شطرنج @الخصم'});return true;}
  const game={owner,white:owner,black:opponent,chess:new Chess(),started:true};
  games.set(jid,game);
  await render(sock,jid,game,'🚀 بدأت المباراة فورًا دون انتظار قبول الخصم.');
  return true;
}
export async function sendChessAppFileFromTelegram(sock, groupJid, ownerJid) {
  if (!groupJid?.endsWith('@g.us')) throw new Error('الجروب الأساسي غير محدد.');

  // Experiment 2: launch the same hosted Mini App from a WhatsApp URL button.
  // Telegram initData is intentionally not required by the standalone chess page;
  // outside Telegram it runs locally in the browser on the recipient's device.
  const appBase = String(process.env.GAMES_APP_URL || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(appBase)) {
    throw new Error('رابط تطبيق الألعاب غير مضبوط. أضف GAMES_APP_URL برابط HTTPS في الاستضافة.');
  }
  const gameUrl = appBase + '/chess.html?source=whatsapp';
  const metadata = await sock.groupMetadata(groupJid);
  const mentionText = ownerJid ? mention(ownerJid) : '';

  await sock.sendMessage(groupJid, {
    text: '♟️ تجربة الشطرنج — Telegram Mini App\n' +
      'اضغط الزر لفتح نفس صفحة اللعبة المستضافة، بدل إرسال ملف HTML.\n' +
      'ملاحظة: واتساب سيفتح صفحة اللعبة في المتصفح؛ هذه تجربة تشغيل Mini App كرابط زر وليست إعادة توجيه لنوع رسالة تيليجرام الأصلي.' +
      (mentionText ? '\n👑 طلب التجربة من: ' + mentionText : ''),
    templateButtons: [{
      index: 1,
      urlButton: {
        displayText: '▶️ فتح لعبة الشطرنج',
        url: gameUrl
      }
    }],
    mentions: ownerJid ? [ownerJid] : []
  });

  return { groupName: metadata.subject || '', gameUrl };
}

export async function startChessFromTelegram(sock, groupJid, ownerJid, opponentJid) {
  const message = { key: { remoteJid: groupJid, participant: ownerJid } };
  return startChess(sock, message, opponentJid);
}
export async function chessMessage(sock,m,text) {
  const jid=m.key.remoteJid,g=games.get(jid),who=m.key.participant||jid;
  if(!g||!text)return false;
  const value=text.trim();
  if(value==='.رفض شطرنج'&&!g.started&&who===g.black){games.delete(jid);await sock.sendMessage(jid,{text:'تم رفض تحدي الشطرنج.'});return true;}
  if(value==='تم'&&!g.started&&who===g.black){g.started=true;await render(sock,jid,g);return true;}
  if(!g.started)return false;
  if(value==='.شطرنج'){g.movePage=0;await render(sock,jid,g);return true;}
  if(value==='.نقلات'){const count=Math.max(1,Math.ceil(g.chess.moves().length/10));g.movePage=((g.movePage||0)+1)%count;await render(sock,jid,g);return true;}
  if(!value.startsWith('.نقلة'))return false;
  if(who!==g.white&&who!==g.black){await sock.sendMessage(jid,{text:'⛔ أنت لست أحد لاعبي المباراة.'});return true;}
  const expected=g.chess.turn()==='w'?g.white:g.black;
  if(who!==expected){await sock.sendMessage(jid,{text:'⏳ انتظر دورك.'});return true;}
  const move=value.slice('.نقلة'.length).trim().toLowerCase();
  let result=null;
  try {
    if(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) result=g.chess.move({from:move.slice(0,2),to:move.slice(2,4),promotion:move[4]||'q'});
    else result=g.chess.move(move);
  } catch {}
  if(!result){await sock.sendMessage(jid,{text:'❌ النقلة غير قانونية. اختر حركة من قائمة اللوحة.'});return true;}
  const ended=g.chess.isGameOver();
  if(ended){
    await render(sock,jid,g,'آخر نقلة: '+result.san);
    games.delete(jid);
  } else await render(sock,jid,g,'آخر نقلة: '+result.san);
  return true;
}
export function endChess(jid,requester){const g=games.get(jid);if(!g)return'not-found';if(requester&&requester!==g.owner)return'denied';games.delete(jid);return'ended';}
