export function getText(message) {
  let content = message?.message || {};
  // Baileys may wrap group text in several layers (ephemeral/view-once/edited).
  // Unwrap recursively so the command router sees the same text in groups and private chats.
  for (let depth = 0; depth < 8; depth++) {
    const nested = content.ephemeralMessage?.message ||
      content.viewOnceMessage?.message ||
      content.viewOnceMessageV2?.message ||
      content.viewOnceMessageV2Extension?.message ||
      content.documentWithCaptionMessage?.message ||
      content.editedMessage?.message ||
      content.deviceSentMessage?.message;
    if (!nested || nested === content) break;
    content = nested;
  }
  const nativeParams = content.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson || '';
  let nativeId = '';
  try {
    const parsed = JSON.parse(nativeParams);
    nativeId = String(parsed.id || parsed.row_id || parsed.selectedId || '');
  } catch {}
  return String(
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    content.buttonsResponseMessage?.selectedButtonId ||
    content.templateButtonReplyMessage?.selectedId ||
    content.listResponseMessage?.singleSelectReply?.selectedRowId ||
    nativeId ||
    content.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ||
    ''
  ).trim();
}
export const getSender = m => m.key.participant || m.key.remoteJid;
export function getMentioned(m) {
  const message = m.message || {};
  const context = message.extendedTextMessage?.contextInfo ||
    message.imageMessage?.contextInfo || message.videoMessage?.contextInfo ||
    message.documentMessage?.contextInfo || {};
  return context.mentionedJid || [];
}
export function getRepliedJid(m) {
  const message = m.message || {};
  const ctx = message.extendedTextMessage?.contextInfo ||
    message.imageMessage?.contextInfo || message.videoMessage?.contextInfo ||
    message.documentMessage?.contextInfo || {};
  return ctx.participantPn || ctx.participantAlt || ctx.participant || null;
}
export function getTargetJid(m) { return getMentioned(m)[0] || getRepliedJid(m) || null; }
export function normalizeAnswer(s) {
  return String(s || '').normalize('NFKC').toLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]/gu, '');
}
export function normalizeNumber(s) { return String(s||'').replace(/\D/g,''); }
export function jidNumber(jid) { return String(jid||'').split('@')[0].split(':')[0].replace(/\D/g,''); }
