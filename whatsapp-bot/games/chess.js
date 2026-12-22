import { readFile } from 'node:fs/promises';

const DEFAULT_GAMES_URL = 'https://son.fadehost.app';
const CHESS_HTML_URL = new URL('../../games-app/public/chess.html', import.meta.url);
const CHESS_THUMBNAIL_URL = new URL('../../games-app/public/board.jpg', import.meta.url);

function chessUrl() {
  const base = String(process.env.GAMES_APP_URL || process.env.PUBLIC_BASE_URL || DEFAULT_GAMES_URL).trim().replace(/\/+$/, '');
  let parsed;
  try { parsed = new URL(base); } catch { throw new Error('رابط لعبة الشطرنج غير مضبوط.'); }
  if (parsed.protocol !== 'https:') throw new Error('رابط لعبة الشطرنج يجب أن يبدأ بـ HTTPS.');
  return parsed.origin + '/chess.html?source=whatsapp';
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

async function sendChessBoard(sock, groupJid, ownerJid, quoted) {
  if (!groupJid) throw new Error('المحادثة المستهدفة غير محددة.');
  const url = chessUrl();
  let groupName = '';
  if (groupJid.endsWith('@g.us')) {
    try { groupName = (await sock.groupMetadata(groupJid)).subject || ''; } catch {}
  }
  const mention = ownerJid ? '@' + String(ownerJid).split('@')[0].split(':')[0] : '';
  await sock.sendMessage(groupJid, {
    text: [
      '♟️ 『 SON BOT — الشطرنج 』',
      '━━━━━━━━━━━━━━━━━━',
      'تم إيقاف لوحة الشطرنج النصية القديمة.',
      'افتح لوحة الشطرنج HTML التفاعلية الجديدة والعب على نفس الجهاز.',
      mention ? '👑 طلب فتح اللوحة بواسطة ' + mention : '',
      '━━━━━━━━━━━━━━━━━━'
    ].filter(Boolean).join('\n'),
    footer: 'SON BOT • Chess',
    templateButtons: [{
      index: 1,
      urlButton: { displayText: '♟️ فتح لوحة الشطرنج', url }
    }],
    ...(ownerJid ? { mentions: [ownerJid] } : {})
  }, quoted ? { quoted } : {});
  return { groupName, gameUrl: url };
}

export async function sendChessAppFileFromTelegram(sock, groupJid, ownerJid) {
  if (!groupJid?.endsWith('@g.us')) throw new Error('الجروب الأساسي غير محدد.');
  return sendChessBoard(sock, groupJid, ownerJid);
}

export async function startChessFromTelegram(sock, groupJid, ownerJid) {
  if (!groupJid?.endsWith('@g.us')) throw new Error('الجروب الأساسي غير محدد.');
  return sendChessBoard(sock, groupJid, ownerJid);
}
