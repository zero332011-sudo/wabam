import { randomBytes } from 'node:crypto';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';
import { hasSonPermission } from '../../utils/sonPermissions.js';

export const SON_ANNOUNCEMENT_COMMANDS = [
  '.إعلان جديد', '.جدولة إعلان', '.إعلاناتي', '.تعديل إعلان', '.حذف إعلان',
  '.نشر إعلان', '.إيقاف إعلان', '.قوالب الإعلان', '.قالب جديد', '.رسالة جماعية',
  '.رسالة للأعضاء الجدد', '.رسالة للمشرفين', '.تنبيه جماعي', '.تنبيه مجدول',
  '.لوحة الإعلانات', '.تثبيت إعلان', '.إلغاء إعلان مثبت', '.أرشيف الإعلانات',
  '.موضوع نقاش', '.مواضيع النقاش', '.فتح نقاش', '.إغلاق نقاش', '.تلخيص نقاش',
  '.قواعد النقاش', '.اقتراح موضوع'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1200);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + randomBytes(3).toString('hex').toUpperCase();
const commandOf = text => [...SON_ANNOUNCEMENT_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const ensureGroup = (db, jid) => { db.groups ||= {}; db.groups[jid] ||= {}; return db.groups[jid]; };
async function isGroupAdmin(sock, jid, sender) {
  if (isDeveloper(sender) || hasSonPermission(getDB(), jid, sender, 'announcement.manage')) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value => sameUser(value, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}
const scheduleFor = user => {
  user.schedule ||= {};
  user.schedule.scheduledMessages = Array.isArray(user.schedule.scheduledMessages) ? user.schedule.scheduledMessages : [];
  return user.schedule;
};

export async function sonAnnouncementCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('📢 أوامر الإعلانات والنقاش تعمل داخل مجموعات واتساب.'); return true; }
  const db = getDB();
  const group = ensureGroup(db, jid);
  group.sonAnnouncements = Array.isArray(group.sonAnnouncements) ? group.sonAnnouncements : [];
  group.sonAnnouncementTemplates = Array.isArray(group.sonAnnouncementTemplates) ? group.sonAnnouncementTemplates : [];
  group.sonTopics = Array.isArray(group.sonTopics) ? group.sonTopics : [];
  group.sonTopicSuggestions = Array.isArray(group.sonTopicSuggestions) ? group.sonTopicSuggestions : [];
  const announcements = group.sonAnnouncements;
  const announcementBy = key => announcements.find(item => item.id.toLowerCase() === String(key || '').toLowerCase());
  const scheduledEntry = announcement => {
    if (!announcement?.scheduledMessageId) return null;
    for (const user of Object.values(db.users || {})) {
      const item = user.schedule?.scheduledMessages?.find(value => value.id === announcement.scheduledMessageId);
      if (item) return item;
    }
    return null;
  };
  const cancelScheduledEntry = announcement => {
    const item = scheduledEntry(announcement);
    if (item && !item.sentAt) { item.sentAt = Date.now(); item.cancelled = true; }
  };
  const topicBy = key => group.sonTopics.find(item => item.id.toLowerCase() === String(key || '').toLowerCase());
  const persist = async body => { saveDB(db); await send(body); };
  const [key, second, third] = split(args);
  const announcement = announcementBy(key);
  const topic = topicBy(key);
  const manage = await isGroupAdmin(sock, jid, sender);

  if (command === '.إعلان جديد') {
    const [title, body] = split(args);
    if (!title || !body) { await send('الصيغة: .إعلان جديد عنوان الإعلان | نص الإعلان'); return true; }
    const item = { id: makeId('ann'), title, body, createdBy: sender, createdAt: Date.now(), status: 'draft', scheduledAt: null, publishedAt: null };
    announcements.push(item);
    await persist('📝 تم حفظ الإعلان كمسودة. رقمه: ' + item.id);
    return true;
  }

  if (command === '.قالب جديد') {
    const [title, body] = split(args);
    if (!title || !body) { await send('الصيغة: .قالب جديد اسم القالب | نص القالب'); return true; }
    if (!manage) { await send('⛔ إنشاء قوالب الإعلانات متاح لمشرفي المجموعة فقط.'); return true; }
    group.sonAnnouncementTemplates.push({ id: makeId('tpl'), title, body, createdBy: sender, createdAt: Date.now() });
    await persist('✅ تم حفظ قالب الإعلان «' + title + '».');
    return true;
  }

  if (command === '.قوالب الإعلان') {
    await send('🧩 『 قوالب الإعلان 』\n' +
      (group.sonAnnouncementTemplates.length ? group.sonAnnouncementTemplates.map((item, i) =>
        (i + 1) + '. [' + item.id + '] ' + item.title).join('\n') : 'لا توجد قوالب محفوظة.'));
    return true;
  }

  if (command === '.إعلاناتي') {
    const items = announcements.filter(item => sameUser(item.createdBy, sender));
    await send('📢 『 إعلاناتي 』\n' +
      (items.length ? items.slice(-20).reverse().map(item =>
        '[' + item.id + '] ' + item.title + ' — ' + item.status).join('\n') : 'لم تنشئ إعلانات بعد.'));
    return true;
  }

  if (command === '.أرشيف الإعلانات') {
    const archived = announcements.filter(item => item.status === 'archived');
    await send('🗄️ 『 أرشيف الإعلانات 』\n' +
      (archived.length ? archived.slice(-20).reverse().map(item => '[' + item.id + '] ' + item.title).join('\n') : 'الأرشيف فارغ.'));
    return true;
  }

  if (command === '.لوحة الإعلانات') {
    const count = status => announcements.filter(item => item.status === status).length;
    await send('📊 『 لوحة الإعلانات 』\nالمسودات: ' + count('draft') +
      '\nالمجدولة: ' + count('scheduled') + '\nالمنشورة: ' + count('published') +
      '\nالمتوقفة: ' + count('paused') + '\nالمؤرشفة: ' + count('archived') +
      '\nالإعلان المميز: ' + (group.sonPinnedAnnouncement || 'لا يوجد'));
    return true;
  }

  if (command === '.رسالة جماعية') {
    if (!manage) { await send('⛔ الرسالة الجماعية متاحة لمشرفي المجموعة فقط.'); return true; }
    if (!args) { await send('اكتب نص الرسالة بعد الأمر.'); return true; }
    await send('📣 ' + args);
    return true;
  }

  if (command === '.رسالة للأعضاء الجدد') {
    if (!manage) { await send('⛔ تعديل رسالة الترحيب متاح لمشرفي المجموعة فقط.'); return true; }
    if (!args) { await send('اكتب رسالة الترحيب. يمكنك استخدام {name} و{nickname} و{group}.'); return true; }
    group.welcomeMessage = args;
    await persist('👋 تم حفظ رسالة الترحيب للأعضاء الجدد. ستظهر مع رسالة الانضمام التالية.');
    return true;
  }

  if (command === '.رسالة للمشرفين' || command === '.تنبيه جماعي') {
    if (!manage) { await send('⛔ هذا التنبيه متاح لمشرفي المجموعة فقط.'); return true; }
    if (!args) { await send('اكتب نص التنبيه بعد الأمر.'); return true; }
    let metadata;
    try { metadata = await sock.groupMetadata(jid); }
    catch { await send('❌ تعذر قراءة قائمة أعضاء المجموعة.'); return true; }
    const selected = command === '.رسالة للمشرفين'
      ? (metadata.participants || []).filter(item => ['admin', 'superadmin'].includes(item.admin))
      : (metadata.participants || []).slice(0, 100);
    const recipients = selected.map(item => item.id || item.lid || item.phoneNumber).filter(Boolean);
    await send((command === '.رسالة للمشرفين' ? '🛡️ تنبيه للمشرفين\n' : '📢 تنبيه جماعي\n') + args +
      (recipients.length ? '\n\n' + recipients.map(mention).join(' ') : ''),
      { mentions: recipients });
    return true;
  }

  if (command === '.تنبيه مجدول') {
    if (!manage) { await send('⛔ جدولة التنبيهات متاحة لمشرفي المجموعة فقط.'); return true; }
    const separator = args.indexOf('|');
    const body = separator >= 0 ? clean(args.slice(0, separator)) : '';
    const dueAt = separator >= 0 ? new Date(args.slice(separator + 1).trim()).getTime() : NaN;
    if (!body || !Number.isFinite(dueAt) || dueAt <= Date.now()) { await send('الصيغة: .تنبيه مجدول نص التنبيه | 2027-01-15 18:00'); return true; }
    const user = getUser(sender);
    const schedule = scheduleFor(user);
    const item = { id: makeId('alert'), title: '📢 تنبيه مجدول\n' + body, dueAt, chatJid: jid,
      instanceId: String(process.env.INSTANCE_NUMBER || sock.user?.id || 'default'), createdAt: Date.now(), sentAt: null };
    schedule.scheduledMessages.push(item);
    await persist('⏰ تم جدولة التنبيه. رقمه: ' + item.id);
    return true;
  }

  if (command === '.موضوع نقاش' || command === '.اقتراح موضوع') {
    const [title, description] = split(args);
    if (!title) { await send(command === '.موضوع نقاش' ? 'الصيغة: .موضوع نقاش عنوان الموضوع | وصف مختصر' : 'اكتب اقتراح الموضوع.'); return true; }
    if (command === '.اقتراح موضوع') {
      group.sonTopicSuggestions.push({ id: makeId('suggest'), title, description: description || '', by: sender, at: Date.now(), status: 'pending' });
      await persist('💡 تم حفظ اقتراح الموضوع للمراجعة.');
    } else {
      const item = { id: makeId('topic'), title, description: description || '', by: sender, createdAt: Date.now(), status: 'open' };
      group.sonTopics.push(item);
      await persist('💬 تم فتح موضوع النقاش «' + title + '». رقمه: ' + item.id);
    }
    return true;
  }

  if (command === '.مواضيع النقاش') {
    await send('💬 『 مواضيع النقاش 』\n' +
      (group.sonTopics.length ? group.sonTopics.slice(-20).reverse().map(item =>
        '[' + item.id + '] ' + item.title + ' — ' + item.status).join('\n') : 'لا توجد مواضيع نقاش بعد.'));
    return true;
  }

  if (command === '.قواعد النقاش') {
    const rules = Array.isArray(group.sonDiscussionRules) ? group.sonDiscussionRules : [
      'احترام آراء الآخرين دون إساءة أو تنمر.',
      'ناقش الفكرة ولا تهاجم صاحبها.',
      'تجنب الرسائل المتكررة والخروج عن الموضوع.',
      'لا تنشر معلومات شخصية أو روابط ضارة.'
    ];
    await send('📜 『 قواعد النقاش 』\n' + rules.map((rule, i) => (i + 1) + '. ' + rule).join('\n'));
    return true;
  }

  if (command === '.فتح نقاش' || command === '.إغلاق نقاش' || command === '.تلخيص نقاش') {
    if (!topic) { await send('اكتب رقم الموضوع. استخدم .مواضيع النقاش لعرض المواضيع.'); return true; }
    if (command === '.تلخيص نقاش') {
      await send('🧾 『 ملخص النقاش 』\n' + topic.title + '\n' + (topic.description || 'لا يوجد وصف إضافي.') +
        '\nالحالة: ' + topic.status + '\nتاريخ الإنشاء: ' + new Date(topic.createdAt).toLocaleString('ar-EG'));
      return true;
    }
    if (!manage && !sameUser(topic.by, sender)) { await send('⛔ فتح أو إغلاق النقاش متاح لمنشئ الموضوع أو مشرفي المجموعة.'); return true; }
    topic.status = command === '.فتح نقاش' ? 'open' : 'closed';
    await persist(command === '.فتح نقاش' ? '🟢 تم فتح النقاش.' : '🔒 تم إغلاق النقاش.');
    return true;
  }

  if (command === '.جدولة إعلان') {
    const [id, rawDate] = split(args);
    const item = announcementBy(id);
    const dueAt = new Date(rawDate).getTime();
    if (!item || !Number.isFinite(dueAt) || dueAt <= Date.now()) { await send('الصيغة: .جدولة إعلان رقم الإعلان | 2027-01-15 18:00'); return true; }
    if (!manage && !sameUser(item.createdBy, sender)) { await send('⛔ لا يمكنك جدولة إعلان لا تملكه.'); return true; }
    cancelScheduledEntry(item);
    const user = getUser(sender);
    const schedule = scheduleFor(user);
    const scheduled = {
      id: makeId('annmsg'), title: '📢 ' + item.title + '\n\n' + item.body, dueAt, chatJid: jid,
      instanceId: String(process.env.INSTANCE_NUMBER || sock.user?.id || 'default'),
      createdAt: Date.now(), sentAt: null, announcementId: item.id, groupJid: jid
    };
    schedule.scheduledMessages.push(scheduled);
    item.status = 'scheduled';
    item.scheduledAt = dueAt;
    item.scheduledMessageId = scheduled.id;
    await persist('⏰ تمت جدولة الإعلان «' + item.title + '» ليُنشر تلقائيًا في ' + new Date(dueAt).toLocaleString('ar-EG') + '.');
    return true;
  }

  if (command === '.إلغاء إعلان مثبت') {
    if (!manage) { await send('⛔ إلغاء تمييز الإعلان متاح لمشرفي المجموعة فقط.'); return true; }
    group.sonPinnedAnnouncement = null;
    await persist('تم إلغاء تمييز الإعلان في لوحة البوت.');
    return true;
  }

  if (!announcement) { await send('❌ الإعلان غير موجود. استخدم .إعلاناتي لعرض الإعلانات.'); return true; }
  if (!manage && !sameUser(announcement.createdBy, sender)) { await send('⛔ هذا الإعلان ليس ضمن صلاحياتك.'); return true; }

  if (command === '.تعديل إعلان') {
    const [id, title, body] = split(args);
    if (!title || !body) { await send('الصيغة: .تعديل إعلان رقم الإعلان | العنوان الجديد | النص الجديد'); return true; }
    announcement.title = title; announcement.body = body; announcement.updatedAt = Date.now();
    const scheduled = scheduledEntry(announcement);
    if (scheduled && !scheduled.sentAt) scheduled.title = '📢 ' + title + '\\n\\n' + body;
    await persist('✏️ تم تعديل الإعلان.');
    return true;
  }
  if (command === '.حذف إعلان') {
    cancelScheduledEntry(announcement);
    announcement.status = 'archived'; announcement.archivedAt = Date.now();
    await persist('🗄️ تم نقل الإعلان إلى الأرشيف.');
    return true;
  }
  if (command === '.نشر إعلان') {
    if (!manage) { await send('⛔ نشر الإعلانات متاح لمشرفي المجموعة فقط.'); return true; }
    if (announcement.status === 'archived') { await send('⚠️ لا يمكن نشر إعلان مؤرشف.'); return true; }
    await send('📢 『 ' + announcement.title + ' 』\n' + announcement.body);
    announcement.status = 'published'; announcement.publishedAt = Date.now();
    await persist('✅ تم نشر الإعلان.');
    return true;
  }
  if (command === '.إيقاف إعلان') {
    if (!manage) { await send('⛔ إيقاف الإعلانات متاح لمشرفي المجموعة فقط.'); return true; }
    cancelScheduledEntry(announcement);
    announcement.status = 'paused';
    await persist('⏸️ تم إيقاف الإعلان.');
    return true;
  }
  if (command === '.تثبيت إعلان') {
    if (!manage) { await send('⛔ تمييز الإعلان متاح لمشرفي المجموعة فقط.'); return true; }
    group.sonPinnedAnnouncement = announcement.id;
    await persist('📌 تم تمييز الإعلان في لوحة SON BOT. هذا لا يثبت رسالة واتساب نفسها.');
    return true;
  }
  return false;
}
