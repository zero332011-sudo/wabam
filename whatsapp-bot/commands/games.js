import { getTargetJid } from '../utils/helpers.js';
import { sendGameCard } from '../games/controls.js';
import { endGuess, startGuess } from '../games/guess.js';
import { endXO, startXO } from '../games/xo.js';
import { endSpy, startSpy } from '../games/spy.js';
import { endChess, startChess } from '../games/chess.js';
import { endLudo, startLudo } from '../games/ludo.js';
import { endDuel, startDuel } from '../games/duel.js';

const GAME_ROWS = [
  { title: '❎ إكس أو', description: 'تحدي لاعب في المجموعة', id: '.اكس اوه' },
  { title: '♟️ الشطرنج', description: 'مباراة شطرنج بنقلات قانونية', id: '.شطرنج' },
  { title: '🎲 لودو', description: 'سباق نرد حتى 4 لاعبين', id: '.لودو' },
  { title: '🕵️ بكاسا', description: 'جاسوس وكلمة سرية وتصويت', id: '.بكاسا' },
  { title: '🃏 المبارزة', description: 'بطاقات وأدوار ونقاط حياة', id: '.يوغي' },
  { title: '🔥 لعبة لهب', description: 'جولات تخمين شخصيات الأنمي والقلوب النارية', id: '.لهب' }
];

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
  await sendGameCard(sock, m.key.remoteJid, {
    title: '🎮 مكتبة ألعاب WABAM',
    subtitle: 'ألعاب تفاعلية داخل محادثة واتساب',
    lines: [
      'اختر لعبة من القائمة لبدئها.',
      'الألعاب تستخدم أزرار واتساب والرسائل التفاعلية؛ لا تحتاج تنزيل ملفات أو فتح روابط.','🌐 موقع الألعاب: https://son.fadehost.app/games.html',
      'للألعاب التي تحتاج خصمًا، اكتب الأمر مع منشن اللاعب.',
      '📋 زر «الأوامر» يفتح اختصارات أوامر البوت.'
    ],
    buttons: [
      { label: '📋 الأوامر', id: '.اوامر' },
      { label: '🛑 إنهاء اللعبة', id: '.انهاء' }
    ],
    options: GAME_ROWS,
    mentions: []
  });
}

export async function gamesCommand(sock, m, text) {
  const trimmed = String(text || '').trim();
  const parts = trimmed.split(/\s+/);
  const cmd = parts[0];
  const jid = m.key.remoteJid;
  const sender = m.key.participant || jid;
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
  if (cmd === '.شطرنج') return startChess(sock, m, opponent);
  if (cmd === '.لودو') return startLudo(sock, m, targets);
  if (cmd === '.يوغي' || cmd === '.مبارزة') return startDuel(sock, m, opponent);
  if (cmd === '.تصويت' || cmd === '.كلمه') return false;
  if (cmd === '.لهب' || cmd === '.خمن') return startGuess(sock, m, targets);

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
      text: '🎮 استخدم أزرار اللعبة الظاهرة في المحادثة، أو اكتب .الألعاب لفتح مكتبة الألعاب.'
    }, { quoted: m });
    return true;
  }
  return false;
}
