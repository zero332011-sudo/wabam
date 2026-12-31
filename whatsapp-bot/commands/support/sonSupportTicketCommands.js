import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';
import { getPublicHelpArticles } from './sonHelpCenterCommands.js';
import { shouldSendSonNotification } from '../users/sonUserPreferenceCommands.js';

export const SON_SUPPORT_TICKET_COMMANDS = [
  '.فتح تذكرة', '.تذاكري', '.تذكرة جديدة', '.تفاصيل تذكرة', '.الرد على تذكرة',
  '.إغلاق تذكرة', '.إعادة فتح تذكرة', '.تصنيف تذكرة', '.أولوية تذكرة',
  '.تعيين مسؤول تذكرة', '.قائمة التذاكر', '.تذاكر مفتوحة', '.تذاكر مغلقة',
  '.تقييم الدعم', '.سجل الدعم', '.طلب مساعدة', '.مركز المساعدة',
  '.الأسئلة الشائعة', '.الإبلاغ عن مشكلة', '.متابعة بلاغ', '.حالة بلاغ',
  '.إضافة مرفق للتذكرة', '.حذف مرفق التذكرة', '.تصدير تذكرة', '.حذف تذكرة'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1800);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'T-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_SUPPORT_TICKET_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const ensureDB = db => {
  db.supportTickets = Array.isArray(db.supportTickets) ? db.supportTickets : [];
  db.supportLog = Array.isArray(db.supportLog) ? db.supportLog : [];
};
const ticketBy = (db, id) => db.supportTickets.find(item => item.id.toLowerCase() === String(id || '').toLowerCase());
const visibleTo = (ticket, sender, admin) => admin || sameUser(ticket.userJid, sender);
const ticketStatus = status => ({ open: 'مفتوحة', closed: 'مغلقة', deleted: 'محذوفة' }[status] || status);
const log = (db, sender, action, ticketId, detail = '') => {
  db.supportLog.push({ id: makeId(), sender, action, ticketId, detail, at: Date.now() });
  if (db.supportLog.length > 1000) db.supportLog.splice(0, db.supportLog.length - 1000);
};
const formatTicket = ticket => '[' + ticket.id + '] ' + ticket.title + ' — ' +
  ticketStatus(ticket.status) + ' — ' + new Date(ticket.updatedAt).toLocaleString('ar-EG');
const developerJid = value => String(value || '').includes('@') ? value : String(value || '') + '@s.whatsapp.net';

async function notifyDevelopers(sock, db, text) {
  const developers = [...new Set((Array.isArray(db.developers) ? db.developers : []).map(developerJid).filter(Boolean))];
  for (const developer of developers) {
    if (!shouldSendSonNotification(db, developer)) continue;
    try { await sock.sendMessage(developer, { text }); } catch {}
  }
}

const FAQ = [
  ['الأوامر', 'اكتب .اوامر لفتح قائمة الأوامر، ثم اختر القسم المطلوب.'],
  ['المساعدة', 'استخدم .طلب مساعدة لعرض طريقة فتح تذكرة دعم خاصة.'],
  ['التقارير', 'تقارير المجموعة تظهر داخل المجموعة عبر أوامر قسم التقارير.'],
  ['الخصوصية', 'التذاكر خاصة بصاحبها والمطورين المعتمدين، ولا تظهر لباقي الأعضاء.']
];

