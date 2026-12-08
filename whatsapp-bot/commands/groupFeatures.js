import fs from 'node:fs/promises';
import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid, jidNumber } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper, hasRankPermission } from '../utils/permissions.js';

const DEFAULT_LAWS = [
  '🤝 احترام جميع الأعضاء ومنع السب والإهانة والتنمر.',
  '🚫 ممنوع الشتائم والألفاظ البذيئة.',
  '🔞 ممنوع الملصقات والصور والفيديوهات +18 أو الإباحية.',
  '⛔ ممنوع نشر أي محتوى جنسي أو غير لائق.',
  '🛑 ممنوع التحرش أو مضايقة أي عضو.',
  '📵 ممنوع السبام وتكرار الرسائل وإغراق المجموعة.',
  '🔗 ممنوع نشر الروابط والإعلانات دون إذن الإدارة.',
  '🛡️ احترام المشرفين وقرارات إدارة المجموعة.',
  '🌌 الالتزام بموضوع المجموعة وعدم إثارة المشاكل.'
];

const dayKey = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const mention = jid => '@' + String(jid).split('@')[0].split(':')[0];
const isGroup = jid => jid.endsWith('@g.us');

async function canManage(sock, jid, sender) {
  if (isDeveloper(sender)) return true;
  try {
    const meta = await sock.groupMetadata(jid);
    return meta.participants.some(p =>
      (p.id === sender || p.lid === sender || jidNumber(p.id) === jidNumber(sender)) &&
      ['admin', 'superadmin'].includes(p.admin)
    );
  } catch { return false; }
}

const questions = [
  { q: '🍥 من هو بطل أنمي Dragon Ball؟', a: ['غوكو', 'سون غوكو', 'goku'] },
  { q: '⚔️ ما اسم صاحب تقنية اللانهاية في Jujutsu Kaisen؟', a: ['غوجو', 'ساتورو غوجو', 'gojo', 'satoru gojo'] },
  { q: '🔥 ما اسم أخ نيزوكو في Demon Slayer؟', a: ['تانجيرو', 'تانجيرو كامادو', 'tanjiro'] },
  { q: '🐉 ما اسم صائد الجوائز في Hunter x Hunter الذي يحب الشوكولاتة؟', a: ['كيلوا', 'كيلوا زولديك', 'killua'] },
  { q: '👹 ما اسم ملك الشياطين في Demon Slayer؟', a: ['موزان', 'كيبوتسوجي موزان', 'muzan'] },
  { q: '🌀 ما اسم بطل أنمي Naruto؟', a: ['ناروتو', 'ناروتو اوزوماكي', 'naruto'] }
];
const normalize = value => String(value || '').normalize('NFKC').toLowerCase()
  .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]/gu, '');
const activeQuestions = new Map();
const pendingPackageSelections = new Map();
const pendingPackageNumbers = new Map();

function normalizeCount(value) {
  return String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
}

