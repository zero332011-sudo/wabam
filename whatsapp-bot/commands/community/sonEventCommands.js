import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';

export const SON_EVENT_COMMANDS = [
  '.تقويم المجموعة', '.فعالية جديدة', '.تعديل فعالية', '.حذف فعالية', '.فعاليات قادمة',
  '.فعاليات سابقة', '.تفاصيل فعالية', '.التسجيل في فعالية', '.قائمة المسجلين',
  '.إلغاء التسجيل فعالية', '.تذكير فعالية', '.بدء فعالية', '.إنهاء فعالية',
  '.تقييم فعالية', '.اقتراح فعالية', '.تصويت فعالية', '.منظم الفعالية',
  '.تعيين منظم', '.جدول الفعاليات', '.تقرير فعالية', '.جوائز المشاركين',
  '.شهادة مشاركة', '.دعوة لفعالية', '.نسخ فعالية', '.أرشيف الفعاليات'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 700);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'EVT-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const numberOf = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const dateText = value => new Date(value).toLocaleString('ar-EG');
const eventById = (db, value) => db.sonEvents.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const isOrganizer = (event, sender) => event.organizer === sender || isDeveloper(sender) || isOwner(sender);
const eventSummary = (event, index) => (index + 1) + '. [' + event.id + '] ' + event.title +
  ' — ' + dateText(event.startsAt) + ' — ' + event.status;

