import { getDB, saveDB, getUser } from '../database/db.js';
import { getMentioned } from '../utils/helpers.js';
import { isDeveloper } from '../utils/permissions.js';

export async function economyCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const parts = text.trim().split(/\s+/), cmd = parts[0];
  const user = getUser(sender);
  const infinite = isDeveloper(sender);
  if (cmd === '.محفظه' || cmd === '.محفظة') {
    await sock.sendMessage(jid, { text: `💵 محفظتك الحالية: ${infinite ? '∞' : user.wallet} ج\n🏦 رصيد البنك: ${infinite ? '∞' : user.bank} ج` });
    return true;
  }
  if (cmd === '.تحويل' || text.trim().startsWith('.تحويل مبلغ-')) {
    let mentionedTarget = getMentioned(m)[0];
    if (String(mentionedTarget || '').endsWith('@lid')) {
      try { mentionedTarget = await sock.signalRepository?.lidMapping?.getPNForLID?.(mentionedTarget) || mentionedTarget; } catch {}
    }
    const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    const db = getDB();
    const senderKey = db.users[sender] ? sender :
      (Object.keys(db.users || {}).find(id => /@(s\.whatsapp\.net|c\.us)$/i.test(id) && digits(id) && digits(id) === digits(sender)) || sender);
    const target = mentionedTarget ? (db.users[mentionedTarget] ? mentionedTarget : (Object.keys(db.users || {}).find(id => /@(s\\.whatsapp\\.net|c\\.us)$/i.test(id) && digits(id) && digits(id) === digits(mentionedTarget)) || mentionedTarget)) : null;
    const amountMatch = text.match(/(?:^|\s)(\d{1,12})(?=\s|$)/) || text.match(/-(\d{1,12})/);
    const amount = Number(amountMatch?.[1]);
    if (!target || !Number.isSafeInteger(amount) || amount <= 0) {
      await sock.sendMessage(jid, { text: '💸 الاستخدام: .تحويل مبلغ-@شخص (اكتب المبلغ مع المنشن).' });
      return true;
    }
    if (target === sender || (digits(target) && digits(target) === digits(sender))) {
      await sock.sendMessage(jid, { text: '⛔ لا يمكنك تحويل الأموال لنفسك.' });
      return true;
    }
    db.users[senderKey] ||= user;
    db.users[target] ||= { jid: target, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
    if (!infinite && db.users[senderKey].wallet < amount) {
      await sock.sendMessage(jid, { text: `❌ رصيد محفظتك غير كافٍ.\n💵 رصيدك: ${db.users[senderKey].wallet} ج\n💸 المطلوب: ${amount} ج` });
      return true;
    }
    if (!infinite) db.users[senderKey].wallet -= amount;
    db.users[target].wallet += amount;
    db.transfers ||= [];
    db.transfers.push({ from: sender, to: target, amount, at: Date.now() });
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `✅ تمت عملية التحويل بنجاح!\n👤 المستلم: @${target.split('@')[0]}\n💸 المبلغ: ${amount} ج\n💵 محفظتك المتبقية: ${infinite ? '∞' : db.users[senderKey].wallet} ج`,
      mentions: [target]
    });
    return true;
  }
  return false;
}
