import { isDeveloper } from './permissions.js';

export async function isGroupAdmin(sock, jid, sender) {
  if (!jid?.endsWith('@g.us')) return false;
  try {
    const metadata = await sock.groupMetadata(jid);
    const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\\D/g, '');
    const senderDigits = digits(sender);
    const member = (metadata.participants || []).find(item =>
      [item.id, item.phoneNumber, item.lid].filter(Boolean).some(id =>
        id === sender || (senderDigits && digits(id) === senderDigits)
      )
    );
    return ['admin', 'superadmin'].includes(member?.admin);
  } catch (error) {
    console.warn('Group admin check failed:', error?.message || error);
    return false;
  }
}

export async function canUseDeveloperTools(sock, message, sender) {
  return isDeveloper(sender) || await isGroupAdmin(sock, message?.key?.remoteJid, sender);
}
