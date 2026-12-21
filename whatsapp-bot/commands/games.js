import { getTargetJid } from '../utils/helpers.js';
import { endGuess, startGuess } from '../games/guess.js';
import { endXO, startXO } from '../games/xo.js';
import { endSpy, startSpy } from '../games/spy.js';
import { endChess, startChess } from '../games/chess.js';
import { endLudo, startLudo } from '../games/ludo.js';
import { endDuel, startDuel } from '../games/duel.js';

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


async function openChessBoard(sock, m) {
  const jid = m.key.remoteJid;
  const base = String(process.env.GAMES_APP_URL || process.env.PUBLIC_BASE_URL || 'https://son.fadehost.app').trim().replace(/\\/+$/, '');
  let url;
  try {
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:') throw new Error('HTTPS required');
    url = parsed.origin + '/chess.html?source=whatsapp';
  } catch {
    await sock.sendMessage(jid, {
      text: '⚠️ رابط لوحة الشطرنج غير مضبوط. تأكد من ضبط GAMES_APP_URL برابط HTTPS لموقع SON.'
    }, { quoted: m });
    return true;
  }

  await sock.sendMessage(jid, {
    text: [
      '♟️ 『 SON BOT — لوحة الشطرنج 』',
      '━━━━━━━━━━━━━━━━━━',
      'افتح لوحة الشطرنج التفاعلية للعب ضد الكمبيوتر أو لاعبين على نفس الجهاز.',
      '♟️ تحريك القطع باللمس',
      '🟩 إظهار النقلات القانونية',
      '♚ احتساب الكش وكش مات والتعادل',
      '↩️ إعادة المباراة وقلب الرقعة',
      '',
      'اضغط الزر لفتح اللعبة.'
    ].join('\\n'),
    footer: 'SON BOT • Chess',
    templateButtons: [{
      index: 1,
      urlButton: {
        displayText: '♟️ فتح لوحة الشطرنج',
        url
      }
    }]
  }, { quoted: m });
  return true;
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
  if (cmd === '.شطرنج') {
    if (parts[1] === 'لوحة' || parts[1] === 'كمبيوتر' || !opponent) return openChessBoard(sock, m);
    return startChess(sock, m, opponent);
  }
  if (cmd === '.لودو') return startLudo(sock, m, targets);
  if (cmd === '.يوغي' || cmd === '.مبارزة') return startDuel(sock, m, opponent);
  if (cmd === '.تصويت' || cmd === '.كلمه') return false;
  if (trimmed === '.احزر شخصية' || trimmed.startsWith('.احزر شخصية ') || cmd === '.لهب' || cmd === '.خمن' || cmd === '.جمن') return startGuess(sock, m, targets);

  if (cmd === '.نهاء' || cmd === '.انهاء') {
    const results = [
      endGuess(jid, sender), endXO(jid, sender), endSpy(jid, sender),
      endChess(jid, sender), endLudo(jid, sender), endDuel(jid, sender)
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
