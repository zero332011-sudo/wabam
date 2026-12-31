import { getDB, saveDB, getUser } from '../../database/db.js';
import { getMentioned } from '../../utils/helpers.js';
import { isDeveloper } from '../../utils/permissions.js';

export async function economyCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const parts = text.trim().split(/\s+/), cmd = parts[0];
  const user = getUser(sender);
  const infinite = isDeveloper(sender);
  if (cmd === '.بنك') {
    await sock.sendMessage(jid, { text: `🏦 الحساب المالي\n💵 المحفظة: ${infinite ? '∞' : user.wallet} ج\n🏦 البنك: ${infinite ? '∞' : user.bank} ج\n💰 الإجمالي: ${infinite ? '∞' : Number(user.wallet || 0) + Number(user.bank || 0)} ج` });
    return true;
  }
  if (cmd === '.تحويل' || text.trim().startsWith('.تحويل مبلغ-')) {
    const mentioned = getMentioned(m)[0];
    if (!mentioned) {
      await sock.sendMessage(jid, { text: '💸 اعمل منشن حقيقي للمستلم، ثم اكتب: .تحويل 40 @الشخص' }, { quoted: m });
      return true;
    }
    const originalRecipientJid = mentioned;
    let recipientJid = mentioned;
    if (recipientJid.endsWith('@lid')) {
      try { recipientJid = await sock.signalRepository?.lidMapping?.getPNForLID?.(recipientJid) || recipientJid; } catch {}
    }
    const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    const db = getDB();
    const findCanonical = value => {
      if (db.users?.[value]) return value;
      const number = digits(value);
      if (!number) return value;
      return Object.keys(db.users || {}).find(id =>
        /@(s\.whatsapp\.net|c\.us)$/i.test(id) && digits(id) === number
      ) || value;
    };
    const senderKey = findCanonical(sender);
    const targetKey = db.users?.[originalRecipientJid] ? originalRecipientJid : findCanonical(recipientJid);
    const amountText = text.replace(/@\d+/g, ' ');
    const amountMatch = amountText.match(/(?:^|\s)(\d{1,12})(?=\s|$)/) || amountText.match(/-(\d{1,12})/);
    const amount = Number(amountMatch?.[1]);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب مبلغًا صحيحًا. مثال: .تحويل 40 @الشخص' }, { quoted: m });
      return true;
    }
    if (targetKey === senderKey || (digits(targetKey) && digits(targetKey) === digits(senderKey))) {
      await sock.sendMessage(jid, { text: '⛔ لا يمكنك تحويل الأموال لنفسك.' }, { quoted: m });
      return true;
    }
    db.users[senderKey] ||= user;
    db.users[targetKey] ||= { jid: targetKey, whatsappNumber: digits(targetKey), nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
    if (!infinite && Number(db.users[senderKey].wallet || 0) < amount) {
      await sock.sendMessage(jid, { text: '❌ رصيد محفظتك غير كافٍ.\n💵 رصيدك: ' + Number(db.users[senderKey].wallet || 0) + ' ج\n💸 المطلوب: ' + amount + ' ج' }, { quoted: m });
      return true;
    }
    if (!infinite) db.users[senderKey].wallet = Number(db.users[senderKey].wallet || 0) - amount;
    db.users[targetKey].wallet = Number(db.users[targetKey].wallet || 0) + amount;
    db.transfers ||= [];
    db.transfers.push({ from: senderKey, to: targetKey, amount, at: Date.now() });
    const senderAccount = db.users[senderKey];
    const recipientAccount = db.users[targetKey];
    senderAccount.transactions = Array.isArray(senderAccount.transactions) ? senderAccount.transactions : [];
    recipientAccount.transactions = Array.isArray(recipientAccount.transactions) ? recipientAccount.transactions : [];
    senderAccount.transactions.push({ kind: 'تحويل صادر', amount, note: 'إلى ' + digits(targetKey), at: Date.now() });
    recipientAccount.transactions.push({ kind: 'تحويل وارد', amount, note: 'من ' + digits(senderKey), at: Date.now() });
    senderAccount.transactions = senderAccount.transactions.slice(-200);
    recipientAccount.transactions = recipientAccount.transactions.slice(-200);
    saveDB(db);
    await sock.sendMessage(jid, {
      text: '✅ تمت عملية التحويل بنجاح!\n👤 المستلم: @' + String(recipientJid).split('@')[0].split(':')[0] +
        '\n💸 المبلغ: ' + amount + ' ج\n💵 محفظتك المتبقية: ' + (infinite ? '∞' : db.users[senderKey].wallet) + ' ج',
      mentions: [recipientJid]
    }, { quoted: m });
    return true;
  }
  return false;
}
