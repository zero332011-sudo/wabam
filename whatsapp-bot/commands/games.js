import { startGuess, addGuessParticipant, leaveGuess, stopGuess } from '../games/guess.js';
import { startXO, addXOInvite, playXO } from '../games/xo.js';
import { startSpy, spyMessage } from '../games/spy.js';
import { getTargetJid, getMentioned } from '../utils/helpers.js';

export async function gamesCommand(sock, m, text) {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0];
  const trimmed = text.trim();
  if (trimmed === '.اكس اوه' || trimmed.startsWith('.اكس اوه ')) return startXO(sock, m, getTargetJid(m));
  if (cmd === '.الجاسوس') return startSpy(sock, m);
  if (cmd === '.تصويت' || cmd === '.كلمه') return false;
  if (cmd === '.خمن') return startGuess(sock, m, getMentioned(m).length ? getMentioned(m) : [getTargetJid(m)].filter(Boolean));
  if (cmd === '.اكس' || cmd === '.اكس اوه' || cmd === '.كس' || cmd === '.كس اوه') return startXO(sock, m, getTargetJid(m));
  if (cmd === '.انهاء') {
    if (await stopGuess(sock, m)) return true;
    return playXO(sock, m, 'انهاء');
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
