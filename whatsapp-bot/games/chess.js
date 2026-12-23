import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const CHESS_HTML_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../games-app/public/chess.html'
);
const MAX_INLINE_HTML_BYTES = 960 * 1024;

async function readChessHtml() {
  const html = await readFile(CHESS_HTML_PATH, 'utf8');
  if (!html.trim()) throw new Error('ملف الشطرنج فارغ.');
  if (Buffer.byteLength(html, 'utf8') > MAX_INLINE_HTML_BYTES) {
    throw new Error('ملف الشطرنج أكبر من الحد الآمن للعرض داخل المحادثة.');
  }
  return html;
}

export function buildChessInlinePayload(html) {
  return {
    response_id: randomUUID(),
    sections: [{
      __typename: 'GenAIUnifiedResponseSection',
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
          __typename: 'GenAIaeacdsnwHtmlPrimitive',
          payload: html,
          url: '',
          trusted_sources: []
        }
      }
    }],
    embedded_screens: []
  };
}

/**
 * Legacy attachment fallback retained for clients that cannot render the
 * inline HTML primitive. Also used by the Telegram bridge below.
 */
export async function sendChessHtmlDocument(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  const html = Buffer.from(await readChessHtml(), 'utf8');
  let jpegThumbnail;
  try {
    const thumbnailPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../games-app/public/board.jpg'
    );
    jpegThumbnail = await readFile(thumbnailPath);
  } catch {
    // The attachment still sends if board.jpg has not been added yet.
  }
  await sock.sendMessage(jid, {
    document: html,
    mimetype: 'application/octet-stream',
    fileName: 'الشطرنج.html',
    ...(jpegThumbnail ? { jpegThumbnail } : {}),
    caption: '♟️ الشطرنج — افتح الملف إذا لم تظهر اللوحة داخل المحادثة.'
  }, {
    ...(quoted ? { quoted } : {}),
    contextInfo: { isForwarded: true, forwardingScore: 999 }
  });
  return {
    fileName: 'الشطرنج.html',
    size: html.length,
    mimetype: 'application/octet-stream',
    hasThumbnail: Boolean(jpegThumbnail)
  };
}

export async function sendChessHtmlApp(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  const html = await readChessHtml();
  const data = buildChessInlinePayload(html);
  const payload = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: {
        messageDisclaimerText: '',
        richResponseSourcesMetadata: {}
      }
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          unifiedResponse: {
            data: Buffer.from(JSON.stringify(data), 'utf8').toString('base64')
          },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid: '0@bot' },
            forwardOrigin: 4
          }
        }
      }
    }
  };

  try {
    await sock.relayMessage(jid, payload, {
      messageId: sock.generateMessageTag()
    });
    return { mode: 'inline', size: Buffer.byteLength(html, 'utf8') };
  } catch (error) {
    console.error('[Chess HTML App] fallback to document:', error?.message || error);
    const fallback = await sendChessHtmlDocument(sock, jid, quoted);
    return { ...fallback, mode: 'document-fallback' };
  }
}

/**
 * Backwards-compatible bridge used by the Telegram process manager.
 * It intentionally keeps sending a downloadable HTML file.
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
 * The current board is local to the opened client and does not synchronize
 * moves between two separate WhatsApp clients.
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
