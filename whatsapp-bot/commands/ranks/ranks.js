import { getDB, saveDB, getUser } from '../../database/db.js';
import { isDeveloper, hasRankPermission } from '../../utils/permissions.js';
import { getTargetJid } from '../../utils/helpers.js';
import { ranks } from '../../config/settings.js';
import { GROUP_MESSAGES_PER_AUTO_RANK, MAX_AUTOMATIC_RANK } from './rankProgression.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { cacheIncomingMedia } from '../media/media.js';
import { sendProfile } from '../profile/profile.js';
import { canUseDeveloperTools, isGroupAdmin as checkGroupAdmin } from '../../utils/groupAdmin.js';

const MAX_RANK_MESSAGE_LENGTH = 3500;
const MAX_RANK_MESSAGE_MENTIONS = 80;
const MAX_RANK_TAGS_PER_LINE = 16;
const PROFILE_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

function paginateRankRows(rows) {
  const pages = [];
  let page = { rows: [], mentions: [] };
  const flush = () => {
    if (!page.rows.length) return;
    pages.push(page);
    page = { rows: [], mentions: [] };
  };
  for (const row of rows) {
    const title = '🌀 ═══════════════════════\n👑 قائمة الرتب\n';
    const currentLength = title.length + page.rows.join('\n').length + (page.rows.length ? 1 : 0);
    if (page.rows.length && (currentLength + row.text.length + 1 > MAX_RANK_MESSAGE_LENGTH ||
        page.mentions.length + row.mentions.length > MAX_RANK_MESSAGE_MENTIONS)) flush();
    page.rows.push(row.text);
    page.mentions.push(...row.mentions);
  }
  flush();
  return pages.map(item => ({
    text: '🌀 ═══════════════════════\n👑 قائمة الرتب\n' + item.rows.join('\n') + '\n🌀 ═══════════════════════',
    mentions: [...new Set(item.mentions)]
  }));
}

