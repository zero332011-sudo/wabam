import { getDB, saveDB, getUser } from '../database/db.js';
import { isDeveloper, hasRankPermission } from '../utils/permissions.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks } from '../config/settings.js';

export async function rankCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = m.key.participant || jid;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.الرتب') {
    const descendingRanks = [[50,"👑","الإمبراطور"],[49,"🛡️","نائب الإمبراطور"],[48,"👑","الملك"],[47,"🛡️","نائب الملك"],[46,"🤴","الأمير"],[45,"🛡️","نائب الأمير"],[44,"⚔️","القائد الأعلى"],[43,"🎖️","القائد"],[42,"🗡️","القائد الميداني"],[41,"🛡️","نائب القائد"],[40,"💎","الحاكم"],[39,"🏛️","الوزير"],[38,"📜","المستشار"],[37,"⚖️","القاضي"],[36,"🗝️","أمين السر"],[35,"💰","أمين الخزينة"],[34,"🛡️","حارس القصر"],[33,"🏹","قائد الحرس"],[32,"⚔️","فارس"],[31,"🗡️","فارس مساعد"],[30,"🌟","الأسطورة"],[29,"⚡","البطل"],[28,"🦁","المحارب الأسطوري"],[27,"🐉","المحارب"],[26,"🔥","المقاتل"],[25,"💪","المقاتل المبتدئ"],[24,"🛡️","الجندي الأول"],[23,"⚔️","الجندي"],[22,"🏹","الرامي"],[21,"🪓","المهاجم"],[20,"🎯","القناص"],[19,"🧠","الاستراتيجي"],[18,"📚","الحكيم"],[17,"✍️","الكاتب"],[16,"🎨","الفنان"],[15,"🎵","الموسيقي"],[14,"🎮","اللاعب"],[13,"🏃","العدّاء"],[12,"🧗","المتسلق"],[11,"🏊","السباح"],[10,"🌱","المتدرب"],[9,"🌿","المبتدئ"],[8,"🍃","المتعلم"],[7,"🌸","الصاعد"],[6,"🌼","الواعد"],[5,"🌻","النشيط"],[4,"🍀","المحظوظ"],[3,"⭐","النجمة"],[2,"✨","الوميض"],[1,"🌑","البداية"]];
    const lines = [
      '🌌 ═══════════════════════',
      '        👑 قائمة الرتب 👑',
      '        50 رتبة — نظام النائب',
      '🌌 ═══════════════════════',
      ''
    ];
    for (const [number, emoji, name] of descendingRanks) {
      lines.push(`${emoji} ${number} — ${name}`);
      if (number % 10 === 1 && number !== 1) lines.push('');
    }
    lines.push('🌌 ═══════════════════════');
    await sock.sendMessage(jid, { text: lines.join('\\n') });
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
    // الأعضاء الذين لديهم لقب مخصص بالفعل يعتبرون قد استخدموا التغيير المجاني سابقًا.
    const freeChangeUsed = user.nicknameChangeFreeUsed === true ||
      (user.nicknameChangeFreeUsed !== false && user.nickname && user.nickname !== 'عضو جديد');
    const cost = freeChangeUsed ? 50 : 0;
    if (cost && Number(user.wallet || 0) < cost) {
      await sock.sendMessage(jid, { text: '❌ تحتاج إلى 50 ج في المحفظة لتغيير لقبك مرة أخرى.' });
      return true;
    }
    if (cost) user.wallet = Number(user.wallet || 0) - cost;
    user.nickname = name.slice(0, 30);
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
      await sock.sendMessage(jid, { text: '⛔ صلاحية الترقية للرتب من 17 إلى 20 والمطورين فقط.' });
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
    if (!Number.isInteger(number) || number < 0 || number > 50) {
      await sock.sendMessage(jid, { text: '❌ رقم الرتبة يجب أن يكون من 1 إلى 50. مثال: .ترقيه-@شخص-20' });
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
      text: number === 0
        ? `🔰 تمت إزالة رتبة @${target.split('@')[0]} وإعادته إلى رتبة البداية.`
        : `🎉 تمت ترقية @${target.split('@')[0]}!\n👑 الرتبة: ${ranks[number]}\n🔢 رقم الرتبة: ${number}/50`,
      mentions: [target]
    });
    return true;
  }
  return false;
}