async function invitePackageMembers(sock, jid, sender, count) {
  let metadata;
  try { metadata = await sock.groupMetadata(jid); }
  catch { await sock.sendMessage(jid, { text: '❌ تعذر جلب أعضاء المجموعة لإرسال الدعوات.' }); return true; }

  const self = sock.user?.id || sock.user?.lid || '';
  const unique = new Map();
  for (const member of metadata.participants || []) {
    const raw = member.phoneNumber || member.id || member.lid;
    if (!raw) continue;
    const target = String(raw).includes('@') ? String(raw) : (String(raw).replace(/\D/g, '') + '@s.whatsapp.net');
    const number = jidNumber(target);
    if (!number || number === jidNumber(sender) || number === jidNumber(self)) continue;
    if (!unique.has(number)) unique.set(number, target);
  }
  const candidates = [...unique.values()].sort(() => Math.random() - 0.5);
  const selected = candidates.slice(0, count);
  if (!selected.length) {
    await sock.sendMessage(jid, { text: '⚠️ لم أجد أعضاء مناسبين لإرسال الدعوات لهم.' });
    return true;
  }

  const db = getDB();
  db.packageInvites ||= {};
  const details = [
    '🌌 دعوة من WABAM للاشتراك في الباقة الإسلامية',
    '',
    '🌿 باقة طاعة الله — مجانية',
    '🕌 تذكيرات الصلاة الاختيارية بمواقيت سوهاج.',
    '🌅 أدعية الاستيقاظ والنوم.',
    '📖 القرآن الكريم واختيار السور والآيات.',
    '📚 التفسير الميسر.',
    '🤲 أدعية موثقة وأحاديث نبوية.',
    '',
    'إذا رغبت في الاشتراك، اكتب «تم».',
    'إذا لم ترغب، اكتب «لا».',
    'لن يتم تفعيل الباقة إلا بعد موافقتك.'
  ].join('\n');

  let sent = 0;
  let failed = 0;
  for (const target of selected) {
    db.packageInvites[target] = { packageId: 'taat-allah', groupJid: jid, invitedAt: Date.now(), status: 'pending' };
    try {
      await sock.sendMessage(target, { text: details });
      sent++;
    } catch (error) {
      delete db.packageInvites[target];
      failed++;
      console.warn('Package invitation could not be delivered:', target, error?.message || error);
    }
  }
  saveDB(db);
  await sock.sendMessage(jid, {
    text: '📦 انتهى إرسال دعوات باقة طاعة الله.\n✅ تم الإرسال: ' + sent + '\n⚠️ تعذر الإرسال: ' + failed + '\n📩 كل شخص يرد في الخاص بكلمة «تم» أو «لا» حسب رغبته.'
  });
  return true;
}


async function invitePackageNumbers(sock, jid, numbers) {
  const normalized = [...new Set(numbers.map(value => {
    let number = String(value || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))).replace(/\D/g, '');
    if (number.startsWith('0020')) number = number.slice(2);
    else if (number.startsWith('0')) number = '20' + number.slice(1);
    else if (number.length === 10 && number.startsWith('1')) number = '20' + number;
    return number.length >= 8 && number.length <= 15 ? number + '@s.whatsapp.net' : null;
  }).filter(Boolean))];
  if (!normalized.length) {
    await sock.sendMessage(jid, { text: '⚠️ لم أجد أرقامًا صحيحة. أرسل الأرقام الدولية أو أرقام مصر التي تبدأ بـ 01.' });
    return true;
  }
  const db = getDB();
  db.packageInvites ||= {};
  const details = [
    '🌌 دعوة من WABAM للاشتراك في الباقة الإسلامية',
    '',
    '🌿 باقة طاعة الله — مجانية',
    '🕌 تذكيرات الصلاة بمواقيت سوهاج بدون منشن.',
    '🌅 أدعية الاستيقاظ والنوم.',
    '📖 القرآن الكريم واختيار السور والآيات.',
    '📚 التفسير الميسر.',
    '🤲 أدعية متنوعة موثقة وأحاديث نبوية.',
    '',
    'إذا رغبت في الاشتراك، اكتب «تم».',
    'إذا لم ترغب، اكتب «لا».',
    'لن يتم تفعيل الباقة إلا بعد موافقتك.'
  ].join('\n');
  let sent = 0, failed = 0;
  for (const target of normalized) {
    db.packageInvites[target] = { packageId: 'taat-allah', groupJid: isGroup(jid) ? jid : null, invitedAt: Date.now(), status: 'pending' };
    try {
      await sock.sendMessage(target, { text: details });
      sent++;
    } catch (error) {
      delete db.packageInvites[target];
      failed++;
      console.warn('Manual package invitation failed:', target, error?.message || error);
    }
  }
  saveDB(db);
  await sock.sendMessage(jid, {
    text: '📦 دعوات باقة طاعة الله المجانية\n✅ تم الإرسال: ' + sent + '\n⚠️ تعذر الإرسال: ' + failed +
      '\n📩 كل شخص يرد في الخاص بكلمة «تم» أو «لا».'
  });
  return true;
}

