import { startGuess, addGuessParticipant, leaveGuess, endGuess } from '../games/guess.js';
import { startXO, addXOInvite, playXO, endXO } from '../games/xo.js';
import { startSpy, spyMessage, endSpy } from '../games/spy.js';
import { startChess, endChess } from '../games/chess.js';
import { startLudo, endLudo } from '../games/ludo.js';
import { startDuel, endDuel } from '../games/duel.js';
import { getTargetJid, getMentioned } from '../utils/helpers.js';

export async function gamesCommand(sock, m, text) {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0];
  const trimmed = text.trim();
  if (trimmed === '.اكس اوه' || trimmed.startsWith('.اكس اوه ')) return startXO(sock, m, getTargetJid(m));
  if (cmd === '.بكاسا' || cmd === '.الجاسوس') return startSpy(sock, m);
  if (cmd === '.شطرنج') return startChess(sock, m, getTargetJid(m));
  if (cmd === '.لودو') return startLudo(sock, m, getMentioned(m));
  if (cmd === '.يوغي' || cmd === '.مبارزة') return startDuel(sock, m, getTargetJid(m));
  if (cmd === '.تصويت' || cmd === '.كلمه') return false;
  if (cmd === '.خمن') return startGuess(sock, m, getMentioned(m).length ? getMentioned(m) : [getTargetJid(m)].filter(Boolean));
  if (cmd === '.اكس' || cmd === '.اكس اوه' || cmd === '.كس' || cmd === '.كس اوه') return startXO(sock, m, getTargetJid(m));
  if (cmd === '.نهاء' || cmd === '.انهاء') {
    const jid = m.key.remoteJid;
    const sender = m.key.participant || jid;
    const results = [endGuess(jid, sender), endXO(jid, sender), endSpy(jid, sender), endChess(jid, sender), endLudo(jid, sender), endDuel(jid, sender)];
    const ended = results.filter(result => result === 'ended').length;
    const denied = results.includes('denied');
    if (ended) {
      await sock.sendMessage(jid, { text: `🛑 تم إنهاء ${ended > 1 ? `${ended} ألعاب/جلسات` : 'اللعبة النشطة'} وإلغاء أي تسجيل أو تصويت أو انتظار مرتبط بها.` });
    } else if (denied) {
      await sock.sendMessage(jid, { text: '⛔ إنهاء اللعبة متاح لمن بدأها فقط.' });
    } else {
      await sock.sendMessage(jid, { text: 'ℹ️ لا توجد لعبة نشطة لإنهائها في هذه المجموعة.' });
    }
    return true;
  }
  if (cmd === '.انسحب') {
    if (await leaveGuess(sock, m)) return true;
    return playXO(sock, m, 'انسحب');
  }
  if (cmd === '.مشارك') {
    const target = getMentioned(m).length ? getMentioned(m) : getTargetJid(m);
    if (await addGuessParticipant(sock, m, target)) return true;
    return addXOInvite(sock, m, target);
  }
  if (cmd === '.لعب') return playXO(sock, m, parts[1]);
  return false;
}
