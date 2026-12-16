import { getDB, saveDB } from '../database/db.js';
import { isOwner, isBotManager, isDeveloper } from '../utils/permissions.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';

export async function ownerTools(sock, m, text) {
  const jid = m.key.remoteJid, sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const trimmed = text.trim();
  const renameCommand = ['.اسم البوت', '.تغير اسم', '.تعديل اسم'].find(command =>
    trimmed === command || trimmed.startsWith(command + ' ')
  );
  const rename = Boolean(renameCommand);
  if (rename) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تغيير اسم البوت للمطور الأساسي فقط.' });
      return true;
    }
    const name = trimmed.slice(renameCommand.length).trim();
    if (!name) {
      await sock.sendMessage(jid, { text: '✏️ اكتب الاسم الجديد: .اسم البوت WABAM الجديد' });
      return true;
    }
    const db = getDB(); db.botName = name.slice(0, 40); saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تغيير اسم البوت إلى: ' + db.botName });
    return true;
  }
  if (trimmed === '.معلومات المطور') {
    const db = getDB();
    const profile = db.developerProfile || {};
    await sock.sendMessage(jid, {
      text: '🌀 معلومات المطور\n👤 الاسم: ' + (profile.name || 'لم يتم ضبطه بعد') +
        '\n🎂 السن: ' + (profile.age || 'غير محدد') +
        '\n🏷️ اللقب: ' + (profile.nickname || 'يُسجل باستخدام .لقبي اللقب')
    });
    return true;
  }
  if (trimmed === '.تعديل المطور' || trimmed.startsWith('.تعديل المطور ')) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعديل معلومات المطور للمطور المعتمد فقط.' });
      return true;
    }
    const value = trimmed.slice('.تعديل المطور'.length).trim();
    const [name, ageText] = value.split('|').map(part => part.trim());
    const age = Number(ageText);
    if (!name || !Number.isInteger(age) || age < 13 || age > 99) {
      await sock.sendMessage(jid, { text: '✏️ الصيغة: .تعديل المطور الاسم الكامل | السن\nمثال: .تعديل المطور اسمك الكامل | 15' });
      return true;
    }
    const db = getDB();
    db.developerProfile = { ...(db.developerProfile || {}), name: name.slice(0, 80), age, updatedAt: Date.now() };
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تحديث معلومات المطور. استخدم .معلومات المطور لمراجعتها.' });
    return true;
  }
  if (trimmed === '.رابط الموقع') {
    await sock.sendMessage(jid, { text: '🌐 موقع SON Malek\\nhttps://son.fadehost.app' }, { quoted: m });
    return true;
  }
  if (trimmed === '.تغير الرقم' || trimmed.startsWith('.تغير الرقم ')) {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ الأمر متاح للمطور أو لمشرفي الجروب.' }, { quoted: m });
      return true;
    }
    const value = trimmed.slice('.تغير الرقم'.length).trim();
    const [rawNumber, ...messageParts] = value.split('|');
    const number = String(rawNumber || '').replace(/\\D/g, '');
    if (number.length < 8 || number.length > 15) {
      const db = getDB();
      await sock.sendMessage(jid, { text: '📞 الرقم الحالي: ' + (db.developerContactNumber || process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || 'غير مضبوط') + '\\nالاستخدام: .تغير الرقم الرقم الدولي | رسالة تظهر بجانبه' }, { quoted: m });
      return true;
    }
    const db = getDB();
    db.developerContactNumber = number;
    db.developerContactMessage = messageParts.join('|').trim().slice(0, 160) || 'تواصل مع المطور';
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تحديث رقم التواصل ورسالته.\\n📞 +' + number + '\\n📝 ' + db.developerContactMessage }, { quoted: m });
    return true;
  }
  if (trimmed === '.دول') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ عرض إحصائيات الدول متاح للمطور أو لمشرفي الجروب.' }, { quoted: m });
      return true;
    }
    const db = getDB();
    const countryNames = ['مصر','السعودية','الإمارات','الكويت','قطر','البحرين','عُمان','اليمن','العراق','الأردن','فلسطين','لبنان','سوريا','ليبيا','تونس','الجزائر','المغرب','موريتانيا','السودان','الصومال','جيبوتي','جزر القمر'];
    const counts = new Map(countryNames.map(name => [name, 0]));
    const prefixes = [['20','مصر'],['966','السعودية'],['971','الإمارات'],['965','الكويت'],['974','قطر'],['973','البحرين'],['968','عُمان'],['967','اليمن'],['964','العراق'],['962','الأردن'],['970','فلسطين'],['961','لبنان'],['963','سوريا'],['218','ليبيا'],['216','تونس'],['213','الجزائر'],['212','المغرب'],['222','موريتانيا'],['249','السودان'],['252','الصومال'],['253','جيبوتي'],['269','جزر القمر']];
    for (const [id, user] of Object.entries(db.users || {})) {
      let country = user?.timezoneCountryName || '';
      if (!counts.has(country)) {
        const phone = String(user?.whatsappNumber || id.split('@')[0]).replace(/\\D/g, '');
        const prefix = prefixes.find(([code]) => phone.startsWith(code));
        country = prefix?.[1] || '';
      }
      if (counts.has(country)) counts.set(country, counts.get(country) + 1);
    }
    const lines = [...counts].map(([name, count]) => '🌍 ' + name + ': ' + count).join('\\n');
    await sock.sendMessage(jid, { text: '🌐 إحصائيات المستخدمين حسب الدولة\\n\\n' + lines + '\\n\\n👥 الإجمالي: ' + Object.keys(db.users || {}).length }, { quoted: m });
    return true;
  }
  if (trimmed === '.جروبات') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ عرض الجروبات متاح للمطور أو لمشرفي الجروب.' }, { quoted: m });
      return true;
    }
    try {
      const groups = await sock.groupFetchAllParticipating();
      const entries = Object.entries(groups || {}).filter(([id]) => id.endsWith('@g.us'));
      const lines = [];
      for (const [id, group] of entries) {
        let link = '';
        try { link = 'https://chat.whatsapp.com/' + await sock.groupInviteCode(id); } catch {}
        lines.push('📌 ' + String(group.subject || id).slice(0, 90) + (link ? '\\n🔗 ' + link : '\\n🔒 رابط الدعوة غير متاح'));
      }
      await sock.sendMessage(jid, { text: '👥 الجروبات المرتبطة برقم البوت الحالي (' + entries.length + ')\\n\\n' + (lines.join('\\n\\n') || 'لا توجد جروبات.') + '\\n\\nملاحظة: القائمة تخص الرقم المتصل حاليًا.' }, { quoted: m });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر جلب الجروبات: ' + String(error?.message || error).slice(0, 160) }, { quoted: m });
    }
    return true;
  }
  const commands = ['.اضافه ايموجي', '.حذف ايموجي', '.اضافه كلمه', '.حذف كلمه'];
  const cmd = commands.find(x => trimmed.startsWith(x));
  if (!cmd) return false;
  if (!(await canUseDeveloperTools(sock, m, sender))) {
    await sock.sendMessage(jid, { text: '⛔ هذه الأداة للمطورين المعتمدين فقط.' });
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
