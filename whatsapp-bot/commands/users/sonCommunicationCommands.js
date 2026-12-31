import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';

export const SON_COMMUNICATION_COMMANDS = [
  '.جهات الاتصال', '.إضافة جهة اتصال', '.تعديل جهة اتصال', '.حذف جهة اتصال', '.بحث جهة اتصال',
  '.مجموعات الاتصال', '.مجموعة اتصال جديدة', '.إضافة جهة لمجموعة', '.إزالة جهة من مجموعة',
  '.رسالة محفوظة', '.حفظ رسالة', '.تعديل رسالة محفوظة', '.حذف رسالة محفوظة',
  '.قوالب الرسائل', '.قالب رسالة جديد', '.تعديل قالب رسالة', '.حذف قالب رسالة',
  '.معاينة رسالة', '.إرسال تجريبي', '.سجل الرسائل المرسلة', '.حالة الرسالة',
  '.إعادة إرسال رسالة', '.رسائل محفوظة حديثة', '.أرشفة جهة اتصال', '.بحث في سجل الرسائل'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1800);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const contactById = (db, owner, id) => db.sonContacts.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());
const groupById = (db, owner, id) => db.sonContactGroups.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());
const savedById = (db, owner, id) => db.sonSavedMessages.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());
const templateById = (db, owner, id) => db.sonMessageTemplates.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());
const outgoingById = (db, owner, id) => db.sonOutgoingMessageLogs.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());

