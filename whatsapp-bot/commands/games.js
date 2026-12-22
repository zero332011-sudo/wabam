import { getTargetJid } from '../utils/helpers.js';
import { Chess } from 'chess.js';
import { endGuess, startGuess } from '../games/guess.js';
import { endXO, startXO } from '../games/xo.js';
import { endSpy, startSpy } from '../games/spy.js';
import { endLudo, startLudo } from '../games/ludo.js';
import { endDuel, startDuel } from '../games/duel.js';
import { sendChessHtmlDocument } from '../games/chess.js';

const GAME_ROWS = [
  { title: '⭕ إكس أو', game: 'xo' },
  { title: '♟️ الشطرنج', game: 'chess' },
  { title: '🎲 لودو', game: 'ludo' },
  { title: '🕵️ الجاسوس', game: 'spy' },
  { title: '🧩 خمن شخصية', game: 'guess' },
  { title: '⚔️ المبارزة', game: 'duel' },
  { title: '🃏 يوغي', game: 'yugioh' }
];

export function getGameMenuButtons(base = process.env.GAMES_APP_URL || process.env.PUBLIC_BASE_URL || 'https://son.fadehost.app') {
  const root = String(base).replace(/\/+$/, '');
  return GAME_ROWS.map(({ title, game }) => ({
    displayText: title,
    url: root + '/play.html?game=' + encodeURIComponent(game)
  }));
}

const activeChessGames = new Map();
const chessSymbols = { w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' }, b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' } };

function renderWhatsAppChess(game, selected = '') {
  const board = game.board();
  const lines = ['      a   b   c   d   e   f   g   h'];
  for (let r = 0; r < 8; r++) {
    const rank = 8 - r;
    const cells = board[r].map((piece, c) => {
      const square = String.fromCharCode(97 + c) + rank;
      const symbol = piece ? chessSymbols[piece.color][piece.type] : '·';
      return selected === square ? '[' + symbol + ']' : ' ' + symbol + ' ';
    }).join('');
    lines.push(' ' + rank + '  ' + cells + '  ' + rank);
  }
  lines.push('      a   b   c   d   e   f   g   h');
  const status = game.isCheckmate() ? '♚ كش مات — انتهت المباراة' : game.isDraw() ? '🤝 تعادل — انتهت المباراة' : game.isCheck() ? '⚠️ كش!' : 'الدور: ' + (game.turn() === 'w' ? 'الأبيض ♔' : 'الأسود ♚');
  const fence = String.fromCharCode(96).repeat(3);
  return '♟️ 『 SON BOT — لوحة الشطرنج 』\n━━━━━━━━━━━━━━━━━━\n' + fence + lines.join('\n') + fence + '\n' + status;
}

function chessSquareMenu(title, kind, values) {
  return { name: 'single_select', buttonParamsJson: JSON.stringify({ title, sections: [{ title: 'اختر قيمة', rows: values.map(value => ({ title: String(value), description: kind === 'rank' ? 'الصف ' + value : 'العمود ' + value, id: 'chess:' + kind + ':' + value })) }] }) };
}

async function sendWhatsAppChessBoard(sock, jid, state, quoted, selected = '') {
  const boardText = renderWhatsAppChess(state.game, selected);
  const buttons = [];
  if (state.game.isGameOver()) {
    buttons.push({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 لعبة جديدة', id: 'chess:new' }) });
  } else {
    const rankValues = ['8','7','6','5','4','3','2','1'];
    const fileValues = ['a','b','c','d','e','f','g','h'];
    if (state.stage === 'from-rank' || state.stage === 'to-rank') buttons.push(chessSquareMenu(state.stage === 'from-rank' ? 'اختر صف القطعة' : 'اختر صف الوصول', 'rank', rankValues));
    else buttons.push(chessSquareMenu(state.stage === 'from-file' ? 'اختر عمود القطعة' : 'اختر عمود الوصول', 'file', fileValues));
    buttons.push({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: '🔄 إعادة المباراة', id: 'chess:new' }) });
  }
  await sock.sendMessage(jid, { interactiveMessage: { header: { title: '♟️ SON BOT • CHESS', hasMediaAttachment: false }, body: { text: boardText }, footer: { text: 'اختَر الصف والعمود من القائمة لإجراء النقلة.' }, nativeFlowMessage: { buttons, messageVersion: 1 } } }, quoted ? { quoted } : {});
}

async function openChessBoard(sock, m, sender) {
  const jid = m.key.remoteJid;
  const state = { game: new Chess(), stage: 'from-rank', rank: null, file: null, from: null, owner: sender };
  activeChessGames.set(jid, state);
  await sendWhatsAppChessBoard(sock, jid, state, m);
  return true;
}

