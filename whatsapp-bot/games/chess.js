import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// Sends the uploaded chess AI board as a regular document; no experimental raw relay payload is used.
const CHESS_HTML_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/chess-ai.html');
const CHESS_THUMBNAIL_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/board.jpg');

export async function sendChessHtmlDocument(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  try {
    const html = await readFile(CHESS_HTML_URL);
    if (!html.length || html.length > 100 * 1024) throw new Error('ملف الشطرنج أكبر من الحد المسموح (100KB).');
    let jpegThumbnail;
    try {
      jpegThumbnail = await readFile(CHESS_THUMBNAIL_URL);
    } catch {
      // The document still sends if the optional thumbnail is unavailable.
    }
    await sock.sendMessage(jid, {
      document: html,
      mimetype: 'text/html',
      fileName: 'الشطرنج.html',
      ...(jpegThumbnail ? { jpegThumbnail } : {}),
      caption: '♟️ الشطرنج ضد الكمبيوتر'
    }, {
      ...(quoted ? { quoted } : {}),
      contextInfo: { isForwarded: true, forwardingScore: 999 }
    });
    return {
      fileName: 'الشطرنج.html',
      size: html.length,
      mimetype: 'text/html',
      hasThumbnail: Boolean(jpegThumbnail),
      sent: true
    };
  } catch (error) {
    console.error('[chess] failed to send standalone chess board:', error?.message || error);
    try {
      await sock.sendMessage(jid, { text: '⚠️ تعذر إرسال ملف الشطرنج الآن. يمكنك فتح لعبة الشطرنج من صفحة SON Games.' }, quoted ? { quoted } : {});
    } catch {}
    return {
      fileName: 'الشطرنج.html',
      size: 0,
      mimetype: 'text/html',
      hasThumbnail: false,
      sent: false
    };
  }
}

/**
 * Backwards-compatible bridge used by the Telegram process manager.
 */
export async function sendChessAppFileFromTelegram(sock, jid, ownerJid) {
  const result = await sendChessHtmlDocument(sock, jid);
  if (result.sent && ownerJid) {
    await sock.sendMessage(jid, {
      text: '♟️ تم إرسال ملف لوحة الشطرنج إلى المجموعة.',
      mentions: [ownerJid]
    });
  }
  return { ...result, groupName: '' };
}

export async function startChessFromTelegram(sock, jid, ownerJid, opponentJid) {
  if (!ownerJid || !opponentJid) {
    throw new Error('لازم تحديد لاعبي الشطرنج قبل إرسال اللوحة.');
  }
  const result = await sendChessHtmlDocument(sock, jid);
  if (result.sent) {
    await sock.sendMessage(jid, {
      text: '♟️ تم إرسال لوحة الشطرنج إلى المجموعة. افتح الملف للعب على نفس الجهاز؛ النسخة الحالية لا تزامن النقلات بين جهازين.',
      mentions: [ownerJid, opponentJid]
    });
  }
  return { ...result, groupName: '' };
}

