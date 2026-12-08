import { getDB, saveDB } from '../database/db.js';
import { isOwner, isBotManager, isDeveloper } from '../utils/permissions.js';

export async function ownerTools(sock, m, text) {
  const jid = m.key.remoteJid, sender = m.key.participant || jid;
  const trimmed = text.trim();
  const renameCommand = trimmed.startsWith('.تغير اسم') ? '.تغير اسم' : '.تعديل اسم';
  const rename = trimmed === renameCommand || trimmed.startsWith(renameCommand + ' ');
  if (rename) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تغيير اسم البوت للمطور الأساسي فقط.' });
      return true;
    }
    const name = trimmed.slice(renameCommand.length).trim();
    if (!name) {
      await sock.sendMessage(jid, { text: '✏️ اكتب الاسم الجديد: .تغير اسم WABAM الجديد' });
      return true;
    }
    const db = getDB(); db.botName = name.slice(0, 40); saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تغيير اسم البوت إلى: ' + db.botName });
    return true;
  }
  const commands = ['.اضافه ايموجي', '.حذف ايموجي', '.اضافه كلمه', '.حذف كلمه'];
  const cmd = commands.find(x => trimmed.startsWith(x));
  if (!cmd) return false;
  if (!isBotManager(sender)) {
    await sock.sendMessage(jid, { text: '⛔ الصلاحية للرتب من 43 إلى 50 والمطورين فقط.' });
    return true;
  }
  const db = getDB(), ctx = m.message?.extendedTextMessage?.contextInfo, val = trimmed.slice(cmd.length).trim();
  if (cmd.includes('كلمه')) {
    if (!val) {
      await sock.sendMessage(jid, { text: '🚫 اكتب الكلمة بعد الأمر.' });
      return true;
    }
    db.blockedWords ||= [];
    const word = val.toLowerCase();
    if (cmd.startsWith('.اضافه')) {
      if (!db.blockedWords.includes(word)) db.blockedWords.push(word);
    } else db.blockedWords = db.blockedWords.filter(x => x !== word);
  } else {
    if (!val) {
      await sock.sendMessage(jid, { text: '😀 اكتب الإيموجي بعد الأمر.' });
      return true;
    }
    db.blockedEmojis ||= [];
    if (cmd.startsWith('.اضافه')) {
      if (!db.blockedEmojis.includes(val)) db.blockedEmojis.push(val);
    } else db.blockedEmojis = db.blockedEmojis.filter(x => x !== val);
  }
  saveDB(db);
  await sock.sendMessage(jid, { text: '✅ تم تحديث قائمة المحظورات.' });
  return true;
}
