import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Use the uploaded standalone AI board as a regular document; avoid unsupported raw rich-response relay payloads.\nconst CHESS_HTML_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/chess-ai.html');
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

/**
 * Backwards-compatible bridge used by the Telegram process manager.
 * The current chess HTML is a local, single-device board; it does not
 * synchronize moves between two WhatsApp clients.
 */
export async function sendChessAppFileFromTelegram(sock, jid, ownerJid) {
  const result = await sendChessHtmlDocument(sock, jid);
  if (ownerJid) {
    await sock.sendMessage(jid, {
      text: '♟️ تم إرسال ملف لوحة الشطرنج إلى المجموعة.',
      mentions: [ownerJid]
    });
  }
  return { ...result, groupName: '' };
}

/**
 * Compatibility entry point for Telegram-started chess requests.
 * Send the existing HTML board and clearly describe its local-play behavior.
 */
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

