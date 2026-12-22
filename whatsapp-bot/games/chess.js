import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const CHESS_HTML_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/chess.html');
const CHESS_THUMBNAIL_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/board.jpg');

export async function sendChessHtmlDocument(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  const html = await readFile(CHESS_HTML_URL);
  if (html.length > 100 * 1024) throw new Error('ملف الشطرنج أكبر من الحد المسموح (100KB).');
  let jpegThumbnail;
  try {
    jpegThumbnail = await readFile(CHESS_THUMBNAIL_URL);
  } catch {
    // The attachment still sends if board.jpg has not been added yet.
  }
  await sock.sendMessage(jid, {
    document: html,
    mimetype: 'application/octet-stream',
    fileName: 'الشطرنج',
    ...(jpegThumbnail ? { jpegThumbnail } : {}),
    caption: 'الشطرنج'
  }, {
    ...(quoted ? { quoted } : {}),
    contextInfo: { isForwarded: true, forwardingScore: 999 }
  });
  return {
    fileName: 'الشطرنج',
    size: html.length,
    mimetype: 'application/octet-stream',
    hasThumbnail: Boolean(jpegThumbnail)
  };
}