export async function sonCommunicationCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_COMMUNICATION_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonContacts ||= [];
  db.sonContactGroups ||= [];
  db.sonSavedMessages ||= [];
  db.sonMessageTemplates ||= [];
  db.sonOutgoingMessageLogs ||= [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const ownContacts = () => db.sonContacts.filter(item => item.owner === sender);
  const ownSaved = () => db.sonSavedMessages.filter(item => item.owner === sender);
  const ownTemplates = () => db.sonMessageTemplates.filter(item => item.owner === sender);

  if (command === '.جهات الاتصال') {
    const rows = ownContacts().sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    await send('👥 『 جهات الاتصال 』\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name + ' — +' + item.number +
        (item.archived ? ' — مؤرشفة' : '')).join('\n')
      : 'لا توجد جهات اتصال محفوظة.'));
    return true;
  }

  if (command === '.إضافة جهة اتصال') {
    const [name, numberText, notes] = split(args);
    const number = String(numberText || '').replace(/\D/g, '');
    if (!name || number.length < 10 || number.length > 15) {
      await send('استخدم: .إضافة جهة اتصال الاسم|رقم دولي|ملاحظات اختيارية');
      return true;
    }
    if (ownContacts().some(item => item.number === number)) { await send('جهة الاتصال بهذا الرقم موجودة بالفعل.'); return true; }
    const contact = { id: makeId('CON'), owner: sender, name, number, notes: notes || '', archived: false, createdAt: Date.now() };
    db.sonContacts.push(contact);
    await persist('✅ تمت إضافة جهة الاتصال. المعرّف: ' + contact.id);
    return true;
  }

  if (command === '.تعديل جهة اتصال') {
    const [contactId, name, numberText, notes] = split(args);
    const contact = contactById(db, sender, contactId);
    const number = String(numberText || '').replace(/\D/g, '');
    if (!contact || !name || number.length < 10 || number.length > 15) {
      await send('استخدم: .تعديل جهة اتصال CON-ID|الاسم|الرقم الدولي|ملاحظات');
      return true;
    }
    contact.name = name;
    contact.number = number;
    contact.notes = notes || '';
    contact.updatedAt = Date.now();
    await persist('✏️ تم تحديث جهة الاتصال.');
    return true;
  }

  if (command === '.حذف جهة اتصال' || command === '.أرشفة جهة اتصال') {
    const contact = contactById(db, sender, args);
    if (!contact) { await send('جهة الاتصال غير موجودة ضمن سجلك.'); return true; }
    if (command === '.حذف جهة اتصال') {
      db.sonContacts = db.sonContacts.filter(item => item.id !== contact.id);
      for (const group of db.sonContactGroups.filter(item => item.owner === sender)) {
        group.contacts = group.contacts.filter(id => id !== contact.id);
      }
      await persist('🗑️ تم حذف جهة الاتصال وإزالتها من مجموعاتك.');
    } else {
      contact.archived = true;
      contact.archivedAt = Date.now();
      await persist('📁 تمت أرشفة جهة الاتصال داخل دفتر SON. لم يتم تغيير محادثة واتساب الأصلية.');
    }
    return true;
  }

  if (command === '.بحث جهة اتصال') {
    const query = args.toLowerCase();
    if (!query) { await send('استخدم: .بحث جهة اتصال الاسم أو الرقم'); return true; }
    const rows = ownContacts().filter(item => item.name.toLowerCase().includes(query) || item.number.includes(query));
    await send('🔎 نتائج جهات الاتصال\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.name + ' — +' + item.number).join('\n')
      : 'لا توجد نتائج.'));
    return true;
  }

  if (command === '.مجموعات الاتصال') {
    const rows = db.sonContactGroups.filter(item => item.owner === sender);
    await send('🗂️ 『 مجموعات الاتصال 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.name + ' — ' + item.contacts.length + ' جهة').join('\n')
      : 'لا توجد مجموعات اتصال.'));
    return true;
  }

  if (command === '.مجموعة اتصال جديدة') {
    if (!args) { await send('استخدم: .مجموعة اتصال جديدة اسم المجموعة'); return true; }
    const group = { id: makeId('CG'), owner: sender, name: args, contacts: [], createdAt: Date.now() };
    db.sonContactGroups.push(group);
    await persist('✅ تم إنشاء مجموعة الاتصال. المعرّف: ' + group.id);
    return true;
  }

  if (command === '.إضافة جهة لمجموعة' || command === '.إزالة جهة من مجموعة') {
    const [groupId, contactId] = split(args);
    const group = groupById(db, sender, groupId);
    const contact = contactById(db, sender, contactId);
    if (!group || !contact) { await send('استخدم: ' + command + ' CG-ID|CON-ID'); return true; }
    if (command === '.إضافة جهة لمجموعة') {
      if (!group.contacts.includes(contact.id)) group.contacts.push(contact.id);
      await persist('➕ تمت إضافة جهة الاتصال إلى المجموعة.');
    } else {
      group.contacts = group.contacts.filter(id => id !== contact.id);
      await persist('تمت إزالة جهة الاتصال من المجموعة.');
    }
    return true;
  }

  if (command === '.حفظ رسالة') {
    const [title, body] = split(args);
    if (!title || !body) { await send('استخدم: .حفظ رسالة عنوان الرسالة|النص'); return true; }
    const item = { id: makeId('MSG'), owner: sender, title, body, createdAt: Date.now(), updatedAt: Date.now() };
    db.sonSavedMessages.push(item);
    await persist('💾 تم حفظ الرسالة. المعرّف: ' + item.id);
    return true;
  }

  if (command === '.رسالة محفوظة') {
    const item = args ? savedById(db, sender, args) : null;
    if (item) { await send('✉️ 『 ' + item.title + ' 』\n' + item.body); return true; }
    const rows = ownSaved().sort((a, b) => b.updatedAt - a.updatedAt);
    await send('✉️ 『 الرسائل المحفوظة 』\n' + (rows.length
      ? rows.map((value, index) => (index + 1) + '. [' + value.id + '] ' + value.title).join('\n')
      : 'لا توجد رسائل محفوظة.'));
    return true;
  }

  if (command === '.تعديل رسالة محفوظة') {
    const [messageId, title, body] = split(args);
    const item = savedById(db, sender, messageId);
    if (!item || !title || !body) { await send('استخدم: .تعديل رسالة محفوظة MSG-ID|العنوان|النص'); return true; }
    item.title = title;
    item.body = body;
    item.updatedAt = Date.now();
    await persist('✏️ تم تعديل الرسالة المحفوظة.');
    return true;
  }

  if (command === '.حذف رسالة محفوظة') {
    const item = savedById(db, sender, args);
    if (!item) { await send('الرسالة المحفوظة غير موجودة.'); return true; }
    db.sonSavedMessages = db.sonSavedMessages.filter(value => value.id !== item.id);
    await persist('🗑️ تم حذف الرسالة المحفوظة.');
    return true;
  }

  if (command === '.قوالب الرسائل') {
    const rows = ownTemplates().sort((a, b) => b.updatedAt - a.updatedAt);
    await send('🧩 『 قوالب الرسائل 』\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name).join('\n')
      : 'لا توجد قوالب رسائل.'));
    return true;
  }

  if (command === '.قالب رسالة جديد') {
    const [name, body] = split(args);
    if (!name || !body) { await send('استخدم: .قالب رسالة جديد الاسم|نص القالب'); return true; }
    const item = { id: makeId('TPL'), owner: sender, name, body, createdAt: Date.now(), updatedAt: Date.now() };
    db.sonMessageTemplates.push(item);
    await persist('✅ تم إنشاء قالب الرسالة. المعرّف: ' + item.id);
    return true;
  }

  if (command === '.تعديل قالب رسالة') {
    const [templateId, name, body] = split(args);
    const item = templateById(db, sender, templateId);
    if (!item || !name || !body) { await send('استخدم: .تعديل قالب رسالة TPL-ID|الاسم|النص'); return true; }
    item.name = name;
    item.body = body;
    item.updatedAt = Date.now();
    await persist('✏️ تم تعديل القالب.');
    return true;
  }

  if (command === '.حذف قالب رسالة') {
    const item = templateById(db, sender, args);
    if (!item) { await send('القالب غير موجود.'); return true; }
    db.sonMessageTemplates = db.sonMessageTemplates.filter(value => value.id !== item.id);
    await persist('🗑️ تم حذف قالب الرسالة.');
    return true;
  }

  if (command === '.معاينة رسالة' || command === '.إرسال تجريبي') {
    const saved = savedById(db, sender, args);
    const template = templateById(db, sender, args);
    const body = saved?.body || template?.body || args;
    if (!body) { await send('اكتب نص الرسالة أو معرّف رسالة محفوظة أو قالب.'); return true; }
    if (command === '.معاينة رسالة') {
      await send('👁️ 『 معاينة الرسالة 』\n' + body);
      return true;
    }
    const result = await sock.sendMessage(sender, { text: body });
    const record = { id: makeId('OUT'), owner: sender, body, target: sender,
      whatsappMessageId: result?.key?.id || null, status: 'sent_to_self', createdAt: Date.now() };
    db.sonOutgoingMessageLogs.push(record);
    saveDB(db);
    await send('✅ تم إرسال رسالة تجريبية إلى محادثتك الخاصة فقط.\nالمعرّف: ' + record.id +
      '\nلا يتوفر من هذا السجل تأكيد قراءة واتساب.');
    return true;
  }

  if (command === '.سجل الرسائل المرسلة') {
    const rows = db.sonOutgoingMessageLogs.filter(item => item.owner === sender).sort((a, b) => b.createdAt - a.createdAt);
    await send('📤 『 سجل الرسائل التجريبية 』\n' + (rows.length
      ? rows.slice(0, 30).map(item => '[' + item.id + '] ' + new Date(item.createdAt).toLocaleString('ar-EG') + ' — ' + item.body.slice(0, 70)).join('\n')
      : 'لا توجد رسائل تجريبية مرسلة.'));
    return true;
  }

  if (command === '.حالة الرسالة') {
    const item = outgoingById(db, sender, args);
    if (!item) { await send('الرسالة غير موجودة في سجلك.'); return true; }
    await send('📨 حالة الرسالة ' + item.id + '\nالحالة: أرسلها واتساب إلى محادثتك الخاصة' +
      '\nمعرّف واتساب: ' + (item.whatsappMessageId || 'غير متاح') +
      '\nتأكيد القراءة: غير متاح من سجل البوت.');
    return true;
  }

  if (command === '.إعادة إرسال رسالة') {
    const item = outgoingById(db, sender, args);
    if (!item) { await send('الرسالة غير موجودة في سجلك.'); return true; }
    const result = await sock.sendMessage(sender, { text: item.body });
    const copy = { id: makeId('OUT'), owner: sender, body: item.body, target: sender,
      whatsappMessageId: result?.key?.id || null, status: 'resent_to_self', createdAt: Date.now(), parentId: item.id };
    db.sonOutgoingMessageLogs.push(copy);
    saveDB(db);
    await send('🔁 تمت إعادة إرسال الرسالة التجريبية إلى محادثتك الخاصة. المعرّف: ' + copy.id);
    return true;
  }

  if (command === '.رسائل محفوظة حديثة') {
    const rows = ownSaved().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 10);
    await send('🕘 『 رسائل محفوظة حديثة 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.title).join('\n')
      : 'لا توجد رسائل محفوظة.'));
    return true;
  }

  if (command === '.بحث في سجل الرسائل') {
    const query = args.toLowerCase();
    if (!query) { await send('استخدم: .بحث في سجل الرسائل كلمة البحث'); return true; }
    const rows = [
      ...ownSaved().filter(item => (item.title + ' ' + item.body).toLowerCase().includes(query))
        .map(item => '[' + item.id + '] رسالة محفوظة: ' + item.title),
      ...ownTemplates().filter(item => (item.name + ' ' + item.body).toLowerCase().includes(query))
        .map(item => '[' + item.id + '] قالب: ' + item.name),
      ...db.sonOutgoingMessageLogs.filter(item => item.owner === sender && item.body.toLowerCase().includes(query))
        .map(item => '[' + item.id + '] رسالة تجريبية')
    ];
    await send('🔎 نتائج سجل الرسائل\n' + (rows.length ? rows.join('\n') : 'لا توجد نتائج.'));
    return true;
  }

  return false;
}