export async function sonSupportTicketCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  if (jid.endsWith('@g.us')) {
    await send('🔒 نظام الدعم يعمل في المحادثة الخاصة فقط لحماية تفاصيل التذاكر.');
    return true;
  }

  const db = getDB();
  ensureDB(db);
  const admin = isDeveloper(sender);
  const persist = async body => { saveDB(db); await send(body); };
  const requireAdmin = async () => {
    if (admin) return true;
    await send('⛔ هذا الإجراء متاح للمطورين المعتمدين فقط.');
    return false;
  };
  const findTicket = key => ticketBy(db, key);
  const requireTicket = async key => {
    const ticket = findTicket(key);
    if (!ticket || ticket.status === 'deleted') { await send('❌ التذكرة غير موجودة.'); return null; }
    if (!visibleTo(ticket, sender, admin)) { await send('⛔ هذه التذكرة ليست ضمن حسابك.'); return null; }
    return ticket;
  };
  const createTicket = async (title, description, category = 'general') => {
    const openCount = db.supportTickets.filter(item => sameUser(item.userJid, sender) && item.status === 'open').length;
    if (openCount >= 10) { await send('⚠️ لديك 10 تذاكر مفتوحة بالفعل. أغلق تذكرة قبل إنشاء أخرى.'); return null; }
    const ticket = {
      id: makeId(), userJid: sender, title: clean(title).slice(0, 100),
      description: clean(description).slice(0, 1500), category, priority: 'normal',
      status: 'open', assignedTo: null, createdAt: Date.now(), updatedAt: Date.now(),
      messages: [], attachments: [], history: [{ action: 'created', by: sender, at: Date.now() }], rating: null
    };
    db.supportTickets.push(ticket);
    log(db, sender, 'create', ticket.id, category);
    await persist('🎫 تم فتح التذكرة ' + ticket.id + '\nالعنوان: ' + ticket.title + '\nالحالة: مفتوحة. احتفظ برقم التذكرة للمتابعة.');
    await notifyDevelopers(sock, db, '🎫 تذكرة دعم جديدة: ' + ticket.id + '\nمن: ' + mention(sender) +
      '\nالعنوان: ' + ticket.title + '\nالتصنيف: ' + category);
    return ticket;
  };

  if (command === '.طلب مساعدة') {
    await send('🆘 『 مركز دعم SON 』\n' +
      'لفتح تذكرة مفصلة: .فتح تذكرة العنوان | وصف المشكلة\n' +
      'لفتح طلب سريع: .تذكرة جديدة وصف المشكلة\n' +
      'لعرض تذاكرك: .تذاكري\n' +
      'لمتابعة تذكرة: .تفاصيل تذكرة رقم_التذكرة\n' +
      'للرد: .الرد على تذكرة رقم_التذكرة | رسالتك\n' +
      'التذاكر خاصة بك وبالمطورين المعتمدين.');
    return true;
  }

  if (command === '.مركز المساعدة' || command === '.الأسئلة الشائعة') {
    const published = getPublicHelpArticles(db);
    const faq = published.filter(item => ['faq', 'الأسئلة الشائعة', 'أسئلة شائعة'].includes(
      String(item.category || '').toLocaleLowerCase()));
    const items = command === '.الأسئلة الشائعة' && faq.length ? faq : published;
    if (items.length) {
      await send('📚 『 ' + (command === '.الأسئلة الشائعة' ? 'الأسئلة الشائعة' : 'مركز مساعدة SON') + ' 』\n' +
        items.slice(0, 30).map((item, index) => (index + 1) + '. ' + item.title + '\n' + item.content).join('\n\n'));
    } else {
      await send('📚 『 مركز مساعدة SON 』\n' + FAQ.map((item, index) =>
        (index + 1) + '. ' + item[0] + '\n' + item[1]).join('\n\n'));
    }
    return true;
  }

  if (command === '.فتح تذكرة') {
    const [title, description] = split(args);
    if (!title || !description) { await send('الصيغة: .فتح تذكرة عنوان المشكلة | شرح المشكلة بالتفصيل'); return true; }
    await createTicket(title, description);
    return true;
  }

  if (command === '.تذكرة جديدة') {
    if (!args) { await send('اكتب وصف طلب الدعم بعد الأمر.'); return true; }
    await createTicket('طلب دعم جديد', args);
    return true;
  }

  if (command === '.الإبلاغ عن مشكلة') {
    const [title, description] = split(args);
    if (!title || !description) { await send('الصيغة: .الإبلاغ عن مشكلة عنوان المشكلة | وصفها وخطوات ظهورها'); return true; }
    await createTicket(title, description, 'bug');
    return true;
  }

  if (command === '.تذاكري') {
    const items = db.supportTickets.filter(item => sameUser(item.userJid, sender) && item.status !== 'deleted');
    await send('🎫 『 تذاكري 』\n' + (items.length ? items.slice(-30).reverse().map(formatTicket).join('\n') : 'لا توجد تذاكر مسجلة لك.'));
    return true;
  }

  if (command === '.قائمة التذاكر' || command === '.تذاكر مفتوحة' || command === '.تذاكر مغلقة' || command === '.سجل الدعم') {
    if (!await requireAdmin()) return true;
    if (command === '.سجل الدعم') {
      await send('📜 『 سجل الدعم 』\n' + (db.supportLog.length ? db.supportLog.slice(-40).reverse().map((item, index) =>
        (index + 1) + '. ' + item.action + ' — ' + item.ticketId + ' — ' +
        new Date(item.at).toLocaleString('ar-EG') + (item.detail ? ' — ' + item.detail : '')).join('\n') : 'السجل فارغ.'));
      return true;
    }
    const items = db.supportTickets.filter(item => item.status !== 'deleted' &&
      (command === '.تذاكر مفتوحة' ? item.status === 'open' :
        command === '.تذاكر مغلقة' ? item.status === 'closed' : true));
    await send('🎫 『 ' + command.slice(1) + ' 』\n' +
      (items.length ? items.slice(-50).reverse().map(item => formatTicket(item) + ' — ' + mention(item.userJid)).join('\n') :
        'لا توجد تذاكر مطابقة.'));
    return true;
  }

  if (command === '.تفاصيل تذكرة' || command === '.متابعة بلاغ' || command === '.حالة بلاغ') {
    const ticket = await requireTicket(args);
    if (!ticket) return true;
    const timeline = (ticket.history || []).slice(-12).map(item =>
      '• ' + item.action + ' — ' + new Date(item.at).toLocaleString('ar-EG')).join('\n');
    const replies = (ticket.messages || []).slice(-8).map(item =>
      (item.role === 'support' ? '🛠️ الدعم' : '👤 المستخدم') + ': ' + item.text).join('\n');
    await send('🎫 『 تفاصيل التذكرة 』\nالرقم: ' + ticket.id +
      '\nالعنوان: ' + ticket.title + '\nالحالة: ' + ticketStatus(ticket.status) +
      '\nالتصنيف: ' + ticket.category + '\nالأولوية: ' + ticket.priority +
      '\nالمسؤول: ' + (ticket.assignedTo ? mention(ticket.assignedTo) : 'غير معين') +
      '\nالوصف: ' + ticket.description +
      (replies ? '\n\nالردود:\n' + replies : '') +
      (timeline ? '\n\nالسجل:\n' + timeline : '') +
      '\nالمرفقات: ' + (ticket.attachments || []).length);
    return true;
  }

  if (command === '.الرد على تذكرة') {
    const [id, replyText] = split(args);
    if (!id || !replyText) { await send('الصيغة: .الرد على تذكرة رقم_التذكرة | نص الرد'); return true; }
    const ticket = await requireTicket(id);
    if (!ticket) return true;
    if (ticket.status !== 'open') { await send('ℹ️ افتح التذكرة مجددًا قبل إضافة رد.'); return true; }
    ticket.messages ||= [];
    const role = admin ? 'support' : 'user';
    ticket.messages.push({ role, sender, text: replyText.slice(0, 1500), at: Date.now() });
    ticket.updatedAt = Date.now();
    ticket.history.push({ action: admin ? 'support-reply' : 'user-reply', by: sender, at: Date.now() });
    log(db, sender, 'reply', ticket.id, role);
    await persist('✅ تم إضافة الرد إلى التذكرة ' + ticket.id + '.');
    if (admin) {
      try { await sock.sendMessage(ticket.userJid, { text: '🛠️ رد جديد على تذكرتك ' + ticket.id + ':\n' + replyText }); } catch {}
    } else {
      await notifyDevelopers(sock, db, '💬 رد جديد على التذكرة ' + ticket.id + ' من ' + mention(sender) + ':\n' + replyText);
    }
    return true;
  }

  if (command === '.إغلاق تذكرة' || command === '.إعادة فتح تذكرة') {
    const ticket = await requireTicket(args);
    if (!ticket) return true;
    if (command === '.إغلاق تذكرة') {
      if (ticket.status === 'closed') { await send('ℹ️ التذكرة مغلقة بالفعل.'); return true; }
      ticket.status = 'closed';
      ticket.closedAt = Date.now();
      ticket.history.push({ action: 'closed', by: sender, at: Date.now() });
    } else {
      if (ticket.status === 'open') { await send('ℹ️ التذكرة مفتوحة بالفعل.'); return true; }
      ticket.status = 'open';
      ticket.reopenedAt = Date.now();
      ticket.history.push({ action: 'reopened', by: sender, at: Date.now() });
    }
    ticket.updatedAt = Date.now();
    log(db, sender, ticket.status, ticket.id);
    await persist(ticket.status === 'closed' ? '🔒 تم إغلاق التذكرة.' : '🔓 تمت إعادة فتح التذكرة.');
    if (admin && !sameUser(ticket.userJid, sender) && shouldSendSonNotification(db, ticket.userJid)) {
      try { await sock.sendMessage(ticket.userJid, { text: 'تحديث على تذكرتك ' + ticket.id + ': ' + ticketStatus(ticket.status) }); } catch {}
    }
    return true;
  }

  if (command === '.تصنيف تذكرة' || command === '.أولوية تذكرة' || command === '.تعيين مسؤول تذكرة') {
    if (!await requireAdmin()) return true;
    const [id, value] = split(args);
    const ticket = findTicket(id);
    if (!ticket || ticket.status === 'deleted' || !value) { await send('الصيغة: ' + command + ' رقم_التذكرة | القيمة'); return true; }
    if (command === '.تصنيف تذكرة') ticket.category = value.slice(0, 60);
    if (command === '.أولوية تذكرة') {
      const priorities = { 'منخفضة': 'low', 'عادية': 'normal', 'مرتفعة': 'high', 'عاجلة': 'urgent' };
      if (!priorities[value]) { await send('الأولوية: منخفضة أو عادية أو مرتفعة أو عاجلة.'); return true; }
      ticket.priority = priorities[value];
    }
    if (command === '.تعيين مسؤول تذكرة') ticket.assignedTo = value;
    ticket.updatedAt = Date.now();
    ticket.history.push({ action: command.slice(1), by: sender, at: Date.now() });
    log(db, sender, command.slice(1), ticket.id, value);
    await persist('✅ تم تحديث بيانات التذكرة.');
    return true;
  }

  if (command === '.تقييم الدعم') {
    const [id, scoreText] = split(args);
    const ticket = await requireTicket(id);
    if (!ticket) return true;
    if (!sameUser(ticket.userJid, sender)) { await send('⛔ التقييم متاح لصاحب التذكرة فقط.'); return true; }
    if (ticket.status !== 'closed') { await send('يمكنك تقييم الدعم بعد إغلاق التذكرة.'); return true; }
    const score = Number(scoreText);
    if (!Number.isInteger(score) || score < 1 || score > 5) { await send('الصيغة: .تقييم الدعم رقم_التذكرة | تقييم من 1 إلى 5'); return true; }
    ticket.rating = { score, at: Date.now() };
    ticket.updatedAt = Date.now();
    log(db, sender, 'rating', ticket.id, String(score));
    await persist('⭐ شكرًا لتقييمك للدعم: ' + score + '/5.');
    return true;
  }

  if (command === '.إضافة مرفق للتذكرة' || command === '.حذف مرفق التذكرة') {
    const [id, value] = split(args);
    const ticket = await requireTicket(id);
    if (!ticket) return true;
    if (ticket.status !== 'open') { await send('لا يمكن تعديل مرفقات تذكرة مغلقة.'); return true; }
    ticket.attachments ||= [];
    if (command === '.إضافة مرفق للتذكرة') {
      if (!/^https?:\/\//i.test(value)) { await send('أرسل رابط مرفق يبدأ بـ https:// أو http://.'); return true; }
      if (ticket.attachments.length >= 10) { await send('الحد الأقصى 10 مرفقات للتذكرة.'); return true; }
      ticket.attachments.push({ url: value.slice(0, 1000), addedBy: sender, at: Date.now() });
      ticket.history.push({ action: 'attachment-added', by: sender, at: Date.now() });
      await persist('📎 تمت إضافة رابط المرفق إلى التذكرة.');
    } else {
      const index = Number(value) - 1;
      if (!Number.isInteger(index) || index < 0 || index >= ticket.attachments.length) { await send('اكتب رقم المرفق من قائمة تفاصيل التذكرة.'); return true; }
      ticket.attachments.splice(index, 1);
      ticket.history.push({ action: 'attachment-removed', by: sender, at: Date.now() });
      await persist('🗑️ تم حذف المرفق.');
    }
    return true;
  }

  if (command === '.تصدير تذكرة') {
    const ticket = await requireTicket(args);
    if (!ticket) return true;
    const body = [
      'SON BOT — تذكرة دعم',
      'الرقم: ' + ticket.id,
      'العنوان: ' + ticket.title,
      'الحالة: ' + ticketStatus(ticket.status),
      'التصنيف: ' + ticket.category,
      'الأولوية: ' + ticket.priority,
      'تاريخ الإنشاء: ' + new Date(ticket.createdAt).toISOString(),
      '',
      'الوصف:',
      ticket.description,
      '',
      'الردود:',
      ...(ticket.messages || []).map(item => (item.role === 'support' ? 'الدعم' : 'المستخدم') + ': ' + item.text),
      '',
      'المرفقات:',
      ...(ticket.attachments || []).map((item, index) => (index + 1) + '. ' + item.url)
    ].join('\n');
    await sock.sendMessage(jid, { document: Buffer.from(body, 'utf8'),
      mimetype: 'text/plain', fileName: 'ticket-' + ticket.id + '.txt' }, { quoted: message });
    return true;
  }

  if (command === '.حذف تذكرة') {
    if (!await requireAdmin()) return true;
    const ticket = findTicket(args);
    if (!ticket || ticket.status === 'deleted') { await send('❌ التذكرة غير موجودة.'); return true; }
    ticket.status = 'deleted';
    ticket.deletedAt = Date.now();
    ticket.history.push({ action: 'deleted', by: sender, at: Date.now() });
    log(db, sender, 'delete', ticket.id);
    await persist('🗑️ تم إخفاء التذكرة من القوائم مع الاحتفاظ بسجل التدقيق.');
    return true;
  }

  return false;
}