function isInsideDirectory(directory, file) {
  const relative = path.relative(directory, file);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function profileDirectory() {
  return path.resolve(process.env.PROFILE_DIR || path.join(process.env.DATA_DIR || '.', 'profiles'));
}

function mediaCacheDirectories() {
  return [
    process.env.MEDIA_CACHE_DIR ? path.resolve(process.env.MEDIA_CACHE_DIR) : null,
    path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.', 'media-cache')
  ].filter(Boolean);
}

async function readCachedProfileImage(filePath) {
  if (typeof filePath !== 'string' || !PROFILE_IMAGE_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return null;
  let realFile;
  try { realFile = await fs.realpath(filePath); } catch { return null; }
  let allowed = false;
  for (const directory of mediaCacheDirectories()) {
    try {
      const realDirectory = await fs.realpath(directory);
      if (isInsideDirectory(realDirectory, realFile)) { allowed = true; break; }
    } catch {}
  }
  if (!allowed) return null;
  try {
    const stat = await fs.stat(realFile);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 10 * 1024 * 1024) return null;
    return await fs.readFile(realFile);
  } catch { return null; }
}

async function readProfileImage(sender, user) {
  const saved = user?.profilePhotoPath;
  if (typeof saved !== 'string' || !PROFILE_IMAGE_EXTENSIONS.has(path.extname(saved).toLowerCase())) return null;
  const expectedPrefix = createHash('sha256').update(String(sender)).digest('hex');
  if (path.basename(saved) !== expectedPrefix + path.extname(saved).toLowerCase()) return null;
  try {
    const realDirectory = await fs.realpath(profileDirectory());
    const realFile = await fs.realpath(saved);
    if (path.dirname(realFile) !== realDirectory || !isInsideDirectory(realDirectory, realFile)) return null;
    const stat = await fs.stat(realFile);
    if (!stat.isFile() || stat.size <= 0 || stat.size > 10 * 1024 * 1024) return null;
    return await fs.readFile(realFile);
  } catch { return null; }
}

async function persistProfileImage(sender, sourcePath, user, db) {
  const image = await readCachedProfileImage(sourcePath);
  if (!image) throw new Error('UNSAFE_OR_MISSING_PROFILE_SOURCE');
  const requestedDirectory = profileDirectory();
  await fs.mkdir(requestedDirectory, { recursive: true });
  const realDirectory = await fs.realpath(requestedDirectory);
  const extension = PROFILE_IMAGE_EXTENSIONS.has(path.extname(sourcePath).toLowerCase())
    ? path.extname(sourcePath).toLowerCase() : '.jpg';
  const prefix = createHash('sha256').update(String(sender)).digest('hex');
  const destination = path.join(realDirectory, prefix + extension);
  if (!isInsideDirectory(realDirectory, destination)) throw new Error('UNSAFE_PROFILE_DESTINATION');
  const temporary = path.join(realDirectory, prefix + '.' + process.pid + '.' + Date.now() + '.tmp');
  await fs.writeFile(temporary, image, { flag: 'wx' });
  await fs.rename(temporary, destination);
  const previous = user.profilePhotoPath;
  user.profilePhotoPath = destination;
  user.profilePhotoUpdatedAt = Date.now();
  db.users[sender] = user;
  saveDB(db);
  if (previous && previous !== destination && PROFILE_IMAGE_EXTENSIONS.has(path.extname(previous).toLowerCase())) {
    try {
      const previousRealPath = await fs.realpath(previous);
      if (path.dirname(previousRealPath) === realDirectory && path.basename(previousRealPath).startsWith(prefix + '.')) {
        await fs.unlink(previousRealPath);
      }
    } catch {}
  }
  return image;
}

async function isActualGroupAdmin(sock, groupJid, sender, message) {
  const key = message?.key || {};
  const aliases = [key.participant, key.participantAlt, key.participantPn, key.senderPn, key.senderLid, key.remoteJidAlt];
  return checkGroupAdmin(sock, groupJid, sender, aliases);
}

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
  const trimmed = text.trim()
    .replace(/^\.رتبة(?=\s|$)/, '.رتبتي')
    .replace(/^\.ترقية(?=\s|$)/, '.ترقيه')
    .replace(/^\.تنزيل(?=\s|$)/, '.سحب لقب');
  const cmd = trimmed.split(/\s+/)[0];

  if (trimmed === '.تقدم الرتبة') {
    const user = getUser(sender);
    const currentRank = isDeveloper(sender) ? 50 : Math.max(1, Math.min(50, Math.floor(Number(user.rank) || 1)));
    const messages = Math.max(0, Math.floor(Number(user.xpMessageCount) || 0));
    if (currentRank >= MAX_AUTOMATIC_RANK) {
      await sock.sendMessage(jid, { text: '📈 تقدم الرتبة\nرتبتك الحالية: ' + (ranks[currentRank] || currentRank) +
        '\nرسائل مسجلة: ' + messages + '\nوصلت إلى حد الرتب التلقائية. أي ترقية أعلى تحتاج اعتمادًا إداريًا.' }, { quoted: m });
    } else {
      const targetMessages = currentRank * GROUP_MESSAGES_PER_AUTO_RANK;
      const remaining = Math.max(0, targetMessages - messages);
      await sock.sendMessage(jid, { text: '📈 تقدم الرتبة\nرتبتك الحالية: ' + (ranks[currentRank] || currentRank) +
        '\nالرتبة التالية: ' + (ranks[currentRank + 1] || currentRank + 1) +
        '\nالرسائل المطلوبة للترقية: ' + remaining +
        '\nإجمالي الرسائل المسجلة: ' + messages }, { quoted: m });
    }
    return true;
  }

  if (trimmed === '.متوسط الرتب' || trimmed === '.أعلى رتبة') {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: 'هذا الأمر متاح داخل المجموعات فقط.' }, { quoted: m });
      return true;
    }
    let metadata;
    try { metadata = await sock.groupMetadata(jid); }
    catch {
      await sock.sendMessage(jid, { text: 'تعذر قراءة أعضاء المجموعة حاليًا.' }, { quoted: m });
      return true;
    }
    const db = getDB();
    const digitsOf = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    const members = [];
    const seen = new Set();
    for (const participant of metadata.participants || []) {
      const mentionJid = participant.id || participant.lid || participant.phoneNumber;
      if (!mentionJid) continue;
      const aliases = [participant.id, participant.lid, participant.phoneNumber].filter(Boolean).map(value =>
        String(value).includes('@') ? String(value) : String(value) + '@s.whatsapp.net'
      );
      const entry = Object.entries(db.users || {}).find(([id]) =>
        aliases.includes(id) || aliases.some(alias => digitsOf(alias) && digitsOf(alias) === digitsOf(id))
      );
      const identity = entry?.[0] || mentionJid;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const user = entry?.[1] || getUser(identity);
      const rank = isDeveloper(identity) ? 50 : Math.max(1, Math.min(50, Math.floor(Number(user.rank) || 1)));
      members.push({ jid: mentionJid, rank, xp: Number(user.xp || 0) });
    }
    if (!members.length) {
      await sock.sendMessage(jid, { text: 'لا توجد بيانات رتب لأعضاء المجموعة.' }, { quoted: m });
      return true;
    }
    if (trimmed === '.متوسط الرتب') {
      const average = members.reduce((sum, member) => sum + member.rank, 0) / members.length;
      const rounded = Math.max(1, Math.min(50, Math.round(average)));
      await sock.sendMessage(jid, { text: '📊 متوسط رتب المجموعة\nعدد الأعضاء: ' + members.length +
        '\nمتوسط رقم الرتبة: ' + average.toFixed(2) +
        '\nأقرب رتبة: ' + (ranks[rounded] || rounded) }, { quoted: m });
    } else {
      const leaders = members.sort((a, b) => b.rank - a.rank || b.xp - a.xp).slice(0, 5);
      const lines = leaders.map((member, index) =>
        (index + 1) + '. @' + String(member.jid).split('@')[0].split(':')[0] +
        ' — ' + (ranks[member.rank] || member.rank) + ' (' + member.rank + ')'
      );
      await sock.sendMessage(jid, { text: '👑 أعلى رتب المجموعة\n' + lines.join('\n'), mentions: leaders.map(member => member.jid) }, { quoted: m });
    }
    return true;
  }

  if (cmd === '.رتب') {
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
      // In a private chat, show the full rank ladder but disclose only the sender's own rank.
      members = [{ mentionJid: sender, aliases: [sender] }];
    }
    const rows = [];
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
      const chunks = [];
      for (let i = 0; i < holders.length; i += MAX_RANK_TAGS_PER_LINE) chunks.push(holders.slice(i, i + MAX_RANK_TAGS_PER_LINE));
      const displayNumber = number === 50 ? 0 : number;
      const title = (ranks[number] || 'رتبة غير مسماة') + ' — ' + displayNumber;
      if (!chunks.length) {
        rows.push({ text: title, mentions: [] });
        continue;
      }
      chunks.forEach((chunk, index) => {
        const mentions = chunk.map(member => member.mentionJid);
        const tags = chunk.map(member => '@' + String(member.mentionJid).split('@')[0].split(':')[0]);
        rows.push({ text: (index ? '↳ ' + title + ' (تكملة)' : title) + ' | ' + tags.join('، '), mentions });
      });
    }
    for (const page of paginateRankRows(rows)) await sock.sendMessage(jid, page);
    return true;
  }

  if (cmd === '.رتبتي') {
    const user = getUser(sender);
    const developer = isDeveloper(sender);
    const rank = developer ? 50 : Math.max(1, Math.min(50, Number(user.rank) || 1));
    await sock.sendMessage(jid, { text: `🏅 بطاقة الرتبة\n👤 العضو: @${sender.split('@')[0]}\n👑 الرتبة: ${developer ? 'المطور' : (ranks[rank] || 'غير محددة')}\n🔢 رقم الرتبة: ${developer ? 0 : rank}\n⭐ نقاط الخبرة: ${developer ? '∞' : Number(user.xp || 0)} XP\n💬 عدد الرسائل المسجلة: ${Number(user.xpMessageCount || 0)}`, mentions: [sender] });
    return true;
  }

  if (cmd === '.بروفايل' || trimmed.startsWith('.تعديل بروفايل')) {
    const profileTarget = getTargetJid(m) || sender;
    const profileDb = getDB();
    profileDb.users ||= {};
    const user = getUser(profileTarget);
    const context = m.message?.extendedTextMessage?.contextInfo ||
      m.message?.imageMessage?.contextInfo ||
      m.message?.videoMessage?.contextInfo || {};
    let mediaKey = null;
    const hasCurrentImage = Boolean(m.message?.imageMessage);
    const hasQuotedImage = Boolean(context.stanzaId && context.quotedMessage?.imageMessage);
    if (hasCurrentImage) {
      try { await cacheIncomingMedia(sock, m); } catch {}
      mediaKey = String(jid) + ':' + String(m.key.id);
    } else if (hasQuotedImage) {
      mediaKey = String(jid) + ':' + String(context.stanzaId);
    }
    const cached = mediaKey ? profileDb.mediaCache?.[mediaKey] : null;
    let updatedImage = null;
    if ((hasCurrentImage || hasQuotedImage) && profileTarget === sender && cached?.filePath && cached.kind === 'image') {
      try { updatedImage = await persistProfileImage(profileTarget, cached.filePath, user, profileDb); }
      catch (error) { console.error('Profile photo update:', error?.name || 'profile update failed'); }
    }
    const profileImage = updatedImage || await readProfileImage(profileTarget, user);
    const rank = isDeveloper(profileTarget) ? 50 : Math.max(1, Math.min(50, Number(user.rank) || 1));
    const profileText = [
      '👤 الملف الشخصي في WABAM',
      'الاسم: ' + String(user.nickname || 'عضو جديد').slice(0, 60),
      '👑 الرتبة: ' + (isDeveloper(profileTarget) ? 'المطور' : (ranks[rank] || 'غير محددة')),
      '🔢 رقم الرتبة: ' + (isDeveloper(profileTarget) ? 0 : rank),
      ...(!jid.endsWith('@g.us') && profileTarget === sender ? [
        '⭐ نقاط الخبرة: ' + (isDeveloper(profileTarget) ? '∞' : Number(user.xp || 0)) + ' XP',
        '💬 الرسائل المسجلة: ' + Number(user.xpMessageCount || 0),
        'المحفظة: ' + Number(user.wallet || 0) + ' ج | 🏦 البنك: ' + Number(user.bank || 0) + ' ج',
        '❤️ القلوب: ' + Number(user.hearts || 0) + ' | ⚠️ التحذيرات: ' + Number(user.warnings || 0)
      ] : []),
      updatedImage ? '✅ تم تحديث صورة ملفك الشخصي.' : ''
    ].filter(Boolean).join('\n');
    if (profileImage) await sock.sendMessage(jid, { image: profileImage, caption: profileText }, { quoted: m });
    else await sock.sendMessage(jid, { text: profileText }, { quoted: m });
    if (trimmed.startsWith('.تعديل بروفايل') && !hasCurrentImage && !hasQuotedImage) {
      await sock.sendMessage(jid, { text: '🖼️ لتغيير صورتك، أرسل .بروفايل مع صورة أو رد على صورة بالأمر نفسه.' }, { quoted: m });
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

  if (trimmed.startsWith('.سحب لقب')) {
    const developer = isDeveloper(sender);
    const actualGroupAdmin = await isActualGroupAdmin(sock, jid, sender, m);
    if (!(developer || actualGroupAdmin || hasRankPermission(sender))) {
      await sock.sendMessage(jid, { text: '⛔ سحب الرتبة متاح للمطورين أو مشرفي المجموعة أو أصحاب صلاحية الرتب فقط.' });
      return true;
    }
    const target = getTargetJid(m);
    if (!target) {
      await sock.sendMessage(jid, { text: 'اعمل ردًا على العضو أو منشن له، ثم اكتب .سحب لقب.' });
      return true;
    }
    if (isDeveloper(target)) {
      await sock.sendMessage(jid, { text: '👑 لا يمكن سحب رتبة المطور.' });
      return true;
    }
    const db = getDB();
    const targetDigits = String(target).split('@')[0].split(':')[0].replace(/\D/g, '');
    const userKey = db.users?.[target] ? target : (Object.keys(db.users || {}).find(id =>
      String(id).split('@')[0].split(':')[0].replace(/\D/g, '') === targetDigits
    ) || target);
    const user = getUser(userKey);
    const oldRank = Math.max(1, Math.min(50, Number(user.rank) || 1));
    if (oldRank === 1) {
      await sock.sendMessage(jid, { text: 'ℹ️ العضو على الرتبة الأساسية بالفعل.', mentions: [target] });
      return true;
    }
    user.rankHistory = Array.isArray(user.rankHistory) ? user.rankHistory : [];
    user.rankHistory.push({ from: oldRank, to: 1, by: sender, at: Date.now() });
    if (user.rankHistory.length > 50) user.rankHistory = user.rankHistory.slice(-50);
    user.rank = 1;
    db.users[userKey] = user;
    saveDB(db);
    await sock.sendMessage(jid, {
      text: '✅ تم سحب الرتبة الخاصة من @' + target.split('@')[0].split(':')[0] + ' وإعادته للرتبة الأساسية.',
      mentions: [target]
    });
    return true;
  }

  if (cmd === '.ترقيه' || trimmed.startsWith('.ترقيه-') || trimmed.startsWith('.منح لقب')) {
    const titleCommand = trimmed.startsWith('.منح لقب');
    const developer = isDeveloper(sender);
    const actualGroupAdmin = await isActualGroupAdmin(sock, jid, sender, m);
    if (!(developer || actualGroupAdmin || hasRankPermission(sender))) {
      await sock.sendMessage(jid, { text: '⛔ صلاحية الترقية للرتب العليا والمطورين فقط.' });
      return true;
    }
    let target = getTargetJid(m);
    if (String(target || '').endsWith('@lid')) {
      try { target = await sock.signalRepository?.lidMapping?.getPNForLID?.(target) || target; } catch {}
    }
    const normalizeDigits = value => String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    const commandPrefix = trimmed.startsWith('.منح لقب') ? '.منح لقب' : '.ترقيه';
    const rankToken = trimmed.slice(commandPrefix.length).trim().replace(/^[-–]\s*/, '').split(/\s+/).find(token => /^\d{1,2}$/.test(normalizeDigits(token)));
    const number = rankToken ? Number(normalizeDigits(rankToken)) : NaN;
    if (!target) {
      const range = titleCommand || developer ? '45 إلى 49' : '2 إلى 42 داخل مجموعتك';
      await sock.sendMessage(jid, { text: '🏅 اعمل ردًا على العضو أو منشن له، ثم اكتب رقم الرتبة من ' + range + '.\nمثال: .منح لقب 48 أو .ترقيه 10' });
      return true;
    }
    if (target === sender) {
      await sock.sendMessage(jid, { text: '⛔ لا يمكنك ترقية نفسك بهذا الأمر.' });
      return true;
    }
    if (isDeveloper(target)) {
      await sock.sendMessage(jid, { text: '👑 رتبة المطور ثابتة: الإمبراطور (رقم 0).', mentions: [target] });
      return true;
    }
    const validRank = Number.isInteger(number) && (titleCommand
      ? developer && [45, 46, 47, 48, 49].includes(number)
      : developer ? [45, 46, 47, 48, 49].includes(number) : actualGroupAdmin && number >= 2 && number <= 42);
    if (!validRank) {
      const range = titleCommand || developer
        ? 'رتب المطور المعتمدة فقط: 45 إلى 49.'
        : 'مشرف المجموعة يستطيع الترقية داخل مجموعته إلى الرتب 2–42 فقط؛ الرتب 45–49 محفوظة للمطور.';
      await sock.sendMessage(jid, { text: '⚠️ ' + range });
      return true;
    }
    const db = getDB();
    const targetDigits = String(target).split('@')[0].split(':')[0].replace(/\D/g, '');
    const userKey = db.users[target] ? target : (Object.keys(db.users || {}).find(id =>
      String(id).split('@')[0].split(':')[0].replace(/\D/g, '') === targetDigits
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
    user.rankHistory = Array.isArray(user.rankHistory) ? user.rankHistory : [];
    user.rankHistory.push({ from: oldRank, to: number, by: sender, at: Date.now() });
    if (user.rankHistory.length > 50) user.rankHistory = user.rankHistory.slice(-50);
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
