import { getDB, saveDB, getUser } from '../database/db.js';
import { isDeveloper, hasRankPermission } from '../utils/permissions.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks } from '../config/settings.js';

export async function rankCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = m.key.participant || jid;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.الرتب') {
    const db = getDB();
    let members = [];
    if (jid.endsWith('@g.us')) {
      try {
        const meta = await sock.groupMetadata(jid);
        members = (meta.participants || []).map(p => p.id || p.lid).filter(Boolean);
      } catch {}
    } else members = Object.keys(db.users || {});
    const mentions = [];
    const lines = ['🌌 ═══════════════════════', '        👑 قائمة جميع الرتب (1–50)', '🌌 ═══════════════════════', ''];
    for (let number = 50; number >= 1; number--) {
      const name = ranks[number] || 'رتبة غير مسماة';
      const holders = members.filter(id => {
        const user = db.users?.[id];
        return (isDeveloper(id) ? 50 : Number(user?.rank || 1)) === number;
      });
      const tags = holders.map(id => { mentions.push(id); return '@' + id.split('@')[0].split(':')[0]; });
      lines.push(`${name} — ${number}/50${tags.length ? ' | ' + tags.join('، ') : ''}`);
    }
    lines.push('', '🌌 ═══════════════════════');
    await sock.sendMessage(jid, { text: lines.join('\n'), mentions });
    return true;
  }


  if (cmd === '.رتبتي') {
    const user = getUser(sender);
    const developer = isDeveloper(sender);
    const rank = developer ? 50 : Math.max(1, Math.min(50, Number(user.rank) || 1));
    await sock.sendMessage(jid, { text: `🏅 بطاقة الرتبة\n👤 العضو: @${sender.split('@')[0]}\n👑 الرتبة: ${developer ? 'المطور' : (ranks[rank] || 'غير محددة')}\n🔢 المستوى: ${rank}/50\n⭐ نقاط الخبرة: ${Number(user.xp || 0)} XP\n💬 عدد الرسائل المسجلة: ${Number(user.xpMessageCount || 0)}`, mentions: [sender] });
    return true;
  }

  if (cmd === '.لقب' || cmd === '.لقبي') {
    const name = trimmed.slice(cmd.length).trim();
    if (!name) {
      await sock.sendMessage(jid, { text: '🏷️ اكتب لقبك الجديد: .لقبي اللقب' });
      return true;
    }
    const db = getDB();
    const user = getUser(sender);
    const normalizedName = name.slice(0, 30).trim().normalize('NFKC').toLocaleLowerCase('ar')
      .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
    const duplicate = Object.entries(db.users || {}).find(([id, other]) => {
      if (id === sender || !other?.nickname) return false;
      const existing = String(other.nickname).normalize('NFKC').toLocaleLowerCase('ar')
        .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      return existing === normalizedName;
    });
    if (duplicate) {
      await sock.sendMessage(jid, { text: '⛔ هذا اللقب مستخدم بالفعل. اختَر لقبًا مختلفًا.' });
      return true;
    }
    // الأعضاء الذين لديهم لقب مخصص بالفعل يعتبرون قد استخدموا التغيير المجاني سابقًا.
    const freeChangeUsed = user.nicknameChangeFreeUsed === true ||
      (user.nicknameChangeFreeUsed !== false && user.nickname && user.nickname !== 'عضو جديد');
    const cost = freeChangeUsed ? 50 : 0;
    if (cost && Number(user.wallet || 0) < cost) {
      await sock.sendMessage(jid, { text: '❌ تحتاج إلى 50 ج في المحفظة لتغيير لقبك مرة أخرى.' });
      return true;
    }
    if (cost) user.wallet = Number(user.wallet || 0) - cost;
    user.nickname = name.slice(0, 30).trim();
    user.nicknameChangeFreeUsed = true;
    db.users[sender] = user;
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `🏷️ تم تغيير لقبك بنجاح إلى: ${user.nickname}\n💰 تكلفة العملية: ${cost === 0 ? 'مجانًا (أول مرة)' : '50 ج'}${cost ? `\n💵 المتبقي في محفظتك: ${user.wallet} ج` : ''}`
    });
    return true;
  }

  if (cmd === '.ترقيه' || trimmed.startsWith('.ترقيه-')) {
    if (!hasRankPermission(sender)) {
      await sock.sendMessage(jid, { text: '⛔ صلاحية الترقية للرتب من 43 إلى 50 والمطورين فقط.' });
      return true;
    }
    let target = getTargetJid(m);
    let number = NaN;
    const hyphen = trimmed.match(/^\.ترقيه-(?:@[^-]+-)?(\d{1,2})$/);
    if (hyphen) number = Number(hyphen[1]);
    else {
      const tokens = trimmed.split(/\s+/).slice(1);
      const last = tokens[tokens.length - 1];
      if (/^\d{1,2}$/.test(last || '')) number = Number(last);
      if (!target && tokens.length > 1) target = getTargetJid(m);
    }
    if (!target && !Number.isInteger(number)) target = sender;
    if (!target) {
      await sock.sendMessage(jid, { text: '🏅 اعمل منشن أو رد على العضو، ثم اكتب: .ترقيه-20' });
      return true;
    }
    if (!Number.isInteger(number) || number < 1 || number > 50) {
      await sock.sendMessage(jid, { text: '❌ رقم الرتبة يجب أن يكون من 1 إلى 50. مثال: .ترقيه-@شخص-50' });
      return true;
    }
    if (isDeveloper(target)) {
      const db = getDB();
      const user = getUser(target);
      user.rank = 50;
      db.users[target] = user;
      saveDB(db);
      await sock.sendMessage(jid, { text: '👑 المطور رتبته ثابتة: الإمبراطور (50/50).', mentions: [target] });
      return true;
    }
    const db = getDB();
    const user = getUser(target);
    user.rank = number;
    db.users[target] = user;
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `🎉 تمت ترقية @${target.split('@')[0]}!\n👑 الرتبة: ${ranks[number]}\n🔢 رقم الرتبة: ${number}/50`,
      mentions: [target]
    });
    return true;
  }
  return false;
}
