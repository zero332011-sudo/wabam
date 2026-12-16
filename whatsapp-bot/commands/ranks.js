import { getDB, saveDB, getUser } from '../database/db.js';
import { isDeveloper, hasRankPermission } from '../utils/permissions.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks } from '../config/settings.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { cacheIncomingMedia } from '../system/media.js';
import { sendProfile } from '../system/profile.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';

const RECEPTION_LETTERS = ['أ','ب','ت','ث','ج','ح','خ','د','ذ','ر','ز','س','ش','ص','ض','ط','ظ','ع','غ','ف','ق','ك','ل','م','ن','ه','و','ي'];

function nicknameInitial(value) {
  const first = String(value || '').trim().normalize('NFKC').replace(/[ًٌٍَُِّْـ]/g, '').charAt(0);
  if (!first) return 'أ';
  if ('اأإآ'.includes(first)) return 'أ';
  return RECEPTION_LETTERS.includes(first) ? first : 'أ';
}

function buildReceptionDescription(slots, primaryLink) {
  const list = RECEPTION_LETTERS.map(letter => {
    const entries = Array.isArray(slots[letter]) && slots[letter].length ? slots[letter] : [''];
    return letter + entries.map(name => '『' + name + '』').join('');
  }).join(' | ');
  const header = '⋆⸙﷽⸙⋆\nأهلاً بكم في استقبال 𝕬𝖓𝖎𝖒𝖊 𝕶𝖓𝖎𝖓𝖌𝖉𝖔𝖒 ♠\n① ممنوع الأرقام الوهمية. ② منشن مشرفًا عند الدخول.\n③ اختر لقبًا غير محجوز. ④ ممنوع حجز لقب غيرك.\n';
  const footer = '\nرابط الجروب الأساسي: ' + (primaryLink || 'يُطلب من الإدارة') + '\n〘مع تحيات إدارة Anime Kingdom — الاستقبال〙';
  const description = header + list + footer;
  if (description.length > 512) {
    throw new Error('RECEPTION_DESCRIPTION_LIMIT:' + description.length);
  }
  return description;
}

async function syncReceptionNickname(sock, db, nickname, previousNickname = '') {
  const receptionId = db.communityGroups?.welcome?.id;
  if (!receptionId) return { updated: false, reason: 'missing-reception' };

  const reception = db.communityGroups.welcome;
  reception.nicknameSlots ||= Object.fromEntries(RECEPTION_LETTERS.map(letter => [letter, ['']]));
  for (const letter of RECEPTION_LETTERS) {
    const values = Array.isArray(reception.nicknameSlots[letter]) ? reception.nicknameSlots[letter] : [''];
    reception.nicknameSlots[letter] = values.length ? values : [''];
  }

  if (previousNickname) {
    for (const letter of RECEPTION_LETTERS) {
      reception.nicknameSlots[letter] = reception.nicknameSlots[letter].map(value => value === previousNickname ? '' : value);
    }
  }

  const letter = nicknameInitial(nickname);
  const slots = reception.nicknameSlots[letter];
  const emptyIndex = slots.findIndex(value => !String(value || '').trim());
  if (emptyIndex >= 0) slots[emptyIndex] = nickname;
  else slots.push(nickname, '');

  let primaryLink = db.communityGroups?.primary?.link || '';
  if (!primaryLink && db.communityGroups?.primary?.id) {
    try { primaryLink = 'https://chat.whatsapp.com/' + await sock.groupInviteCode(db.communityGroups.primary.id); } catch {}
  }

  try {
    const description = buildReceptionDescription(reception.nicknameSlots, primaryLink);
    await sock.groupUpdateDescription(receptionId, description);
    reception.descriptionUpdatedAt = Date.now();
    reception.descriptionSyncError = '';
    saveDB(db);
    return { updated: true };
  } catch (error) {
    reception.descriptionSyncError = error?.message || String(error);
    saveDB(db);
    console.warn('Reception nickname description update failed:', error?.message || error);
    return { updated: false, reason: error?.message || 'update-failed' };
  }
}

