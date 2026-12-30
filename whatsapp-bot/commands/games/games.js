import { getTargetJid } from '../../utils/helpers.js';
import { endGuess, startGuess } from '../../games/guess.js';
import { endXO, startXO } from '../../games/xo.js';
import { endSpy, startSpy } from '../../games/spy.js';
import { endLudo, startLudo } from '../../games/ludo.js';
import { sendGamesHtmlApp } from '../../games/chess.js';
import { isYugiohCommand } from './yugioh.js';

const GAME_ROWS = [
  { title: '⭕ إكس أو', game: 'xo' },
  { title: '♟️ الشطرنج', game: 'chess' },
  { title: '🎲 لودو', game: 'ludo' },
  { title: '🕵️ الجاسوس', game: 'spy' },
  { title: '🧩 خمن شخصية', game: 'guess' },
  { title: '👁️ عين', game: 'eye' },
  { title: '🌫️ عين مشوشة', game: 'eyeBlur' },
  { title: '🃏 يوغي', game: 'yugioh' }
];

export function getGameMenuButtons() {
  const commands = {
    xo: '.اكس اوه',
    chess: '.شطرنج',
    ludo: '.لودو',
    spy: '.الجاسوس',
    guess: '.احزر شخصية',
    eye: '.عين',
    eyeBlur: '.عين مشوشة',
    yugioh: '.يوغي'
  };
  return GAME_ROWS.map(({ title, game }) => ({
    displayText: title,
    buttonId: commands[game]
  }));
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

function gameOptions(opponent, command) {
  return opponent ? { opponentJid: opponent, challengeCommand: command } : { challengeCommand: command };
}

async function showGamesMenu(sock, m) {
  const lines = GAME_ROWS.map(({ title, game }) => {
    const commands = {
      xo: '.اكس اوه',
      chess: '.شطرنج',
      ludo: '.لودو',
      spy: '.الجاسوس',
      guess: '.احزر شخصية',
        eye: '.عين',
    eyeBlur: '.عين مشوشة',
    yugioh: '.يوغي'
    };
    return title + '  ←  ' + commands[game];
  });
  await sock.sendMessage(m.key.remoteJid, {
    text: '🐉━━━━━━━━━━━━━━━━━━━🐉\n       🔥 SON BOT — الألعاب 🔥\n🐉━━━━━━━━━━━━━━━━━━━🐉\n\nكل لعبة تفتح كلوحة مستقلة داخل محادثة واتساب، بدون صفحات الموقع أو تسجيل الدخول إليه.\n\n' + lines.join('\n') + '\n\nاكتب أمر اللعبة لفتح لوحتها.'
  }, { quoted: m });
  return true;
}

export async function gamesCommand(sock, m, text) {
  const trimmed = String(text || '').trim();
  const parts = trimmed.split(/\s+/);
  const commandToken = String(parts[0] || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670]/g, '').replace(/^[.。]+/, '').replace(/[.。]+$/, '').toLowerCase();
  const cmd = commandToken;
  const jid = m.key.remoteJid;
  const sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const targets = getMentionedPlayers(m);
  const opponent = targets.find(id => id !== sender) || null;

  if (['.الألعاب', '.الالعاب', '.العاب', '.غرف', '.الغرف'].includes(trimmed)) {
    await showGamesMenu(sock, m);
    return true;
  }

  if (trimmed === '.اكس اوه' || trimmed.startsWith('.اكس اوه ') ||
      cmd === 'اكس' || cmd === 'كس') {
    await sendGamesHtmlApp(sock, jid, m, 'xo', gameOptions(opponent, '.اكس اوه'));
    return true;
  }
  if (cmd === 'بكاسا' || cmd === 'الجاسوس') {
    await sendGamesHtmlApp(sock, jid, m, 'spy', gameOptions(opponent, '.الجاسوس'));
    return true;
  }
  if (cmd === 'شطرنج' || trimmed === 'شطرنج') {
    await sendGamesHtmlApp(sock, jid, m, 'chess', gameOptions(opponent, '.شطرنج'));
    return true;
  }
  if (cmd === 'لودو') {
    await sendGamesHtmlApp(sock, jid, m, 'ludo', gameOptions(opponent, '.لودو'));
    return true;
  }
  if (cmd === 'مبارزة' || cmd === 'مبارزه') {
    await sock.sendMessage(jid, { text: 'ℹ️ تم إلغاء لعبة المبارزة. اكتب .الألعاب لعرض الألعاب المتاحة.' }, { quoted: m });
    return true;
  }
  if (['يوغي', 'يوجي', 'يوغيأوه', 'yugioh', 'yu-gi-oh'].includes(cmd) || isYugiohCommand(cmd, trimmed)) {
    await sendGamesHtmlApp(sock, jid, m, 'yugioh', gameOptions(opponent, '.يوغي'));
    return true;
  }
  if (cmd === 'تصويت' || cmd === 'كلمه') return false;
  if (trimmed === '.احزر شخصية' || trimmed.startsWith('.احزر شخصية ') || cmd === 'لهب' || cmd === 'خمن' || cmd === 'جمن') {
    await sendGamesHtmlApp(sock, jid, m, 'guess', gameOptions(opponent, '.احزر شخصية'));
    return true;
  }

  if (cmd === 'نهاء' || cmd === 'انهاء') {
    const results = [
      endGuess(jid, sender), endXO(jid, sender), endSpy(jid, sender),
      endLudo(jid, sender)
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

  if (cmd === 'انسحب' || cmd === 'مشارك' || cmd === 'لعب') {
    await sock.sendMessage(jid, {
      text: '🎮 استخدم أزرار اللعبة الظاهرة في المحادثة، أو اكتب .الألعاب لعرض أوامر ألعاب واتساب.'
    }, { quoted: m });
    return true;
  }
  return false;
}