export async function sonEventCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_EVENT_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonEvents = Array.isArray(db.sonEvents) ? db.sonEvents : [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const groupId = jid.endsWith('@g.us') ? jid : null;
  const requireOrganizer = async event => {
    if (event && isOrganizer(event, sender)) return true;
    await send('⛔ هذا الإجراء متاح لمنظم الفعالية فقط.');
    return false;
  };

  if (command === '.فعالية جديدة' || command === '.اقتراح فعالية') {
    const [title, date, description] = split(args);
    const startsAt = Date.parse(date);
    if (!title || !date || !Number.isFinite(startsAt)) {
      await send('استخدم: ' + command + ' اسم الفعالية|2027-02-10 18:00|الوصف');
      return true;
    }
    const proposal = command === '.اقتراح فعالية';
    const event = {
      id: makeId(), title, startsAt, description: description || 'لا يوجد وصف إضافي.',
      organizer: sender, groupId, status: proposal ? 'proposal' : 'scheduled',
      participants: [], invited: [], votes: { yes: [], no: [] }, ratings: [],
      createdAt: Date.now(), updatedAt: Date.now()
    };
    db.sonEvents.push(event);
    await persist((proposal ? '💡 تم تسجيل اقتراح الفعالية للتصويت.' : '✅ تم إنشاء الفعالية.') +
      '\nالمعرّف: ' + event.id + '\nالموعد: ' + dateText(startsAt));
    return true;
  }

  if (command === '.تقويم المجموعة' || command === '.جدول الفعاليات') {
    const rows = db.sonEvents.filter(event => command === '.جدول الفعاليات' || !groupId || event.groupId === groupId)
      .filter(event => ['scheduled', 'live', 'proposal'].includes(event.status))
      .sort((a, b) => a.startsAt - b.startsAt);
    await send('🗓️ 『 ' + (command === '.تقويم المجموعة' ? 'تقويم المجموعة' : 'جدول الفعاليات') + ' 』\n' +
      (rows.length ? rows.map(eventSummary).join('\n') : 'لا توجد فعاليات مجدولة.'));
    return true;
  }

  if (command === '.فعاليات قادمة' || command === '.فعاليات سابقة' || command === '.أرشيف الفعاليات') {
    const past = command !== '.فعاليات قادمة';
    const rows = db.sonEvents.filter(event => command === '.أرشيف الفعاليات'
      ? event.status === 'ended'
      : command === '.فعاليات سابقة'
        ? event.status === 'ended' || event.startsAt < Date.now()
        : event.startsAt >= Date.now() && ['scheduled', 'live'].includes(event.status))
      .sort((a, b) => past ? b.startsAt - a.startsAt : a.startsAt - b.startsAt);
    await send('📅 『 ' + command.slice(1) + ' 』\n' + (rows.length ? rows.map(eventSummary).join('\n') : 'لا توجد فعاليات في هذه القائمة.'));
    return true;
  }

  const [eventId, value, extra] = split(args);
  const event = eventById(db, eventId);

  if (command === '.تفاصيل فعالية') {
    if (!event) { await send('❌ الفعالية غير موجودة.'); return true; }
    await send('🎉 『 تفاصيل الفعالية 』\n' + event.title + '\nالمعرّف: ' + event.id +
      '\nالموعد: ' + dateText(event.startsAt) + '\nالحالة: ' + event.status +
      '\nالمنظم: ' + numberOf(event.organizer) + '\nالمسجلون: ' + event.participants.length +
      '\nالوصف: ' + event.description);
    return true;
  }

  if (command === '.منظم الفعالية') {
    if (!event) { await send('❌ الفعالية غير موجودة.'); return true; }
    await send('👑 منظم «' + event.title + '»: +' + numberOf(event.organizer));
    return true;
  }

  if (command === '.تعديل فعالية') {
    if (!await requireOrganizer(event)) return true;
    const [title, date, description] = split(value ? args.slice(eventId.length).trim().replace(/^\|/, '') : '');
    const startsAt = Date.parse(date);
    if (!title || !date || !Number.isFinite(startsAt)) {
      await send('استخدم: .تعديل فعالية EVT-ID|الاسم الجديد|2027-02-10 18:00|الوصف');
      return true;
    }
    event.title = title;
    event.startsAt = startsAt;
    event.description = description || event.description;
    event.updatedAt = Date.now();
    await persist('✏️ تم تحديث بيانات الفعالية.');
    return true;
  }

  if (command === '.حذف فعالية') {
    if (!await requireOrganizer(event)) return true;
    db.sonEvents = db.sonEvents.filter(item => item.id !== event.id);
    await persist('🗑️ تم حذف الفعالية.');
    return true;
  }

  if (command === '.التسجيل في فعالية') {
    if (!event || !['scheduled', 'live'].includes(event.status)) { await send('❌ الفعالية غير متاحة للتسجيل.'); return true; }
    if (!event.participants.includes(sender)) event.participants.push(sender);
    event.updatedAt = Date.now();
    await persist('✅ تم تسجيلك في فعالية «' + event.title + '».');
    return true;
  }

  if (command === '.إلغاء التسجيل فعالية') {
    if (!event) { await send('❌ الفعالية غير موجودة.'); return true; }
    event.participants = event.participants.filter(member => member !== sender);
    await persist('تم إلغاء تسجيلك من الفعالية.');
    return true;
  }

  if (command === '.قائمة المسجلين') {
    if (!await requireOrganizer(event)) return true;
    await send('👥 المسجلون في «' + event.title + '»\n' +
      (event.participants.length ? event.participants.map((member, index) => (index + 1) + '. +' + numberOf(member)).join('\n') : 'لا يوجد مسجلون.'));
    return true;
  }

  if (command === '.تذكير فعالية') {
    if (!await requireOrganizer(event)) return true;
    let sent = 0, failed = 0;
    for (const member of event.participants) {
      try { await sock.sendMessage(member, { text: '⏰ تذكير بفعالية «' + event.title + '»\nالموعد: ' + dateText(event.startsAt) }); sent++; }
      catch { failed++; }
    }
    await send('🔔 تم إرسال ' + sent + ' تذكير. تعذر الإرسال إلى ' + failed + ' عضو.');
    return true;
  }

  if (command === '.بدء فعالية' || command === '.إنهاء فعالية') {
    if (!await requireOrganizer(event)) return true;
    event.status = command === '.بدء فعالية' ? 'live' : 'ended';
    event.updatedAt = Date.now();
    await persist(command === '.بدء فعالية' ? '🔴 تم بدء الفعالية.' : '🏁 تم إنهاء الفعالية وأرشفتها.');
    return true;
  }

  if (command === '.تقييم فعالية') {
    const [ratingText, comment] = split(args.slice(eventId.length).replace(/^\|/, ''));
    const rating = Number(ratingText);
    if (!event || event.status !== 'ended' || !event.participants.includes(sender) ||
        !Number.isInteger(rating) || rating < 1 || rating > 5) {
      await send('استخدم: .تقييم فعالية EVT-ID|1-5|تعليق، بعد المشاركة وإنهاء الفعالية.');
      return true;
    }
    event.ratings ||= [];
    const existing = event.ratings.find(item => item.user === sender);
    if (existing) { existing.rating = rating; existing.comment = comment || ''; }
    else event.ratings.push({ user: sender, rating, comment: comment || '', at: Date.now() });
    await persist('⭐ تم حفظ تقييمك للفعالية.');
    return true;
  }

  if (command === '.تصويت فعالية') {
    const vote = value;
    if (!event || event.status !== 'proposal' || !['نعم', 'لا'].includes(vote)) {
      await send('استخدم: .تصويت فعالية EVT-ID|نعم أو لا، لاقتراح فعالية مفتوح للتصويت.');
      return true;
    }
    event.votes ||= { yes: [], no: [] };
    event.votes.yes = event.votes.yes.filter(member => member !== sender);
    event.votes.no = event.votes.no.filter(member => member !== sender);
    event.votes[vote === 'نعم' ? 'yes' : 'no'].push(sender);
    await persist('🗳️ تم تسجيل تصويتك: ' + vote + '.');
    return true;
  }

  if (command === '.تعيين منظم') {
    if (!await requireOrganizer(event)) return true;
    const targetNumber = value.replace(/\D/g, '');
    const target = targetNumber.length >= 10 ? targetNumber + '@s.whatsapp.net' : null;
    if (!target || !event.participants.includes(target)) { await send('يجب أن يكون المنظم الجديد مسجلًا في الفعالية. استخدم: .تعيين منظم EVT-ID|رقم العضو'); return true; }
    event.organizer = target;
    await persist('👑 تم تعيين منظم جديد للفعالية.');
    return true;
  }

  if (command === '.تقرير فعالية') {
    if (!await requireOrganizer(event)) return true;
    const ratings = event.ratings || [];
    const average = ratings.length ? (ratings.reduce((sum, item) => sum + item.rating, 0) / ratings.length).toFixed(1) : 'لا يوجد';
    await send('📊 تقرير فعالية «' + event.title + '»\nالحالة: ' + event.status +
      '\nالمسجلون: ' + event.participants.length + '\nالدعوات: ' + event.invited.length +
      '\nالتقييمات: ' + ratings.length + '\nمتوسط التقييم: ' + average +
      '\nتصويت نعم: ' + (event.votes?.yes || []).length + '\nتصويت لا: ' + (event.votes?.no || []).length);
    return true;
  }

  if (command === '.جوائز المشاركين') {
    if (!await requireOrganizer(event)) return true;
    if (!value) { await send('استخدم: .جوائز المشاركين EVT-ID|نص الجائزة'); return true; }
    let sent = 0;
    for (const member of event.participants) {
      try { await sock.sendMessage(member, { text: '🏆 جائزة مشاركة من فعالية «' + event.title + '»: ' + value }); sent++; }
      catch {}
    }
    await send('🏆 تم إرسال الجائزة إلى ' + sent + ' مشارك.');
    return true;
  }

  if (command === '.شهادة مشاركة') {
    if (!event || event.status !== 'ended' || !event.participants.includes(sender)) {
      await send('⚠️ الشهادة متاحة للمسجلين بعد إنهاء الفعالية فقط.');
      return true;
    }
    await send('🏅 شهادة مشاركة\nتشهد SON BOT بأن + ' + numberOf(sender) +
      ' شارك في فعالية «' + event.title + '».\nتاريخ الفعالية: ' + dateText(event.startsAt) +
      '\nمعرّف الشهادة: CERT-' + event.id);
    return true;
  }

  if (command === '.دعوة لفعالية') {
    if (!await requireOrganizer(event)) return true;
    const targetNumber = value.replace(/\D/g, '');
    const target = targetNumber.length >= 10 ? targetNumber + '@s.whatsapp.net' : null;
    if (!target) { await send('استخدم: .دعوة لفعالية EVT-ID|رقم العضو'); return true; }
    if (!event.invited.includes(target)) event.invited.push(target);
    try { await sock.sendMessage(target, { text: '📩 دعوة للمشاركة في «' + event.title + '» بتاريخ ' + dateText(event.startsAt) +
      '\nللتسجيل: .التسجيل في فعالية ' + event.id }); } catch {}
    await persist('📨 تمت إضافة الدعوة وإرسالها.');
    return true;
  }

  if (command === '.نسخ فعالية') {
    if (!await requireOrganizer(event)) return true;
    const newDate = Date.parse(value);
    if (!Number.isFinite(newDate)) { await send('استخدم: .نسخ فعالية EVT-ID|2027-03-10 18:00'); return true; }
    const copy = { ...event, id: makeId(), startsAt: newDate, status: 'scheduled',
      participants: [], invited: [], votes: { yes: [], no: [] }, ratings: [],
      createdAt: Date.now(), updatedAt: Date.now() };
    db.sonEvents.push(copy);
    await persist('📑 تم نسخ الفعالية. المعرّف الجديد: ' + copy.id);
    return true;
  }

  return false;
}
