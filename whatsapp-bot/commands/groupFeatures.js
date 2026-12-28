import fs from 'node:fs/promises';
import path from 'node:path';
import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid, jidNumber } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper } from '../utils/permissions.js';
import { communityGroupsAreDistinct, conflictsWithOtherCommunityRole } from '../utils/communityGroups.js';

const DEFAULT_LAWS = [
  '🤝 احترام جميع الأعضاء ومنع السب والإهانة والتنمر.',
  '🚫 ممنوع الشتائم والألفاظ البذيئة.',
  '🔞 ممنوع الملصقات والصور والفيديوهات +18 أو الإباحية.',
  '⛔ ممنوع نشر أي محتوى جنسي أو غير لائق.',
  '🛑 ممنوع التحرش أو مضايقة أي عضو.',
  '📵 ممنوع السبام وتكرار الرسائل وإغراق المجموعة.',
  '🔗 ممنوع نشر الروابط والإعلانات دون إذن الإدارة.',
  '🛡️ احترام المشرفين وقرارات إدارة المجموعة.',
  '🌀 الالتزام بموضوع المجموعة وعدم إثارة المشاكل.'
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


async function cleanHostingTempFiles() {
  const dataRoot = path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.');
  const projectRoot = path.resolve('.');
  const relativeTargets = ['tmp', 'temp', 'cache', '.cache', 'media-cache', 'node_modules/.cache', 'downloads/tmp', 'media/tmp'];
  const targets = new Set();
  for (const root of new Set([dataRoot, projectRoot])) {
    for (const relative of relativeTargets) targets.add(path.resolve(root, relative));
  }
  const protectedRoots = [
    path.resolve(dataRoot, 'instances'),
    path.resolve(dataRoot, 'database'),
    path.resolve(process.env.DB_FILE ? path.dirname(process.env.DB_FILE) : path.join(dataRoot, 'database')),
    path.resolve(dataRoot, 'welcome-profiles'),
    path.resolve(dataRoot, 'anime-library.json')
  ];
  const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
  let removedFiles = 0, removedBytes = 0, cleanedDirs = 0;
  async function clearDirectory(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const target = path.join(dir, entry.name);
      if (protectedRoots.some(root => inside(target, root) || inside(root, target))) continue;
      const stat = await fs.lstat(target);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        await clearDirectory(target);
        await fs.rmdir(target).catch(() => {});
      } else {
        removedBytes += stat.size || 0;
        removedFiles++;
        await fs.rm(target, { force: true, recursive: false });
      }
    }
    cleanedDirs++;
  }
  for (const target of targets) {
    if (protectedRoots.some(root => inside(target, root) || inside(root, target))) continue;
    try {
      const stat = await fs.lstat(target);
      if (!stat.isDirectory() || stat.isSymbolicLink()) continue;
      await clearDirectory(target);
    } catch (error) {
      if (error?.code !== 'ENOENT') console.warn('Hosting cleanup skipped:', target, error?.message || error);
    }
  }
  return { removedFiles, removedBytes, cleanedDirs };
}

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
    '🌀 دعوة من WABAM للاشتراك في الباقة الإسلامية',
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
    '🌀 دعوة من WABAM للاشتراك في الباقة الإسلامية',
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
    if (!await canManage(sock, jid, sender)) {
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
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر دعوات الباقات للمطور أو مشرفي الجروب فقط.' }, { quoted: m });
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

  if (cmd === '.تحقق' && trimmed === '.تحقق') {
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر التحقق متاح لمشرفي المجموعة أو المطور.' }, { quoted: m });
      return true;
    }
    const primaryId = db.communityGroups?.primary?.id;
    const receptionId = db.communityGroups?.welcome?.id;
    if (!primaryId || !receptionId) {
      await sock.sendMessage(jid, { text: '⚠️ عيّن الجروب الأساسي والاستقبال أولًا باستخدام .تحديد الأساسي و.تحديد الاستقبال.' }, { quoted: m });
      return true;
    }
    if (!communityGroupsAreDistinct(db)) {
      await sock.sendMessage(jid, { text: '⛔ الجروب الأساسي والاستقبال متطابقان في الإعدادات. لن أحذف أي أعضاء. عيّن جروبين مختلفين بالأمرين .تحديد الأساسي و.تحديد الاستقبال.' }, { quoted: m });
      return true;
    }
    if (jid !== primaryId && jid !== receptionId) {
      await sock.sendMessage(jid, { text: '⚠️ استخدم .تحقق داخل الجروب الأساسي أو جروب الاستقبال المحدد.' }, { quoted: m });
      return true;
    }
    let primaryMeta, receptionMeta;
    try {
      [primaryMeta, receptionMeta] = await Promise.all([sock.groupMetadata(primaryId), sock.groupMetadata(receptionId)]);
    } catch {
      await sock.sendMessage(jid, { text: '❌ تعذر قراءة أعضاء الأساسي أو الاستقبال. تأكد أن البوت ما زال عضوًا في الجروبين.' }, { quoted: m });
      return true;
    }
    const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    const aliasesOf = p => [p.phoneNumber, p.id, p.lid].filter(Boolean).map(String);
    const keysOf = p => {
      const keys = new Set(aliasesOf(p));
      for (const alias of aliasesOf(p)) { const n = digits(alias); if (n) keys.add('n:' + n); }
      return keys;
    };
    const botIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(String));
    const botNumbers = new Set([sock.user?.id, sock.user?.lid].map(digits).filter(Boolean));
    const receptionByKey = new Map();
    for (const member of receptionMeta.participants || []) {
      const aliases = aliasesOf(member), number = aliases.map(digits).find(Boolean);
      if (!number || aliases.some(x => botIds.has(x)) || botNumbers.has(number)) continue;
      for (const key of keysOf(member)) if (!receptionByKey.has(key)) receptionByKey.set(key, member);
    }
    const duplicates = [], duplicateReceptionIds = new Set();
    for (const member of primaryMeta.participants || []) {
      const aliases = aliasesOf(member), number = aliases.map(digits).find(Boolean);
      if (!number || aliases.some(x => botIds.has(x)) || botNumbers.has(number)) continue;
      const receptionMember = [...keysOf(member)].map(key => receptionByKey.get(key)).find(Boolean);
      if (!receptionMember) continue;
      const target = receptionMember.id || receptionMember.phoneNumber || receptionMember.lid;
      if (target) {
        duplicates.push({ target, number, admin: receptionMember.admin });
        duplicateReceptionIds.add(String(target));
      }
    }
    let removed = 0, failed = 0, protectedAdmins = 0;
    for (const member of duplicates) {
      if (['admin', 'superadmin'].includes(member.admin)) { protectedAdmins++; continue; }
      try {
        // إزالة العضو من الاستقبال فقط؛ لا يتم تعديل عضوية الأساسي.
        await sock.groupParticipantsUpdate(receptionId, [member.target], 'remove');
        removed++;
      } catch (error) {
        failed++;
        console.warn('WABAM duplicate reception cleanup failed:', member.number, error?.message || error);
      }
    }
    const unregistered = [];
    for (const participant of receptionMeta.participants || []) {
      const aliases = aliasesOf(participant), number = aliases.map(digits).find(Boolean);
      if (!number || aliases.some(x => botIds.has(x)) || botNumbers.has(number)) continue;
      const target = participant.id || participant.phoneNumber || participant.lid;
      if (target && duplicateReceptionIds.has(String(target))) continue;
      const saved = Object.entries(db.users || {}).find(([id]) => aliases.includes(id) || digits(id) === number)?.[1];
      const nickname = String(saved?.nickname || '').trim();
      if (!nickname || nickname === 'عضو جديد') {
        const mentionJid = participant.phoneNumber || participant.id || participant.lid;
        if (mentionJid) unregistered.push({ mentionJid, number });
      }
    }
    if (unregistered.length) {
      for (let i = 0; i < unregistered.length; i += 20) {
        const batch = unregistered.slice(i, i + 20);
        await sock.sendMessage(receptionId, {
          text: '> 📝 الأعضاء دول محتاجين يسجلوا ألقابهم:\n\n' +
            batch.map(x => '👤 @' + x.number + ' — اكتب .لقبي لقبك').join('\n') +
            '\n\n> اكتب الأمر واللقب في نفس الرسالة، مثال: .لقبي مالك',
          mentions: batch.map(x => x.mentionJid)
        });
      }
    } else {
      await sock.sendMessage(receptionId, { text: '> ✅ كل أعضاء الاستقبال المتبقين لديهم ألقاب مسجلة.' });
    }
    await sock.sendMessage(jid, {
      text: '> 🔎 انتهى فحص الجروبين.\n' +
        '🔁 أعضاء مكرّرون بين الجروبين: ' + duplicates.length + '\n' +
        '🚪 تم طردهم من الاستقبال فقط: ' + removed + '\n' +
        '🏠 ظلّوا في الأساسي: ' + removed + '\n' +
        (protectedAdmins ? '🛡️ مشرفون في الاستقبال لم يتم طردهم: ' + protectedAdmins + '\n' : '') +
        (failed ? '⚠️ تعذّر طردهم من الاستقبال: ' + failed + '\n' : '') +
        '🏷️ أعضاء الاستقبال المطلوب منهم تسجيل لقب: ' + unregistered.length
    }, { quoted: m });
    return true;
  }

  if (cmd === '.تحديد' && ['الأساسي', 'الاستقبال'].includes(trimmed.split(/\s+/)[1])) {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '⚠️ استخدم الأمر داخل الجروب المراد تعيينه.' });
      return true;
    }
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعيين جروبات WABAM متاح لمشرفي هذه المجموعة أو مطوري WABAM المعتمدين فقط.' }, { quoted: m });
      return true;
    }
    const role = trimmed.split(/\s+/)[1] === 'الأساسي' ? 'primary' : 'welcome';
    if (conflictsWithOtherCommunityRole(db, role, jid)) {
      await sock.sendMessage(jid, { text: '⛔ لا يمكن استخدام المجموعة نفسها كأساسي واستقبال. اختر مجموعة مختلفة.' }, { quoted: m });
      return true;
    }
    try {
      const metadata = await sock.groupMetadata(jid);
      const inviteCode = await sock.groupInviteCode(jid);
      db.communityGroups ||= {};
      db.communityGroups[role] = {
        id: jid,
        name: metadata.subject || (role === 'primary' ? 'الجروب الأساسي' : 'جروب الاستقبال'),
        link: 'https://chat.whatsapp.com/' + inviteCode,
        updatedAt: Date.now()
      };
      saveDB(db);
      const setupReady = communityGroupsAreDistinct(db);
      const statusMessage = setupReady
        ? '\n\n🟢 تم تحديد الأساسي والاستقبال بشكل صحيح. نظام المجموعتين أصبح مفعّلًا.'
        : '\n\n⏳ النظام لم يبدأ بعد. ما زال مطلوبًا تحديد ' +
          (db.communityGroups?.primary?.id ? 'جروب الاستقبال' : 'الجروب الأساسي') +
          ' من داخل المجموعة الأخرى باستخدام أمر التحديد المناسب.';
      await sock.sendMessage(jid, { text: '✅ تم تعيين هذا الجروب كـ' + (role === 'primary' ? 'الجروب الأساسي' : 'جروب الاستقبال') + '.\n🏷️ الاسم المحفوظ: ' + db.communityGroups[role].name + '\n🔗 تم حفظ رابط الدعوة.' + statusMessage });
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
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ تعديل القوانين متاح لمشرفي المجموعة أو المطور.' }, { quoted: m });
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

  if (cmd === '.قوانين' || cmd === '.القوانين') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '📜 أمر القوانين يعرض قوانين المجموعة، استخدمه داخل الجروب.' }, { quoted: m });
      return true;
    }
    const rest = trimmed.slice(cmd.length).trim();
    if (rest.startsWith('تعديل')) {
      if (!await canManage(sock, jid, sender)) {
        await sock.sendMessage(jid, { text: '⛔ تعديل القوانين متاح لمشرفي المجموعة أو المطور.' }, { quoted: m });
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
      if (!await canManage(sock, jid, sender)) {
        await sock.sendMessage(jid, { text: '⛔ إعادة القوانين متاحة لمشرفي المجموعة أو المطور.' });
        return true;
      }
      db.groups[jid] ||= {};
      delete db.groups[jid].laws;
      saveDB(db);
      await sock.sendMessage(jid, { text: '♻️ تم استرجاع قوانين WABAM الافتراضية.' });
      return true;
    }
    const laws = db.groups[jid]?.laws || DEFAULT_LAWS;
    await sock.sendMessage(jid, { text: ['🌀 ═══ ⚖️ قوانين WABAM ⚖️ ═══', '', ...laws.map((law, i) => `${i + 1}️⃣ ${law}`), '', '🛡️ المخالفة قد تؤدي إلى تحذير أو كتم أو طرد حسب خطورتها.', '🌀 ═════════════════════'].join('\n') }, { quoted: m });
    return true;
  }

  if (cmd === '.نقاطي') {
    const user = getUser(sender);
    await sock.sendMessage(jid, { text: `⭐ نقاط خبرتك: ${isDeveloper(sender) ? '∞' : Number(user.xp || 0)} XP\n🏅 رتبتك: ${isDeveloper(sender) ? 'المطور 👑' : (ranks[user.rank] || '🌑 البداية')}\n💬 رسائلك في هذه المجموعة: ${Number(db.messageStats?.[jid]?.members?.[sender] || 0)}` });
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
    await sock.sendMessage(jid, { text: `🏅 ═══ إنجازاتي ═══\n💬 رسائل في المجموعة: ${groupCount}\n📅 رسائل اليوم: ${daily}\n⭐ نقاط الخبرة: ${isDeveloper(sender) ? '∞' : Number(user.xp || 0)}\n👑 الرتبة: ${isDeveloper(sender) ? 'المطور' : (ranks[user.rank] || 'البداية')}\n⚠️ التحذيرات: ${Number(user.warnings || 0)}\n🏅 ═════════════` });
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
    await sock.sendMessage(jid, { text: value === 'تشغيل' ? '🎉 تم تشغيل الترحيب لهذه المجموعة.' : '🔕 تم إيقاف الترحيب لهذه المجموعة.' });
    return true;
  }

  if (cmd === '.رابط') {
    if (!isGroup(jid)) {
      await sock.sendMessage(jid, { text: '🔗 أمر الرابط يعمل داخل المجموعة فقط.' });
      return true;
    }
    if (!await canManage(sock, jid, sender)) {
      await sock.sendMessage(jid, { text: '⛔ جلب رابط المجموعة متاح لمشرفي المجموعة أو المطور.' });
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
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تنظيف ملفات الاستضافة مخصص للمطور فقط.' }, { quoted: m });
      return true;
    }
    const result = await cleanHostingTempFiles();
    const mb = (result.removedBytes / (1024 * 1024)).toFixed(2);
    await sock.sendMessage(jid, {
      text: '🧹 تنظيف ملفات الاستضافة اكتمل.\n📁 المجلدات المؤقتة المفحوصة: ' + result.cleanedDirs +
        '\n🗑️ الملفات المحذوفة: ' + result.removedFiles +
        '\n💾 المساحة المحررة تقريبًا: ' + mb + ' MB' +
        '\n🛡️ لم يتم لمس جلسات واتساب أو قواعد البيانات أو ملفات الأعضاء.'
    }, { quoted: m });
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