async function handleWhatsAppChessAction(sock, m, text, sender) {
  const jid = m.key.remoteJid;
  const state = activeChessGames.get(jid);
  if (!state || !String(text).startsWith('chess:')) return false;
  const action = String(text).split(':');
  if (action[1] === 'new') {
    const fresh = { game: new Chess(), stage: 'from-rank', rank: null, file: null, from: null, owner: sender };
    activeChessGames.set(jid, fresh);
    await sendWhatsAppChessBoard(sock, jid, fresh, m);
    return true;
  }
  if (state.game.isGameOver()) { await sendWhatsAppChessBoard(sock, jid, state, m); return true; }
  if (action[1] === 'rank' && (state.stage === 'from-rank' || state.stage === 'to-rank')) {
    state.rank = action[2];
    state.stage = state.stage === 'from-rank' ? 'from-file' : 'to-file';
    await sendWhatsAppChessBoard(sock, jid, state, m, state.from || '');
    return true;
  }
  if (action[1] === 'file' && (state.stage === 'from-file' || state.stage === 'to-file')) {
    state.file = action[2];
    const square = state.file + state.rank;
    if (state.stage === 'from-file') {
      const piece = state.game.get(square);
      if (!piece || piece.color !== state.game.turn()) {
        state.stage = 'from-rank'; state.rank = null; state.file = null;
        await sock.sendMessage(jid, { text: '⚠️ اختَر خانة تحتوي على قطعة من لون صاحب الدور.' }, { quoted: m });
        await sendWhatsAppChessBoard(sock, jid, state, m);
        return true;
      }
      state.from = square; state.stage = 'to-rank'; state.rank = null; state.file = null;
      await sendWhatsAppChessBoard(sock, jid, state, m, square);
      return true;
    }
    try { state.game.move({ from: state.from, to: square, promotion: 'q' }); state.from = null; state.rank = null; state.file = null; state.stage = 'from-rank'; }
    catch {
      await sock.sendMessage(jid, { text: '⚠️ النقلة غير قانونية. اختَر وجهة أخرى أو ابدأ من جديد.' }, { quoted: m });
      state.from = null; state.rank = null; state.file = null; state.stage = 'from-rank';
    }
    await sendWhatsAppChessBoard(sock, jid, state, m);
    return true;
  }
  return false;
}

function getMentionedPlayers(m) {
  const context = m.message?.extendedTextMessage?.contextInfo
    || m.message?.imageMessage?.contextInfo
    || m.message?.videoMessage?.contextInfo
    || m.message?.documentMessage?.contextInfo
    || {};
  const mentioned = Array.isArray(context.mentionedJid) ? context.mentionedJid : [];
  const replied = getTargetJid(m);
  return [...new Set([...mentioned, ...(replied ? [replied] : [])].filter(Boolean))];
}

async function showGamesMenu(sock, m) {
  const jid = m.key.remoteJid;
  await sock.sendMessage(jid, {
    text: '🎮 ألعاب SON Bot في واتساب\n\n♟️ .شطرنج\n🎲 .لودو\n🧩 .جمن\n🕵️ .الجاسوس\n⭕ .اكس اوه\n\nاكتب الأمر كما هو لبدء اللعبة.'
  }, { quoted: m });
}

export async function gamesCommand(sock, m, text) {
  const trimmed = String(text || '').trim();
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0];
  const jid = m.key.remoteJid;
  const sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const targets = getMentionedPlayers(m);
  const opponent = targets.find(id => id !== sender) || null;

  if (['.الألعاب', '.الالعاب', '.العاب', '.غرف', '.الغرف'].includes(trimmed)) {
    await showGamesMenu(sock, m);
    return true;
  }

  if (trimmed === '.اكس اوه' || trimmed.startsWith('.اكس اوه ') ||
      cmd === '.اكس' || cmd === '.كس' || cmd === '.كس اوه') {
    return startXO(sock, m, opponent);
  }
  if (cmd === '.بكاسا' || cmd === '.الجاسوس') return startSpy(sock, m);
  if (trimmed.startsWith('chess:')) return handleWhatsAppChessAction(sock, m, trimmed, sender);
  if (cmd === '.شطرنج' || trimmed === 'شطرنج') {
    await sendChessHtmlDocument(sock, jid, m);
    return true;
  }
  if (cmd === '.لودو') return startLudo(sock, m, targets);
  if (cmd === '.يوغي' || cmd === '.مبارزة') return startDuel(sock, m, opponent);
  if (cmd === '.تصويت' || cmd === '.كلمه') return false;
  if (trimmed === '.احزر شخصية' || trimmed.startsWith('.احزر شخصية ') || cmd === '.لهب' || cmd === '.خمن' || cmd === '.جمن') return startGuess(sock, m, targets);

  if (cmd === '.نهاء' || cmd === '.انهاء') {
    const results = [
      endGuess(jid, sender), endXO(jid, sender), endSpy(jid, sender),
      endLudo(jid, sender), endDuel(jid, sender)
    ];
    const ended = results.filter(result => result === 'ended').length;
    const denied = results.includes('denied');
    if (ended) {
      await sock.sendMessage(jid, {
        text: '🛑 تم إنهاء ' + (ended > 1 ? ended + ' ألعاب/جلسات' : 'اللعبة النشطة') +
          ' وإلغاء أي تسجيل أو تصويت أو انتظار مرتبط بها.'
      }, { quoted: m });
    } else if (denied) {
      await sock.sendMessage(jid, { text: '⛔ إنهاء اللعبة متاح لمن بدأها فقط.' }, { quoted: m });
    } else {
      await sock.sendMessage(jid, { text: 'ℹ️ لا توجد لعبة نشطة في هذه المحادثة.' }, { quoted: m });
    }
    return true;
  }

  if (cmd === '.انسحب' || cmd === '.مشارك' || cmd === '.لعب') {
    await sock.sendMessage(jid, {
      text: '🎮 استخدم أزرار اللعبة الظاهرة في المحادثة، أو اكتب .الألعاب لفتح ألعاب الموقع.'
    }, { quoted: m });
    return true;
  }
  return false;
}
