import { isDeveloper } from './permissions.js';

export async function isGroupAdmin(sock, jid, sender, aliases = []) {
  if (!jid?.endsWith('@g.us') || typeof sock.groupMetadata !== 'function') return false;
  try {
    const metadata = await sock.groupMetadata(jid);
    const normalize = value => {
      const raw = String(value || '').trim();
      if (!raw) return '';
      if (!raw.includes('@')) return raw.replace(/\D/g, '');
      const [local, domain] = raw.split('@');
      return local.split(':')[0].replace(/\D/g, '') + '@' + String(domain || '').toLowerCase();
    };
    const identities = new Set([sender, ...aliases].filter(Boolean).map(normalize));
    const numbers = new Set([...identities].map(value => value.split('@')[0].replace(/\D/g, '')).filter(Boolean));
    const member = (metadata.participants || []).find(item => {
      const ids = [item.id, item.phoneNumber, item.lid, item.jid, item.pn]
        .filter(Boolean).map(normalize);
      return ids.some(id => identities.has(id) || numbers.has(id.split('@')[0].replace(/\D/g, '')));
    });
    return member?.admin === 'admin' || member?.admin === 'superadmin' || member?.isAdmin === true || member?.isSuperAdmin === true;
  } catch (error) {
    console.warn('Group admin check failed:', error?.message || error);
    return false;
  }
}
export async function isBotGroupAdmin(sock, jid) {
  const identities = [sock?.user?.id, sock?.user?.lid, sock?.user?.phoneNumber].filter(Boolean);
  if (!identities.length) return false;
  return isGroupAdmin(sock, jid, identities[0], identities.slice(1));
}

export async function canUseDeveloperTools(sock, message, sender) {
  const key = message?.key || {};
  const aliases = [key.participant, key.participantAlt, key.participantPn, key.senderPn, key.senderLid, key.remoteJidAlt];
  return isDeveloper(sender) || await isGroupAdmin(sock, key.remoteJid, sender, aliases);
}
