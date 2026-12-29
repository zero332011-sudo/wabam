import { getDB, saveDB } from '../../database/db.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isOwner, isBotManager, isDeveloper } from '../../utils/permissions.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';
import { publicSiteUrl } from '../../../src/public-url.js';

export async function ownerTools(sock, m, text) {
  const jid = m.key.remoteJid, sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const trimmed = text.trim();
  const renameCommand = ['.تغير الاسم', '.اسم البوت', '.تغير اسم', '.تعديل اسم'].find(command =>
    trimmed === command || trimmed.startsWith(command + ' ')
  );
  const rename = Boolean(renameCommand);
  if (rename) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تغيير اسم البوت للمالك والمطورين المعتمدين فقط.' });
      return true;
    }
    const name = trimmed.slice(renameCommand.length).trim();
    if (!name) {
      await sock.sendMessage(jid, { text: '✏️ اكتب الاسم الجديد: .تغير الاسم WABAM الجديد' });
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
  const editDeveloperCommand = ['.تعديل بيانات', '.تعديل المطور'].find(command => trimmed === command || trimmed.startsWith(command + ' '));
  if (editDeveloperCommand) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعديل معلومات المطور للمالك والمطورين المعتمدين فقط.' });
      return true;
    }
    const value = trimmed.slice(editDeveloperCommand.length).trim();
    const [name, ageText] = value.split('|').map(part => part.trim());
    const age = Number(ageText);
    if (!name || !Number.isInteger(age) || age < 13 || age > 99) {
      await sock.sendMessage(jid, { text: '✏️ الصيغة: .تعديل بيانات الاسم الكامل | السن\nمثال: .تعديل بيانات اسمك الكامل | 15' });
      return true;
    }
    const db = getDB();
    db.developerProfile = { ...(db.developerProfile || {}), name: name.slice(0, 80), age, updatedAt: Date.now() };
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تحديث معلومات المطور. استخدم .معلومات المطور لمراجعتها.' });
    return true;
  }
  if (trimmed === '.رابط الموقع') {
    await sock.sendMessage(jid, { text: '🌐 موقع SON MALEK\n' + publicSiteUrl() }, { quoted: m });
    return true;
  }
  if (trimmed === '.تغير الرقم' || trimmed.startsWith('.تغير الرقم ')) {
    if (!isDeveloper(sender) || !jid.endsWith('@s.whatsapp.net')) {
      await sock.sendMessage(jid, { text: '⛔ تغيير رقم التواصل متاح للمالك والمطورين المعتمدين في الخاص فقط.' }, { quoted: m });
      return true;
    }
    const value = trimmed.slice('.تغير الرقم'.length).trim();
    const [rawNumber, ...messageParts] = value.split('|');
    const number = String(rawNumber || '').replace(/\D/g, '');
    if (number.length < 8 || number.length > 15) {
      const db = getDB();
      await sock.sendMessage(jid, { text: '📞 الرقم الحالي: ' + (db.developerContactNumber || process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || 'غير مضبوط') + '\nالاستخدام: .تغير الرقم الرقم الدولي | رسالة تظهر بجانبه' }, { quoted: m });
      return true;
    }
    const db = getDB();
    db.developerContactNumber = number;
    db.developerContactMessage = messageParts.join('|').trim().slice(0, 160) || 'تواصل مع المطور';
    saveDB(db);
    try {
      const directory = path.join(process.env.SHARED_DATA_DIR || path.resolve(process.env.DATA_DIR || '.', '..', 'shared'));
      await fs.mkdir(directory, { recursive: true });
      const file = path.join(directory, 'developer-contact.json');
      const temp = file + '.tmp';
      await fs.writeFile(temp, JSON.stringify({ number, message: db.developerContactMessage, updatedAt: Date.now() }), { mode: 0o600 });
      await fs.rename(temp, file);
    } catch (error) {
      console.warn('Shared developer contact update failed:', error?.message || error);
    }
    await sock.sendMessage(jid, { text: '✅ تم تحديث رقم التواصل ورسالته.\n📞 +' + number + '\n📝 ' + db.developerContactMessage }, { quoted: m });
    return true;
  }
  if (trimmed === '.دول') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ عرض إحصائيات الدول متاح للمطور أو لمشرفي الجروب.' }, { quoted: m });
      return true;
    }
    const countryNames = ['مصر','السعودية','الإمارات','الكويت','قطر','البحرين','عُمان','اليمن','العراق','الأردن','فلسطين','لبنان','سوريا','ليبيا','تونس','الجزائر','المغرب','موريتانيا','السودان','الصومال','جيبوتي','جزر القمر'];
    const counts = new Map(countryNames.map(name => [name, 0]));
    const prefixes = [['20','مصر'],['966','السعودية'],['971','الإمارات'],['965','الكويت'],['974','قطر'],['973','البحرين'],['968','عُمان'],['967','اليمن'],['964','العراق'],['962','الأردن'],['970','فلسطين'],['961','لبنان'],['963','سوريا'],['218','ليبيا'],['216','تونس'],['213','الجزائر'],['212','المغرب'],['222','موريتانيا'],['249','السودان'],['252','الصومال'],['253','جيبوتي'],['269','جزر القمر']];
    const accounts = new Map();
    const instanceRoot = path.join(process.env.DATA_DIR || '.', 'instances');
    try {
      for (const instance of await fs.readdir(instanceRoot, { withFileTypes: true })) {
        if (!instance.isDirectory()) continue;
        const file = path.join(instanceRoot, instance.name, 'database', 'data.json');
        try {
          const snapshot = JSON.parse(await fs.readFile(file, 'utf8'));
          for (const [id, user] of Object.entries(snapshot.users || {})) {
            const phone = String(user?.whatsappNumber || id.split('@')[0]).replace(/\D/g, '');
            const key = phone || (instance.name + ':' + id);
            if (!accounts.has(key)) accounts.set(key, user || {});
          }
        } catch {}
      }
    } catch {}
    if (!accounts.size) {
      const db = getDB();
      for (const [id, user] of Object.entries(db.users || {})) accounts.set(String(user?.whatsappNumber || id).replace(/\D/g, '') || id, user || {});
    }
    for (const [phone, user] of accounts) {
      let country = user?.timezoneCountryName || '';
      if (!counts.has(country)) {
        const number = String(user?.whatsappNumber || phone).replace(/\D/g, '');
        const prefix = prefixes.find(([code]) => number.startsWith(code));
        country = prefix?.[1] || '';
      }
      if (counts.has(country)) counts.set(country, counts.get(country) + 1);
    }
    const lines = [...counts].map(([name, count]) => '🌍 ' + name + ': ' + count).join('\n');
    await sock.sendMessage(jid, { text: '🌐 إحصائيات المستخدمين في كل أرقام البوت\n\n' + lines + '\n\n👥 إجمالي الحسابات المميزة: ' + accounts.size }, { quoted: m });
    return true;
  }
  if (trimmed === '.جروبات') {
    if (!isDeveloper(sender) || !jid.endsWith('@s.whatsapp.net')) {
      await sock.sendMessage(jid, { text: '⛔ عرض روابط الجروبات متاح للمالك والمطورين المعتمدين في الخاص فقط.' }, { quoted: m });
      return true;
    }
    try {
      const directory = String(process.env.GROUP_DIRECTORY_DIR || '').trim();
      const groupsById = new Map();
      if (directory) {
        try {
          for (const fileName of await fs.readdir(directory)) {
            if (!fileName.endsWith('.json')) continue;
            try {
              const snapshot = JSON.parse(await fs.readFile(path.join(directory, fileName), 'utf8'));
              for (const group of snapshot.groups || []) {
                if (!group?.id) continue;
                const existing = groupsById.get(group.id) || { ...group, numbers: [] };
                if (snapshot.number && !existing.numbers.includes(snapshot.number)) existing.numbers.push(snapshot.number);
                if (!existing.inviteUrl && group.inviteUrl) existing.inviteUrl = group.inviteUrl;
                groupsById.set(group.id, existing);
              }
            } catch {}
          }
        } catch {}
      }
      if (!groupsById.size) {
        const groups = await sock.groupFetchAllParticipating();
        for (const [id, group] of Object.entries(groups || {})) {
          if (!id.endsWith('@g.us')) continue;
          let inviteUrl = '';
          try { inviteUrl = 'https://chat.whatsapp.com/' + await sock.groupInviteCode(id); } catch {}
          groupsById.set(id, { id, name: group.subject || id, inviteUrl, numbers: [String(process.env.INSTANCE_NUMBER || '')] });
        }
      }
      const entries = [...groupsById.values()].sort((a,b) => String(a.name).localeCompare(String(b.name), 'ar'));
      const lines = entries.map(group =>
        '📌 ' + String(group.name || group.id).slice(0, 90) +
        '\n📱 الأرقام: ' + (group.numbers?.filter(Boolean).map(number => '+' + number).join('، ') || 'غير محدد') +
        (group.inviteUrl ? '\n🔗 ' + group.inviteUrl : '\n🔒 رابط الدعوة غير متاح')
      );
      await sock.sendMessage(jid, { text: '👥 جميع الجروبات المحفوظة من أرقام البوت (' + entries.length + ')\n\n' + (lines.join('\n\n') || 'لا توجد جروبات محفوظة.') }, { quoted: m });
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
