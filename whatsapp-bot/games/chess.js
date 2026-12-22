import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const CHESS_HTML_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/chess.html');
const CHESS_THUMBNAIL_URL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../games-app/public/board.jpg');

const makeMessageId = sock => typeof sock.generateMessageTag === 'function'
  ? sock.generateMessageTag()
  : randomBytes(10).toString('hex').toUpperCase();

/**
 * Send a self-contained HTML app bubble for WhatsApp Android clients.
 * If the raw rich-response transport is rejected, retain the document fallback.
 */
export async function sendChessHtmlApp(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  if (!sock || typeof sock.relayMessage !== 'function') {
    return sendChessHtmlDocument(sock, jid, quoted);
  }

  const htmlBuffer = await readFile(CHESS_HTML_URL);
  const html = htmlBuffer.toString('utf8');
  if (!html.trim() || htmlBuffer.length > 100 * 1024) {
    throw new Error('ملف الشطرنج فارغ أو أكبر من الحد المسموح (100KB).');
  }
  // An opaque WhatsApp WebView cannot load network resources.
  if (/\\b(?:fetch\\s*\\(|XMLHttpRequest|navigator\\.sendBeacon|new\\s+EventSource)/i.test(html) ||
      /(?:src|href)\\s*=\\s*["']https?:\\/\\//i.test(html)) {
    throw new Error('ملف الشطرنج يحتوي على مورد خارجي غير مسموح داخل HTML App.');
  }

  const messageId = makeMessageId(sock);
  const response = {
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
  const content = {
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
            data: Buffer.from(JSON.stringify(response), 'utf8').toString('base64')
          },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid: '867051314767696@bot' },
            forwardOrigin: 4
          }
        }
      }
    }
  };

  try {
    await sock.relayMessage(jid, content, { messageId });
  } catch (error) {
    console.error('[Chess HTML App] rich response send failed; using document fallback:', error?.stack || error);
    return sendChessHtmlDocument(sock, jid, quoted);
  }

  // WhatsApp's HTML bubble uses a protocol edit with a NEW message id.
  // If the edit fails, the original message remains available (no duplicate document send).
  try {
    const editContent = {
      messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
      botForwardedMessage: {
        message: {
          protocolMessage: {
            key: { remoteJid: jid, fromMe: true, id: messageId },
            type: 14,
            editedMessage: content
          }
        }
      }
    };
    await sock.relayMessage(jid, editContent, { messageId: makeMessageId(sock) });
  } catch (error) {
    console.warn('[Chess HTML App] download-bypass edit failed; original HTML message was sent:', error?.message || error);
  }

  return { fileName: 'الشطرنج', size: htmlBuffer.length, mimetype: 'text/html', inline: true };
}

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