export async function rankCommand(sock, m, text) {
  const jid = m.key.remoteJid, sender = jid.endsWith('@g.us') ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid) : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.رتب' || cmd === '.الرتب') {
    const db = getDB();
    let members = [];
    if (jid.endsWith('@g.us')) {
      try {
        const meta = await sock.groupMetadata(jid);
        members = (meta.participants || []).map(p => ({
          mentionJid: p.id || p.lid || p.phoneNumber,
          aliases: [p.id, p.lid, p.phoneNumber].filter(Boolean).map(value =>
            String(value).includes('@') ? String(value) : String(value) + '@s.whatsapp.net'
          )
        })).filter(member => member.mentionJid);
      } catch {}
    } else {
      members = Object.keys(db.users || {}).map(id => ({ mentionJid: id, aliases: [id] }));
    }
    const mentions = [];
    const lines = ['🌀 ═══════════════════════', '        👑 جميع الرتب', '        رقم الإمبراطور: 0', '🌀 ═══════════════════════', ''];
    for (let number = 50; number >= 1; number--) {
      const holders = members.filter(member => {
        const entry = Object.entries(db.users || {}).find(([id]) =>
          member.aliases.includes(id) || member.aliases.some(alias =>
            alias.split('@')[0].split(':')[0].replace(/\D/g, '') === id.split('@')[0].split(':')[0].replace(/\D/g, '')
          )
        );
        const identity = entry?.[0] || member.mentionJid;
        const user = entry?.[1];
        return (isDeveloper(identity) ? 50 : Number(user?.rank || 1)) === number;
      });
      const tags = holders.map(member => {
        mentions.push(member.mentionJid);
        return '@' + String(member.mentionJid).split('@')[0].split(':')[0];
      });
      const displayNumber = number === 50 ? 0 : number;
      lines.push((ranks[number] || 'رتبة غير مسماة') + ' — ' + displayNumber + (tags.length ? ' | ' + tags.join('، ') : ''));
    }
    lines.push('', '🌀 ═══════════════════════');
    await sock.sendMessage(jid, { text: lines.join('\n'), mentions: [...new Set(mentions)] });
    return true;
  }

  if (cmd === '.رتبتي') {
    const user = getUser(sender);
    const developer = isDeveloper(sender);
    const rank = developer ? 50 : Math.max(1, Math.min(50, Number(user.rank) || 1));
    await sock.sendMessage(jid, { text: `🏅 بطاقة الرتبة\n👤 العضو: @${sender.split('@')[0]}\n👑 الرتبة: ${developer ? 'المطور' : (ranks[rank] || 'غير محددة')}\n🔢 رقم الرتبة: ${developer ? 0 : rank}\n⭐ نقاط الخبرة: ${developer ? '∞' : Number(user.xp || 0)} XP\n💬 عدد الرسائل المسجلة: ${Number(user.xpMessageCount || 0)}`, mentions: [sender] });
    return true;
  }

  if (cmd === '.بروفايل') {
    await sendProfile(sock, m, getTargetJid(m) || sender);
    return true;
  }

  if (trimmed.startsWith('.تعديل بروفايل')) {
    const context = m.message?.extendedTextMessage?.contextInfo ||
      m.message?.imageMessage?.contextInfo ||
      m.message?.documentMessage?.contextInfo || {};
    let mediaKey = null;
    if (m.message?.imageMessage) {
      await cacheIncomingMedia(sock, m);
      mediaKey = String(jid) + ':' + String(m.key.id);
    } else if (context.stanzaId && context.quotedMessage?.imageMessage) {
      mediaKey = String(jid) + ':' + String(context.stanzaId);
    }
    const cached = mediaKey ? getDB().mediaCache?.[mediaKey] : null;
    if (!cached?.filePath || cached.kind !== 'image') {
      await sock.sendMessage(jid, {
        text: '🖼️ لتغيير صورة بروفايلك، أرسل .تعديل بروفايل مع صورة، أو رد على صورة بالأمر نفسه.',
        mentions: [sender]
      }, { quoted: m });
      return true;
    }
    try {
      const profileDir = path.resolve(process.env.PROFILE_DIR || path.join(process.env.DATA_DIR || '.', 'profiles'));
      await fs.mkdir(profileDir, { recursive: true });
      const ext = path.extname(cached.filePath) || '.jpg';
      const fileName = createHash('sha256').update(String(sender)).digest('hex') + ext;
      const destination = path.join(profileDir, fileName);
      await fs.copyFile(cached.filePath, destination);
      const user = getUser(sender);
      const previous = user.profilePhotoPath;
      user.profilePhotoPath = destination;
      user.profilePhotoUpdatedAt = Date.now();
      const db = getDB();
      db.users[sender] = user;
      saveDB(db);
      if (previous && previous !== destination && previous.includes(path.sep + 'profiles' + path.sep)) {
        await fs.unlink(previous).catch(() => {});
      }
      await sock.sendMessage(jid, { text: '✅ تم تحديث صورة بروفايلك بنجاح. استخدم .بروفايل لعرضها.' }, { quoted: m });
    } catch (error) {
      console.error('Profile photo update:', error?.stack || error?.message || error);
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ صورة البروفايل. حاول إرسالها مرة أخرى.' }, { quoted: m });
    }
    return true;
  }

  if (cmd === '.لقب') {
    const target = getTargetJid(m) || sender;
    const user = getUser(target);
    const developer = isDeveloper(target);
    const rank = developer ? 50 : Math.max(1, Math.min(50, Number(user.rank) || 1));
    await sock.sendMessage(jid, {
      text: '🏷️ بطاقة اللقب\n👤 العضو: @' + target.split('@')[0].split(':')[0] +
        '\n✨ اللقب: ' + (user.nickname || 'عضو جديد') +
        '\n👑 الرتبة: ' + (ranks[rank] || 'غير محددة') +
        '\n🔢 رقم الرتبة: ' + (developer ? 0 : rank),
      mentions: [target]
    }, { quoted: m });
    return true;
  }

  if (cmd === '.لقبي') {
    const name = trimmed.slice(cmd.length).trim();
    if (!name) {
      const user = getUser(sender);
      await sock.sendMessage(jid, { text: '📝 لتسجيل لقبك أو تغييره، اكتب الأمر واللقب في نفس الرسالة.\nمثال: .لقبي مالك\n\n🏷️ لقبك الحالي: ' + (user.nickname || 'عضو جديد'), mentions: [sender] }, { quoted: m });
      return true;
    }
    const db = getDB();
    const user = getUser(sender);
    const previousNickname = String(user.nickname || '').trim();
    const normalizedName = name.slice(0, 30).trim().normalize('NFKC').toLocaleLowerCase('ar')
      .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
    const duplicate = Object.entries(db.users || {}).find(([id, other]) => {
      if (id === sender || !other?.nickname) return false;
      const existing = String(other.nickname).normalize('NFKC').toLocaleLowerCase('ar')
        .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      return existing === normalizedName;
    });
    if (duplicate) {
      await sock.sendMessage(jid, { text: '⛔ اللقب محجوز بالفعل لعضو آخر. اختَر لقبًا متاحًا.' });
      return true;
    }
    const developer = isDeveloper(sender);
    const freeChangeUsed = user.nicknameChangeFreeUsed === true ||
      (user.nicknameChangeFreeUsed !== false && user.nickname && user.nickname !== 'عضو جديد');
    const cost = developer ? 0 : (freeChangeUsed ? 50 : 0);
    if (cost && Number(user.wallet || 0) < cost) {
      await sock.sendMessage(jid, { text: '❌ تحتاج إلى 50 ج في المحفظة لتغيير لقبك مرة أخرى.' });
      return true;
    }
    if (cost) user.wallet = Number(user.wallet || 0) - cost;
    user.nickname = name.slice(0, 30).trim();
    user.nicknameChangeFreeUsed = true;
    db.users[sender] = user;
    if (isDeveloper(sender)) {
      db.developerProfile ||= {};
      db.developerProfile.nickname = user.nickname;
    }
    saveDB(db);
    const receptionSync = await syncReceptionNickname(sock, db, user.nickname, previousNickname);
    const receptionId = db.communityGroups?.welcome?.id;
    const primary = db.communityGroups?.primary;
    if (jid.endsWith('@g.us') && jid === receptionId && primary?.id) {
      let link = primary.link || '';
      if (!link) {
        try { link = 'https://chat.whatsapp.com/' + await sock.groupInviteCode(primary.id); } catch {}
      }
      await sock.sendMessage(jid, {
        text: '✅ تم تسجيل لقبك: ' + user.nickname +
          (link ? '\n🔗 رابط الجروب الأساسي: ' + link : '\n⚠️ تعذر جلب رابط الجروب الأساسي حاليًا.') +
          (receptionSync.updated ? '\n📝 تم تحديث قائمة الألقاب في وصف الاستقبال.' : '\n⚠️ تم حفظ لقبك، لكن تعذر تحديث وصف الاستقبال. تأكد أن البوت مشرف وأن الوصف لم يتجاوز الحد المسموح.'),
        mentions: [sender]
      }, { quoted: m });
    } else {
      await sock.sendMessage(jid, {
        text: '✅ اللقب متاح وتم تسجيله بنجاح: ' + user.nickname +
          '\n💰 تكلفة العملية: ' + (cost === 0 ? 'مجانًا (أول مرة)' : '50 ج') +
          (cost ? '\n💵 المتبقي في محفظتك: ' + user.wallet + ' ج' : '') +
          (receptionSync.updated ? '\n📝 تم تحديث قائمة الألقاب في وصف الاستقبال تلقائيًا.' : (receptionSync.reason === 'missing-reception' ? '\n⚠️ لم يتم تعيين جروب الاستقبال بعد.' : '\n⚠️ تم حفظ لقبك، لكن تعذر تحديث وصف الاستقبال. تأكد أن البوت مشرف وأن الوصف لم يتجاوز الحد المسموح.'))
      });
    }
    return true;
  }

  if (cmd === '.لقبه' || cmd === '.ترقيه' || trimmed.startsWith('.ترقيه-')) {
    if (!(hasRankPermission(sender) || await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ صلاحية الترقية للرتب العليا والمطورين فقط.' });
      return true;
    }
    let target = getTargetJid(m);
    if (String(target || '').endsWith('@lid')) {
      try { target = await sock.signalRepository?.lidMapping?.getPNForLID?.(target) || target; } catch {}
    }
    const normalizeDigits = value => String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    const commandPrefix = cmd === '.لقبه' ? '.لقبه' : '.ترقيه';
    const rankToken = trimmed.slice(commandPrefix.length).trim().replace(/^[-–]\s*/, '').split(/\s+/).find(token => /^\d{1,2}$/.test(normalizeDigits(token)));
    const number = rankToken ? Number(normalizeDigits(rankToken)) : NaN;
    if (!target) {
      await sock.sendMessage(jid, { text: '🏅 اعمل ردًا على العضو أو منشن له، ثم اكتب رقم الرتبة من 45 إلى 49.\nمثال: .لقبه 48 أو .ترقيه 48' });
      return true;
    }
    if (!Number.isInteger(number) || ![45, 46, 47, 48, 49].includes(number)) {
      await sock.sendMessage(jid, { text: '⚠️ الأمر متاح لهذه الرتب الخمس فقط:\n🛡️ نائب الإمبراطور — 49\n👑 الملك — 48\n🛡️ نائب الملك — 47\n🤴 الأمير — 46\n🛡️ نائب الأمير — 45\nمثال: .لقبه 48' });
      return true;
    }
    if (isDeveloper(target)) {
      await sock.sendMessage(jid, { text: '👑 رتبة المطور ثابتة: الإمبراطور (رقم 0).', mentions: [target] });
      return true;
    }
    const db = getDB();
    const targetDigits = String(target).split('@')[0].split(':')[0].replace(/\\D/g, '');
    const userKey = db.users[target] ? target : (Object.keys(db.users || {}).find(id =>
      String(id).split('@')[0].split(':')[0].replace(/\\D/g, '') === targetDigits
    ) || target);
    const user = getUser(userKey);
    const oldRank = Math.max(1, Math.min(50, Number(user.rank) || 1));
    if (oldRank >= number) {
      await sock.sendMessage(jid, {
        text: '⚠️ لا يمكن استخدام .ترقيه لخفض الرتبة أو تكرارها. رتبة العضو الحالية أعلى من أو تساوي الرتبة المطلوبة.',
        mentions: [target]
      });
      return true;
    }
    user.rank = number;
    db.users[userKey] = user;
    saveDB(db);
    await sock.sendMessage(jid, {
      text: '🎉 تم تحديث رتبة @' + target.split('@')[0].split(':')[0] + '!\n' +
        '⬆️ الرتبة السابقة: ' + (ranks[oldRank] || oldRank) + '\n' +
        '👑 الرتبة الجديدة: ' + ranks[number] + '\n' +
        '🔢 رقم الرتبة: ' + number + '\n' +
        '📋 سيظهر منشن العضو بجوار رتبته في قائمة .رتب.',
      mentions: [target]
    });
    return true;
  }
  return false;
}
