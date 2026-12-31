import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';

export const SON_EDITORIAL_COMMANDS = [
  '.عرض المحتوى التحريري', '.إنشاء المحتوى التحريري', '.تعديل المحتوى التحريري',
  '.حذف المحتوى التحريري', '.بحث المحتوى التحريري', '.استعراض المحتوى التحريري',
  '.تفاصيل المحتوى التحريري', '.تفعيل المحتوى التحريري', '.تعطيل المحتوى التحريري',
  '.اعتماد المحتوى التحريري', '.رفض المحتوى التحريري', '.أرشفة المحتوى التحريري',
  '.استعادة المحتوى التحريري', '.تصدير المحتوى التحريري', '.استيراد المحتوى التحريري',
  '.نسخ المحتوى التحريري', '.معاينة المحتوى التحريري', '.تقييم المحتوى التحريري',
  '.سجل المحتوى التحريري', '.تقرير المحتوى التحريري', '.إعدادات المحتوى التحريري',
  '.صلاحيات المحتوى التحريري', '.مشاركة المحتوى التحريري',
  '.إلغاء مشاركة المحتوى التحريري', '.تحديث المحتوى التحريري'
];

const clean = value => String(value || '').trim().slice(0, 2500);
const split = value => String(value || '').split('|').map(part => clean(part));
const makeId = () => 'ed-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_EDITORIAL_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const ensureGroup = (db, jid) => {
  db.groups ||= {};
  db.groups[jid] ||= {};
  const group = db.groups[jid];
  group.sonEditorial = Array.isArray(group.sonEditorial) ? group.sonEditorial : [];
  group.sonEditorialLog = Array.isArray(group.sonEditorialLog) ? group.sonEditorialLog : [];
  group.sonEditorialSettings ||= { approvalRequired: true, allowMemberDrafts: true };
  return group;
};
async function isGroupAdmin(sock, jid, sender) {
  if (isDeveloper(sender)) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value => sameUser(value, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}
const itemBy = (items, key) => items.find(item => item.id.toLowerCase() === String(key || '').toLowerCase());
const visibleTo = (item, sender, admin) => admin || item.shared || sameUser(item.createdBy, sender);
const logAction = (group, item, sender, action, details = '') => {
  group.sonEditorialLog.push({ id: makeId(), itemId: item?.id || null, sender, action, details, at: Date.now() });
  if (group.sonEditorialLog.length > 500) group.sonEditorialLog.splice(0, group.sonEditorialLog.length - 500);
};

export async function sonEditorialCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('📰 إدارة المحتوى التحريري تعمل داخل مجموعات واتساب.'); return true; }
  const db = getDB();
  const group = ensureGroup(db, jid);
  const admin = await isGroupAdmin(sock, jid, sender);
  const itemKey = split(args)[0];
  const item = itemBy(group.sonEditorial, itemKey);
  const persist = async body => { saveDB(db); await send(body); };
  const listItems = items => items.map((entry, index) =>
    (index + 1) + '. [' + entry.id + '] ' + entry.title + ' — ' + entry.status).join('\n');

  if (command === '.إنشاء المحتوى التحريري' || command === '.استيراد المحتوى التحريري') {
    const [title, body] = split(args);
    if (!title || !body) { await send('الصيغة: ' + command + ' العنوان | المحتوى'); return true; }
    if (!admin && !group.sonEditorialSettings.allowMemberDrafts) { await send('⛔ إنشاء المسودات متاح للمشرفين فقط.'); return true; }
    const created = { id: makeId(), title, body, createdBy: sender, createdAt: Date.now(),
      updatedAt: Date.now(), status: 'draft', shared: false, ratings: [], rejectionReason: '' };
    group.sonEditorial.push(created);
    logAction(group, created, sender, command === '.استيراد المحتوى التحريري' ? 'import' : 'create');
    await persist('✅ تم حفظ المحتوى التحريري كمسودة. رقمه: ' + created.id);
    return true;
  }

  if (command === '.عرض المحتوى التحريري' || command === '.استعراض المحتوى التحريري') {
    const items = group.sonEditorial.filter(entry =>
      command === '.استعراض المحتوى التحريري' ? visibleTo(entry, sender, admin) :
        (entry.shared && ['approved', 'active'].includes(entry.status)) || sameUser(entry.createdBy, sender) || admin);
    await send('📰 『 المحتوى التحريري 』\n' + (items.length ? listItems(items.slice(-30).reverse()) : 'لا يوجد محتوى متاح للعرض.'));
    return true;
  }

  if (command === '.بحث المحتوى التحريري') {
    if (!args) { await send('اكتب كلمة للبحث في العناوين والمحتوى.'); return true; }
    const query = args.toLocaleLowerCase();
    const results = group.sonEditorial.filter(entry => visibleTo(entry, sender, admin) &&
      (entry.title.toLocaleLowerCase().includes(query) || entry.body.toLocaleLowerCase().includes(query))).slice(0, 20);
    await send('🔎 نتائج البحث (' + results.length + ')\n' + (results.length ? listItems(results) : 'لا توجد نتائج.'));
    return true;
  }

  if (command === '.سجل المحتوى التحريري') {
    if (!admin) { await send('⛔ سجل التغييرات متاح لمشرفي المجموعة فقط.'); return true; }
    const logs = group.sonEditorialLog.slice(-25).reverse();
    await send('📜 『 سجل المحتوى التحريري 』\n' +
      (logs.length ? logs.map((entry, i) => (i + 1) + '. ' + entry.action + ' — ' + mention(entry.sender) +
        (entry.itemId ? ' — ' + entry.itemId : '') + ' — ' + new Date(entry.at).toLocaleString('ar-EG')).join('\n') : 'السجل فارغ.'));
    return true;
  }

  if (command === '.تقرير المحتوى التحريري') {
    const count = status => group.sonEditorial.filter(entry => entry.status === status).length;
    await send('📊 『 تقرير المحتوى التحريري 』\nالإجمالي: ' + group.sonEditorial.length +
      '\nالمسودات: ' + count('draft') + '\nالمعتمد: ' + count('approved') +
      '\nالنشط: ' + count('active') + '\nالمعطل: ' + count('disabled') +
      '\nالمرفوض: ' + count('rejected') + '\nالمؤرشف: ' + count('archived') +
      '\nالمشترك: ' + group.sonEditorial.filter(entry => entry.shared).length);
    return true;
  }

  if (command === '.إعدادات المحتوى التحريري') {
    await send('⚙️ 『 إعدادات المحتوى التحريري 』\nاعتماد المشرف قبل التفعيل: ' +
      (group.sonEditorialSettings.approvalRequired ? 'مطلوب' : 'غير مطلوب') +
      '\nالسماح للأعضاء بإنشاء المسودات: ' + (group.sonEditorialSettings.allowMemberDrafts ? 'نعم' : 'لا'));
    return true;
  }

  if (command === '.صلاحيات المحتوى التحريري') {
    await send('🔐 『 صلاحيات المحتوى التحريري 』\nالأعضاء: إنشاء مسودات وفق إعداد المجموعة، وتعديل محتواهم.\nالمشرفون: الاعتماد والرفض والتفعيل والمشاركة وإدارة جميع العناصر.');
    return true;
  }

  if (!item) { await send('❌ المحتوى غير موجود. اكتب .عرض المحتوى التحريري لعرض القائمة.'); return true; }
  if (!visibleTo(item, sender, admin) && !sameUser(item.createdBy, sender)) {
    await send('⛔ لا تملك صلاحية الوصول إلى هذا المحتوى.'); return true;
  }

  if (command === '.تفاصيل المحتوى التحريري') {
    await send('🧾 『 تفاصيل المحتوى 』\nالرقم: ' + item.id + '\nالعنوان: ' + item.title +
      '\nالحالة: ' + item.status + '\nالمنشئ: ' + mention(item.createdBy) +
      '\nمشاركة: ' + (item.shared ? 'نعم' : 'لا') + '\nالتقييمات: ' + item.ratings.length);
    return true;
  }

  if (command === '.معاينة المحتوى التحريري' || command === '.تصدير المحتوى التحريري') {
    await send('📄 『 ' + item.title + ' 』\n' + item.body);
    return true;
  }

  if (command === '.تعديل المحتوى التحريري' || command === '.تحديث المحتوى التحريري') {
    const [id, title, body] = split(args);
    if (!title || !body) { await send('الصيغة: ' + command + ' رقم المحتوى | العنوان الجديد | النص الجديد'); return true; }
    if (!admin && !sameUser(item.createdBy, sender)) { await send('⛔ تعديل هذا المحتوى غير مسموح.'); return true; }
    item.title = title; item.body = body; item.updatedAt = Date.now(); item.status = 'draft'; item.shared = false;
    logAction(group, item, sender, 'update');
    await persist('✏️ تم تحديث المحتوى وإعادته إلى المسودات للمراجعة.');
    return true;
  }

  if (command === '.حذف المحتوى التحريري' || command === '.أرشفة المحتوى التحريري') {
    if (!admin && !sameUser(item.createdBy, sender)) { await send('⛔ لا يمكنك حذف أو أرشفة هذا المحتوى.'); return true; }
    item.status = 'archived'; item.shared = false; item.archivedAt = Date.now();
    logAction(group, item, sender, 'archive');
    await persist('🗄️ تم نقل المحتوى إلى الأرشيف.');
    return true;
  }

  if (command === '.استعادة المحتوى التحريري') {
    if (!admin) { await send('⛔ الاستعادة متاحة لمشرفي المجموعة فقط.'); return true; }
    item.status = 'draft'; item.shared = false; item.restoredAt = Date.now();
    logAction(group, item, sender, 'restore');
    await persist('♻️ تمت استعادة المحتوى كمسودة.');
    return true;
  }

  if (command === '.اعتماد المحتوى التحريري' || command === '.رفض المحتوى التحريري') {
    if (!admin) { await send('⛔ اعتماد أو رفض المحتوى متاح للمشرفين فقط.'); return true; }
    item.status = command === '.اعتماد المحتوى التحريري' ? 'approved' : 'rejected';
    if (item.status === 'approved') item.approvedAt = Date.now();
    if (item.status === 'rejected') { item.shared = false; item.approvedAt = null; }
    item.rejectionReason = command === '.رفض المحتوى التحريري' ? split(args)[1] || 'لم يُذكر سبب' : '';
    item.reviewedBy = sender; item.reviewedAt = Date.now();
    logAction(group, item, sender, item.status, item.rejectionReason);
    await persist(command === '.اعتماد المحتوى التحريري' ? '✅ تم اعتماد المحتوى.' : '❌ تم رفض المحتوى.');
    return true;
  }

  if (command === '.تفعيل المحتوى التحريري' || command === '.تعطيل المحتوى التحريري') {
    if (!admin) { await send('⛔ تفعيل أو تعطيل المحتوى متاح للمشرفين فقط.'); return true; }
    if (command === '.تفعيل المحتوى التحريري' && group.sonEditorialSettings.approvalRequired &&
        item.status !== 'approved' &&
        !(item.status === 'disabled' && ['approved', 'active'].includes(item.disabledFromStatus))) {
      await send('⚠️ يجب اعتماد المحتوى أولًا قبل تفعيله.'); return true;
    }
    if (command === '.تفعيل المحتوى التحريري') {
      item.status = 'active';
      delete item.disabledFromStatus;
    } else {
      item.disabledFromStatus = item.status;
      item.status = 'disabled';
      item.shared = false;
    }
    logAction(group, item, sender, item.status);
    await persist(command === '.تفعيل المحتوى التحريري' ? '🟢 تم تفعيل المحتوى.' : '⏸️ تم تعطيل المحتوى.');
    return true;
  }

  if (command === '.نسخ المحتوى التحريري') {
    const [id, title] = split(args);
    if (!title) { await send('الصيغة: .نسخ المحتوى التحريري رقم المحتوى | العنوان الجديد'); return true; }
    const copy = { ...item, id: makeId(), title, createdBy: sender, createdAt: Date.now(),
      updatedAt: Date.now(), status: 'draft', shared: false, ratings: [] };
    group.sonEditorial.push(copy);
    logAction(group, copy, sender, 'copy', item.id);
    await persist('📑 تم نسخ المحتوى كمسودة جديدة. رقم النسخة: ' + copy.id);
    return true;
  }

  if (command === '.تقييم المحتوى التحريري') {
    const score = Number(split(args)[1]);
    if (!Number.isInteger(score) || score < 1 || score > 5) { await send('الصيغة: .تقييم المحتوى التحريري رقم المحتوى | تقييم من 1 إلى 5'); return true; }
    const previous = item.ratings.find(value => sameUser(value.user, sender));
    if (previous) previous.score = score;
    else item.ratings.push({ user: sender, score, at: Date.now() });
    logAction(group, item, sender, 'rate', String(score));
    await persist('⭐ تم تسجيل تقييمك: ' + score + '/5.');
    return true;
  }

  if (command === '.مشاركة المحتوى التحريري') {
    if (!admin) { await send('⛔ مشاركة المحتوى متاحة لمشرفي المجموعة فقط.'); return true; }
    if (!['approved', 'active'].includes(item.status)) { await send('⚠️ يجب اعتماد المحتوى قبل مشاركته.'); return true; }
    item.shared = true; item.sharedAt = Date.now();
    logAction(group, item, sender, 'share');
    await persist('🔗 تم إتاحة المحتوى لأعضاء المجموعة.');
    return true;
  }

  if (command === '.إلغاء مشاركة المحتوى التحريري') {
    if (!admin) { await send('⛔ إلغاء المشاركة متاح لمشرفي المجموعة فقط.'); return true; }
    item.shared = false; item.unsharedAt = Date.now();
    logAction(group, item, sender, 'unshare');
    await persist('🔒 تم إلغاء مشاركة المحتوى.');
    return true;
  }

  return false;
}
