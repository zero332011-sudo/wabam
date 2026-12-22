import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Sends the uploaded chess AI board as a regular document; no experimental raw relay payload is used.
const CHESS_HTML_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/chess-ai.html');
const CHESS_THUMBNAIL_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/board.jpg');

export async function sendChessHtmlDocument(sock, jid, quoted) {
  try {
    const html = await readFile(CHESS_HTML_URL);
    if (!html.length || html.length > 100_000) throw new Error('Chess HTML size is invalid.');
    await sock.sendMessage(jid, {
      document: html,
      mimetype: 'text/html',
      fileName: 'الشطرنج.html',
      caption: '♟️ الشطرنج ضد الكمبيوتر'
    }, { quoted });
    return true;
  } catch (error) {
    console.error('[chess] failed to send standalone chess board:', error?.message || error);
    try {
      await sock.sendMessage(jid, { text: '⚠️ تعذر إرسال ملف الشطرنج الآن. يمكنك فتح لعبة الشطرنج من صفحة SON Games.' }, { quoted });
    } catch {}
    return false;
  }
}
export async function startChessFromTelegram(sock, jid, ownerJid, opponentJid) {
  if (!ownerJid || !opponentJid) {
    throw new Error('لازم تحديد لاعبي الشطرنج قبل إرسال اللوحة.');
  }
  const result = await sendChessHtmlDocument(sock, jid);
  await sock.sendMessage(jid, {
    text: '♟️ تم إرسال لوحة الشطرنج إلى المجموعة. افتح الملف للعب على نفس الجهاز؛ النسخة الحالية لا تزامن النقلات بين جهازين.',
    mentions: [ownerJid, opponentJid]
  });
  return { ...result, groupName: '' };
}