export async function groupFeaturesCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid;
  const trimmed = text.trim();
  const [cmd] = trimmed.split(/\s+/);
  const db = getDB();
  const pendingKey = jid + ':' + sender;
  const pendingNumbers = pendingPackageNumbers.get(pendingKey);
  if (pendingNumbers && !trimmed.startsWith('.')) {
    pendingPackageNumbers.delete(pendingKey);
    const values = trimmed.split(/[\s,;|]+/).filter(Boolean);
    return invitePackageNumbers(sock, jid, values);
  }
  const pendingSelection = pendingPackageSelections.get(pendingKey);
  if (pendingSelection && !trimmed.startsWith('.')) {
    const count = Number(normalizeCount(trimmed));
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب عددًا صحيحًا من 1 إلى 100.' });
      return true;
    }
    pendingPackageSelections.delete(pendingKey);
    return invitePackageMembers(sock, jid, sender, count);
  }

  if (cmd === '.الباقه') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ دعوة الأشخاص إلى الباقة للمطور فقط.' }, { quoted: m });
      return true;
    }
    const raw = trimmed.slice('.الباقه'.length).trim();
    if (!raw) {
      pendingPackageNumbers.set(pendingKey, true);
      await sock.sendMessage(jid, { text: '📦 أرسل أرقام الأشخاص الذين تريد دعوتهم إلى باقة طاعة الله المجانية، مفصولة بمسافات أو فواصل.\nمثال: .الباقه 2010xxxxxxxx 2011xxxxxxxx' }, { quoted: m });
      return true;
    }
    const values = raw.split(/[\s,;|]+/).filter(Boolean);
    return invitePackageNumbers(sock, jid, values);
  }

  const packageCommand = trimmed.match(/^\.اختار باقه(?:\s+(\d+))?$/);
  if (packageCommand) {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر دعوات الباقات للمطور فقط.' }, { quoted: m });
      return true;
    }
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '📦 استخدم الأمر داخل المجموعة لاختيار عدد الأعضاء.' }, { quoted: m });
      return true;
    }
    const count = packageCommand[1] ? Number(packageCommand[1]) : null;
    if (count === null) {
      pendingPackageSelections.set(pendingKey, true);
      await sock.sendMessage(jid, { text: '📦 اكتب عدد الأعضاء الذين تريد دعوتهم إلى باقة طاعة الله (من 1 إلى 100).' }, { quoted: m });
      return true;
    }
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      await sock.sendMessage(jid, { text: '⚠️ العدد يجب أن يكون من 1 إلى 100.' }, { quoted: m });
      return true;
    }
    return invitePackageMembers(sock, jid, sender, count);
  }

  if (cmd === '.تحقق') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '📋 استخدم .تحقق داخل الجروب الأساسي أو جروب الاستقبال.' }, { quoted: m });
      return true;
    }
    const verifierRank = Number(getUser(sender).rank || 0);
    if (!isDeveloper(sender) && !(verifierRank >= 45 && verifierRank <= 49 && hasRankPermission(sender))) {
      await sock.sendMessage(jid, { text: '⛔ أمر .تحقق متاح للمطور وللرتب الخمس التالية للإمبراطور فقط (45 إلى 49).' }, { quoted: m });
      return true;
    }
    let metadata;
    try { metadata = await sock.groupMetadata(jid); }
    catch {
      await sock.sendMessage(jid, { text: '❌ تعذر قراءة أعضاء المجموعة لإرسال الاستمارات.' });
      return true;
    }
    const configured = db.communityGroups || {};
    const isPrimary = configured.primary?.id === jid;
    const isReception = configured.welcome?.id === jid;
    if (!isPrimary && !isReception) {
      await sock.sendMessage(jid, { text: '⚠️ عيّن هذه المجموعة أولًا باستخدام .تحديد الأساسي أو .تحديد الاستقبال.' });
      return true;
    }

    // If verification is run in the primary group, immediately remove its
    // non-admin members from reception when they are present there too.
    if (isPrimary && configured.welcome?.id && configured.welcome.id !== jid) {
      try {
        const receptionMeta = await sock.groupMetadata(configured.welcome.id);
        const primaryNumbers = new Set((metadata.participants || []).flatMap(member =>
          [member.id, member.lid, member.phoneNumber].filter(Boolean).map(value => jidNumber(value)).filter(Boolean)
        ));
        for (const receptionMember of receptionMeta.participants || []) {
          if (['admin', 'superadmin'].includes(receptionMember.admin)) continue;
          const receptionNumber = jidNumber(receptionMember.phoneNumber || receptionMember.id || receptionMember.lid);
          if (!receptionNumber || !primaryNumbers.has(receptionNumber)) continue;
          await sock.groupParticipantsUpdate(configured.welcome.id, [receptionMember.id || receptionMember.phoneNumber || receptionMember.lid], 'remove');
        }
      } catch (error) {
        console.warn('Verification primary/reception cleanup failed:', error?.message || error);
      }
    }

    let primaryMembers = new Set();
    if (isReception && configured.primary?.id) {
      try {
        const primaryMeta = await sock.groupMetadata(configured.primary.id);
        primaryMembers = new Set((primaryMeta.participants || []).flatMap(member =>
          [member.id, member.lid, member.phoneNumber].filter(Boolean).map(value => jidNumber(value)).filter(Boolean)
        ));
      } catch (error) {
        console.warn('Verification could not inspect primary group:', error?.message || error);
      }
    }

    const botPicture = await (async () => {
      try {
        const botJid = sock.user?.id || sock.user?.lid;
        return botJid ? await sock.profilePictureUrl(botJid, 'image') : null;
      } catch { return null; }
    })();
    const pendingMembers = [];
    const botIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean));
    db.welcomeProfiles ||= {};
    for (const member of metadata.participants || []) {
      if (['admin', 'superadmin'].includes(member.admin)) continue;
      const aliases = [...new Set([member.id, member.lid, member.phoneNumber].filter(Boolean).map(value =>
        String(value).includes('@') ? String(value) : String(value).replace(/\D/g, '') + '@s.whatsapp.net'
      ))];
      if (!aliases.length || aliases.some(id => botIds.has(id))) continue;
      const number = jidNumber(aliases.find(value => value.endsWith('@s.whatsapp.net')) || aliases[0]);
      if (isReception && number && primaryMembers.has(number)) {
        try {
          const primaryMatch = (await sock.groupMetadata(configured.primary.id)).participants.find(primaryMember =>
            [primaryMember.id, primaryMember.lid, primaryMember.phoneNumber].filter(Boolean).some(value => jidNumber(value) === number)
          );
          const receptionJid = member.id || member.phoneNumber || aliases[0];
          if (primaryMatch && !['admin', 'superadmin'].includes(member.admin)) {
            await sock.groupParticipantsUpdate(jid, [receptionJid], 'remove');
          }
        } catch (error) {
          console.warn('Verification could not remove duplicate reception member:', error?.message || error);
        }
        continue;
      }

      const profile = aliases.map(id => db.users?.[id]).find(Boolean) ||
        Object.entries(db.users || {}).find(([id]) => aliases.some(alias => jidNumber(alias) === jidNumber(id)))?.[1];
      const nickname = String(profile?.nickname || '').trim();
      const hasNickname = nickname.length >= 2 && nickname !== 'عضو جديد';
      let hasPhoto = false;
      if (profile?.profilePhotoPath) {
        try { await fs.access(profile.profilePhotoPath); hasPhoto = true; } catch {}
      }
      if (hasNickname) continue;

      let resolved = aliases.find(id => id.endsWith('@s.whatsapp.net')) || aliases[0];
      for (const alias of aliases.filter(id => id.endsWith('@lid'))) {
        try {
          const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(alias);
          if (pn) { resolved = pn; break; }
        } catch {}
      }
      const pending = {
        step: 'collect',
        nickname: hasNickname ? nickname : '',
        photoPath: hasPhoto ? profile.profilePhotoPath : '',
        groupJid: jid,
        groupName: metadata.subject || configured.welcome?.name || configured.primary?.name || 'مجموعة WABAM',
        aliases,
        joinedAt: Date.now()
      };
      for (const alias of aliases) db.welcomeProfiles[alias] = pending;
      pendingMembers.push({ jid: resolved, nicknameMissing: !hasNickname });
    }
    saveDB(db);
    if (!pendingMembers.length) {
      await sock.sendMessage(jid, { text: '✅ كل الأعضاء غير المشرفين مسجلون بالفعل، أو موجودون في الجروب الأساسي.' });
      return true;
    }
    for (let offset = 0; offset < pendingMembers.length; offset += 50) {
      const batch = pendingMembers.slice(offset, offset + 50);
      const mentions = [...new Set(batch.map(item => item.jid))];
      const caption = [
        '╔══════════════════════════════╗',
        '          🌌 WABAM 🌌',
        '╚══════════════════════════════╝',
        '',
        '📋 استمارة استكمال بيانات العضوية',
        '👥 الأعضاء المطلوب منهم استكمال البيانات:',
        ...batch.map(item => '@' + String(item.jid).split('@')[0].split(':')[0] + ' — المطلوب: اللقب'),
        '',
        '🏷️ أرسل لقبك في رسالة منفصلة، ويجب أن يكون غير مستخدم من أي عضو آخر.',
        '🖼️ الصورة اختيارية ويمكنك إرسالها مع الأمر .بروفايل في أي وقت.',
        '✅ بعد إرسال اللقب، اكتب .تم لتأكيد تسجيله.',
        isPrimary ? '🌟 سيتم حفظ بياناتك وتسجيلك في الجروب الأساسي.' : '🔗 بعد التأكيد سيصلك رابط الجروب الأساسي في الخاص.',
        '',
        '✨ المشرفون مستثنون من استمارات التحقق.'
      ].join('\n');
      try {
        if (botPicture) await sock.sendMessage(jid, { image: { url: botPicture }, caption, mentions });
        else await sock.sendMessage(jid, { text: caption, mentions });
      } catch (error) {
        console.warn('Verification form send failed:', error?.message || error);
        await sock.sendMessage(jid, { text: caption, mentions });
      }
    }
    await sock.sendMessage(jid, { text: '📋 تم إرسال طلب تسجيل اللقب إلى ' + pendingMembers.length + ' عضو لم يسجلوا ألقابهم.' });
    return true;
  }

  if (cmd === '.تحديد' && ['الأساسي', 'الاستقبال'].includes(trimmed.split(/\s+/)[1])) {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '⚠️ استخدم الأمر داخل الجروب المراد تعيينه.' });
      return true;
    }
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعيين جروبات WABAM للمطور فقط.' });
      return true;
    }
    try {
      const metadata = await sock.groupMetadata(jid);
      const inviteCode = await sock.groupInviteCode(jid);
      db.communityGroups ||= {};
      const role = trimmed.split(/\s+/)[1] === 'الأساسي' ? 'primary' : 'welcome';
      db.communityGroups[role] = {
        id: jid,
        name: metadata.subject || (role === 'primary' ? 'الجروب الأساسي' : 'جروب الاستقبال'),
        link: 'https://chat.whatsapp.com/' + inviteCode,
        updatedAt: Date.now()
      };
      saveDB(db);
      await sock.sendMessage(jid, { text: '✅ تم تعيين هذا الجروب كـ' + (role === 'primary' ? 'الجروب الأساسي' : 'جروب الاستقبال') + '.\n🏷️ الاسم المحفوظ: ' + db.communityGroups[role].name + '\n🔗 تم حفظ رابط الدعوة.' });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر تعيين الجروب. تأكد أن البوت مشرف ويمكنه إنشاء رابط دعوة.' });
    }
    return true;
  }

  if (trimmed.startsWith('.تعديل القوانين')) {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '📜 استخدم أمر تعديل القوانين داخل المجموعة المطلوبة.' }, { quoted: m });
      return true;
    }
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعديل قوانين WABAM متاح للمطور فقط.' }, { quoted: m });
      return true;
    }
    const body = trimmed.slice('.تعديل القوانين'.length).trim();
    if (body === 'افتراضي' || body === 'استعادة') {
      db.groups[jid] ||= {};
      delete db.groups[jid].laws;
      saveDB(db);
      await sock.sendMessage(jid, { text: '♻️ تم استرجاع قوانين WABAM الافتراضية.' });
      return true;
    }
    const laws = body.split('|').map(x => x.trim()).filter(Boolean).slice(0, 20);
    if (!laws.length) {
      await sock.sendMessage(jid, { text: '✏️ اكتب القوانين بعد الأمر، وافصل بين كل قانون بعلامة |\nمثال: .تعديل القوانين 🤝 احترام الأعضاء | 🚫 ممنوع السب | 🔞 ممنوع +18\n♻️ لاستعادة القوانين الافتراضية: .تعديل القوانين افتراضي' });
      return true;
    }
    if (laws.some(law => law.length > 250)) {
      await sock.sendMessage(jid, { text: '⚠️ كل قانون يجب ألا يتجاوز 250 حرفًا.' });
      return true;
    }
    db.groups[jid] ||= {};
    db.groups[jid].laws = laws;
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تحديث قوانين هذه المجموعة بنجاح.\n📜 استخدم .قوانين لمعاينة القوانين الجديدة.' });
    return true;
  }

  if (cmd === '.قوانين') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '📜 أمر القوانين يعرض قوانين المجموعة، استخدمه داخل الجروب.' }, { quoted: m });
      return true;
    }
    const rest = trimmed.slice('.قوانين'.length).trim();
    if (rest.startsWith('تعديل')) {
      if (!isDeveloper(sender)) {
        await sock.sendMessage(jid, { text: '⛔ تعديل قوانين WABAM متاح للمطور فقط.' }, { quoted: m });
        return true;
      }
      const body = rest.slice('تعديل'.length).trim();
      const laws = body.split('|').map(x => x.trim()).filter(Boolean);
      if (!laws.length) {
        await sock.sendMessage(jid, { text: '✏️ اكتب القوانين بعد الأمر، وافصل بين كل قانون بعلامة |\nمثال: .تعديل القوانين 🤝 الاحترام | 🚫 ممنوع السب | 🔞 ممنوع +18' });
        return true;
      }
      db.groups[jid] ||= {};
      db.groups[jid].laws = laws.slice(0, 20);
      saveDB(db);
      await sock.sendMessage(jid, { text: '✅ تم تحديث قوانين هذه المجموعة بنجاح.' });
      return true;
    }
    if (rest === 'افتراضي') {
      if (!isDeveloper(sender)) {
        await sock.sendMessage(jid, { text: '⛔ إعادة القوانين الافتراضية للمطور فقط.' });
        return true;
      }
      db.groups[jid] ||= {};
      delete db.groups[jid].laws;
      saveDB(db);
      await sock.sendMessage(jid, { text: '♻️ تم استرجاع قوانين WABAM الافتراضية.' });
      return true;
    }
    const laws = db.groups[jid]?.laws || DEFAULT_LAWS;
    await sock.sendMessage(jid, { text: ['🌌 ═══ ⚖️ قوانين WABAM ⚖️ ═══', '', ...laws.map((law, i) => `${i + 1}️⃣ ${law}`), '', '🛡️ المخالفة قد تؤدي إلى تحذير أو كتم أو طرد حسب خطورتها.', '🌌 ═════════════════════'].join('\n') }, { quoted: m });
    return true;
  }

  if (cmd === '.كشف') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🔎 أمر كشف متاح داخل المجموعات. اعمل ردًا أو منشن للعضو.' });
      return true;
    }
    const target = getTargetJid(m);
    if (!target) {
      await sock.sendMessage(jid, { text: '👤 استخدم .كشف بالرد على العضو أو مع منشن.' });
      return true;
    }
    const user = getUser(target);
    const developer = isDeveloper(target);
    const groupMessages = Number(db.messageStats?.[jid]?.members?.[target] || 0);
    let admin = false;
    try {
      const meta = await sock.groupMetadata(jid);
      const member = meta.participants.find(p => p.id === target || p.lid === target || jidNumber(p.id) === jidNumber(target));
      admin = Boolean(member && ['admin', 'superadmin'].includes(member.admin));
    } catch {}
    await sock.sendMessage(jid, { text: [
      '🔎 ═══ كشف عضو ═══',
      '👤 الاسم: ' + (user.nickname || 'عضو جديد'),
      '📱 الرقم: ' + (user.whatsappNumber ? '+' + user.whatsappNumber : (String(target).endsWith('@s.whatsapp.net') ? '+' + target.split('@')[0].split(':')[0] : 'غير متاح')),
      '🆔 معرف واتساب: ' + (user.whatsappId || (String(target).endsWith('@lid') ? target : 'غير متاح')),
      '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[user.rank] || 'غير محددة')),
      '🛡️ الصفة: ' + (developer ? 'المطور' : admin ? 'مشرف المجموعة' : 'عضو'),
      '⭐ نقاط الخبرة: ' + Number(user.xp || 0),
      '⚠️ التحذيرات: ' + Number(user.warnings || 0),
      '💬 رسائل العضو في هذه المجموعة: ' + groupMessages,
      '🔎 ═══════════════'
    ].join('\n'), mentions: [target] });
    return true;
  }

  if (cmd === '.نقاطي') {
    const user = getUser(sender);
    await sock.sendMessage(jid, { text: `⭐ نقاط خبرتك: ${Number(user.xp || 0)} XP\n🏅 رتبتك: ${isDeveloper(sender) ? 'المطور 👑' : (ranks[user.rank] || '🌑 البداية')}\n💬 رسائلك في هذه المجموعة: ${Number(db.messageStats?.[jid]?.members?.[sender] || 0)}` });
    return true;
  }

  if (cmd === '.متصدرين') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🏆 قائمة المتصدرين متاحة داخل المجموعة فقط.' });
      return true;
    }
    const members = Object.entries(db.messageStats?.[jid]?.members || {}).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const lines = members.length ? members.map(([id, count], i) => `${['🥇','🥈','🥉'][i] || '🏅'} ${i + 1}. ${mention(id)} — ${count} رسالة`) : ['📭 لا توجد إحصائيات كافية بعد.'];
    await sock.sendMessage(jid, { text: '🏆 أفضل 10 أعضاء نشاطًا\n━━━━━━━━━━━━\n' + lines.join('\n'), mentions: members.map(([id]) => id) });
    return true;
  }

  if (cmd === '.انجازاتي') {
    const user = getUser(sender);
    const groupCount = Number(db.messageStats?.[jid]?.members?.[sender] || 0);
    const daily = Number(db.messageStats?.[jid]?.daily?.[dayKey()]?.members?.[sender] || 0);
    await sock.sendMessage(jid, { text: `🏅 ═══ إنجازاتي ═══\n💬 رسائل في المجموعة: ${groupCount}\n📅 رسائل اليوم: ${daily}\n⭐ نقاط الخبرة: ${Number(user.xp || 0)}\n👑 الرتبة: ${isDeveloper(sender) ? 'المطور' : (ranks[user.rank] || 'البداية')}\n⚠️ التحذيرات: ${Number(user.warnings || 0)}\n🏅 ═════════════` });
    return true;
  }

  if (cmd === '.مكافأة') {
    const user = getUser(sender);
    if (user.dailyRewardDate === dayKey()) {
      await sock.sendMessage(jid, { text: '⏳ استلمت مكافأتك اليومية بالفعل. ارجع بكرة!' });
      return true;
    }
    const reward = 20;
    user.wallet = Number(user.wallet || 0) + reward;
    user.dailyRewardDate = dayKey();
    db.users[sender] = user;
    saveDB(db);
    await sock.sendMessage(jid, { text: `🎁 مبروك! استلمت مكافأتك اليومية: ${reward} ج\n💵 رصيد محفظتك: ${user.wallet} ج` });
    return true;
  }

  if (cmd === '.ترحيب') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '👋 استخدم .ترحيب تشغيل أو .ترحيب إيقاف داخل المجموعة.' });
      return true;
    }
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ تشغيل الترحيب وإيقافه للمشرفين أو المطور فقط.' });
      return true;
    }
    const value = trimmed.split(/\s+/)[1];
    if (!['تشغيل', 'ايقاف', 'إيقاف'].includes(value || '')) {
      await sock.sendMessage(jid, { text: '👋 الاستخدام: .ترحيب تشغيل أو .ترحيب إيقاف' });
      return true;
    }
    db.groups[jid] ||= {};
    db.groups[jid].welcomeEnabled = value === 'تشغيل';
    saveDB(db);
    await sock.sendMessage(jid, { text: value === 'تشغيل' ? '🎉 تم تشغيل رسائل الترحيب.' : '🔕 تم إيقاف رسائل الترحيب.' });
    return true;
  }

  if (cmd === '.رابط') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🔗 أمر الرابط يعمل داخل المجموعة فقط.' });
      return true;
    }
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ رابط الدعوة للمشرفين والمطور فقط.' });
      return true;
    }
    try {
      const code = await sock.groupInviteCode(jid);
      await sock.sendMessage(jid, { text: '🔗 رابط دعوة المجموعة:\nhttps://chat.whatsapp.com/' + code });
    } catch {
      await sock.sendMessage(jid, { text: '❌ تعذر جلب رابط الدعوة. تأكد من صلاحيات البوت.' });
    }
    return true;
  }

  if (cmd === '.تنظيف') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🧹 أمر التنظيف يعمل داخل المجموعة فقط.' });
      return true;
    }
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ التنظيف للمشرفين أو المطور فقط.' });
      return true;
    }
    const amount = Math.max(1, Math.min(50, Number(trimmed.split(/\s+/)[1]) || 10));
    const { cleanTrackedMessages } = await import('../system/messageTracker.js');
    const deleted = await cleanTrackedMessages(sock, jid, amount);
    await sock.sendMessage(jid, { text: `🧹 تم حذف ${deleted} من آخر رسائل WABAM المسجلة.` });
    return true;
  }

  if (cmd === '.ممنوعات') {
    const words = db.blockedWords || [];
    const emojis = db.blockedEmojis || [];
    await sock.sendMessage(jid, { text: '🚫 قائمة الممنوعات\n' + (words.length ? '📝 الكلمات: ' + words.join('، ') : '📝 لا توجد كلمات مضافة.') + '\n' + (emojis.length ? '😀 الرموز: ' + emojis.join('، ') : '😀 لا توجد رموز ممنوعة.') });
    return true;
  }

  if (cmd === '.سؤال') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🍥 أسئلة الأنمي متاحة داخل المجموعات فقط.' });
      return true;
    }
    const current = activeQuestions.get(jid);
    if (current) {
      await sock.sendMessage(jid, { text: '⏳ يوجد سؤال أنمي جارٍ. استخدم .اجابة إجابتك أو انتظر كشف الحل.' });
      return true;
    }
    const question = questions[Math.floor(Math.random() * questions.length)];
    const entry = { question, timer: null };
    activeQuestions.set(jid, entry);
    await sock.sendMessage(jid, { text: `🍥 تحدي الأنمي\n❓ ${question.q}\n✍️ أول إجابة صحيحة تفوز! استخدم: .اجابة اسم الشخصية` });
    entry.timer = setTimeout(async () => {
      if (activeQuestions.get(jid) !== entry) return;
      activeQuestions.delete(jid);
      await sock.sendMessage(jid, { text: '⏰ انتهى وقت السؤال. الإجابة: ' + question.a[0] });
    }, 60_000);
    return true;
  }

  if (cmd === '.اجابة') {
    const current = activeQuestions.get(jid);
    if (!current) {
      await sock.sendMessage(jid, { text: '❓ لا يوجد سؤال أنمي حاليًا. اكتب .سؤال لبدء سؤال جديد.' });
      return true;
    }
    const answer = trimmed.slice('.اجابة'.length).trim();
    if (!answer) {
      await sock.sendMessage(jid, { text: '✍️ اكتب إجابتك بعد الأمر: .اجابة اسم الشخصية' });
      return true;
    }
    if (current.question.a.some(value => normalize(value) === normalize(answer))) {
      clearTimeout(current.timer);
      activeQuestions.delete(jid);
      const user = getUser(sender);
      user.wallet = Number(user.wallet || 0) + 10;
      saveDB(db);
      await sock.sendMessage(jid, { text: `🏆 إجابة صحيحة يا ${mention(sender)}!\n🍥 الإجابة: ${current.question.a[0]}\n🎁 جائزتك: 10 ج`, mentions: [sender] });
    } else {
      await sock.sendMessage(jid, { text: '❌ إجابة غير صحيحة، حاول مرة أخرى!' });
    }
    return true;
  }

  return false;
}
