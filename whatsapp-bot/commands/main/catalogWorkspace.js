import { getDB, saveDB } from '../../database/db.js';
import { SON_COMMAND_CATALOG, findSonCommand } from './commandCatalog.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';

const WORKSPACE_SECTIONS = SON_COMMAND_CATALOG.slice(20);
export const SON_CATALOG_WORKSPACE_COMMANDS = [...new Set(WORKSPACE_SECTIONS.flatMap(section => section.commands))];
const OPERATIONS = [
  ['.إلغاء مشاركة', 'unshare'],
  ['.استعراض', 'list'],
  ['.تفاصيل', 'details'],
  ['.إنشاء', 'create'],
  ['.تعديل', 'edit'],
  ['.تحديث', 'edit'],
  ['.حذف', 'delete'],
  ['.بحث', 'search'],
  ['.تفعيل', 'activate'],
  ['.تعطيل', 'deactivate'],
  ['.اعتماد', 'approve'],
  ['.رفض', 'reject'],
  ['.أرشفة', 'archive'],
  ['.استعادة', 'restore'],
  ['.تصدير', 'export'],
  ['.استيراد', 'import'],
  ['.نسخ', 'copy'],
  ['.معاينة', 'details'],
  ['.تقييم', 'rate'],
  ['.سجل', 'history'],
  ['.تقرير', 'report'],
  ['.إعدادات', 'settings'],
  ['.صلاحيات', 'permissions'],
  ['.مشاركة', 'share'],
  ['.عرض', 'list']
];

const clean = (value, max = 600) => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const splitFields = value => String(value || '').split('|').map(part => clean(part, 600));
const normalize = value => clean(value, 120).toLocaleLowerCase('ar');
const formatRecord = record => '• ' + record.id + ' — ' + record.title + (record.status && record.status !== 'active' ? ' [' + record.status + ']' : '');

function findRecord(records, value) {
  const key = normalize(value);
  return records.find(record => record.id.toLowerCase() === key || normalize(record.title) === key);
}

function appendHistory(record, action, actor, details = '') {
  record.history ||= [];
  record.history.push({ action, actor, details: clean(details, 160), at: Date.now() });
  if (record.history.length > 30) record.history = record.history.slice(-30);
  record.updatedAt = Date.now();
}

function help(command, domain) {
  return [
    '📚 إدارة سجل ' + domain,
    '• ' + command + ' اسم | وصف',
    '• .تعديل ' + domain + ' المعرف | الاسم الجديد | الوصف',
    '• .حذف ' + domain + ' المعرف أو الاسم',
    '• .بحث ' + domain + ' كلمة',
    '• .تفاصيل ' + domain + ' المعرف أو الاسم',
    '• .عرض ' + domain
  ].join('\n');
}

export async function catalogWorkspaceCommand(sock, message, rawText) {
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  const matched = findSonCommand(text);
  if (!matched || !SON_CATALOG_WORKSPACE_COMMANDS.includes(matched.command)) return false;

  const operation = OPERATIONS.find(([prefix]) => matched.command.startsWith(prefix + ' '));
  if (!operation) return false;
  const [, action] = operation;
  const domain = matched.command.slice(operation[0].length).trim();
  if (!domain) return false;

  const jid = String(message?.key?.remoteJid || '');
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.senderPn || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const groupChat = jid.endsWith('@g.us');
  const canManage = groupChat ? await canUseDeveloperTools(sock, message, sender) : true;
  const mutating = !['list', 'details', 'search', 'history', 'report', 'settings', 'permissions', 'export'].includes(action);
  const send = body => sock.sendMessage(jid, { text: String(body).slice(0, 3500) }, { quoted: message });

  if (mutating && !canManage) {
    await send('⛔ تعديل سجلات المجموعة متاح لمشرفي المجموعة والمطورين فقط.');
    return true;
  }

  const db = getDB();
  db.sonCatalogWorkspaces ||= {};
  const scope = groupChat ? 'group:' + jid : 'user:' + sender;
  const workspace = db.sonCatalogWorkspaces[scope] ||= {};
  const records = workspace[domain] ||= [];
  const args = matched.args;
  const fields = splitFields(args);
  const actor = String(sender || jid);

  if (action === 'list') {
    const visible = records.filter(record => !record.archivedAt);
    await send('📂 سجل ' + domain + '\nعدد السجلات: ' + visible.length + '\n' + (visible.length ? visible.slice(-15).reverse().map(formatRecord).join('\n') : 'لا توجد سجلات بعد. استخدم .إنشاء ' + domain + ' اسم | وصف'));
    return true;
  }

  if (action === 'search') {
    const query = normalize(args);
    if (!query) { await send('اكتب كلمة البحث بعد الأمر.'); return true; }
    const found = records.filter(record => !record.archivedAt && (normalize(record.title).includes(query) || normalize(record.description).includes(query)));
    await send('🔎 نتائج البحث في ' + domain + '\n' + (found.length ? found.slice(0, 15).map(formatRecord).join('\n') : 'لا توجد نتائج مطابقة.'));
    return true;
  }

  if (action === 'details') {
    const record = findRecord(records, args);
    if (!record) { await send('لم يتم العثور على السجل. استخدم .عرض ' + domain + ' لمعرفة المعرفات.'); return true; }
    await send('📄 تفاصيل السجل\nالمعرف: ' + record.id + '\nالاسم: ' + record.title + '\nالوصف: ' + (record.description || 'بدون وصف') + '\nالحالة: ' + record.status + '\nالتقييم: ' + (record.rating?.value ?? 'لا يوجد') + '\nتاريخ الإنشاء: ' + new Date(record.createdAt).toLocaleString('ar-EG'));
    return true;
  }

  if (action === 'history') {
    const record = findRecord(records, args);
    if (!record) { await send('حدد معرف السجل لعرض تاريخه.'); return true; }
    const history = record.history || [];
    await send('📜 سجل ' + record.title + '\n' + (history.length ? history.slice(-12).reverse().map(item => '• ' + item.action + ' — ' + new Date(item.at).toLocaleString('ar-EG')).join('\n') : 'لا يوجد سجل تغييرات.'));
    return true;
  }

  if (action === 'report') {
    const counts = records.reduce((result, record) => { result[record.status || 'active'] = (result[record.status || 'active'] || 0) + 1; return result; }, {});
    await send('📊 تقرير ' + domain + '\nإجمالي السجلات: ' + records.length + '\nنشط: ' + (counts.active || 0) + '\nمعتمد: ' + (counts.approved || 0) + '\nمرفوض: ' + (counts.rejected || 0) + '\nمؤرشف: ' + (counts.archived || 0));
    return true;
  }

  if (action === 'settings') {
    await send('⚙️ إعدادات سجل ' + domain + '\nنطاق الحفظ: ' + (groupChat ? 'هذه المجموعة فقط' : 'حسابك الخاص') + '\nالحد الأقصى: 500 سجل\nالتعديل: ' + (groupChat ? 'مشرفو المجموعة والمطورون' : 'صاحب الحساب'));
    return true;
  }

  if (action === 'permissions') {
    await send('🔐 صلاحيات سجل ' + domain + '\nالقراءة: أعضاء المجموعة' + (groupChat ? '، أو صاحب السجل الخاص' : '') + '\nالإنشاء والتعديل والحذف: ' + (groupChat ? 'مشرفو المجموعة والمطورون' : 'صاحب الحساب'));
    return true;
  }

  if (action === 'export') {
    const payload = JSON.stringify(records.slice(-100).map(({ id, title, description, status, createdAt, updatedAt }) => ({ id, title, description, status, createdAt, updatedAt })), null, 2);
    await send('📤 تصدير آخر ' + Math.min(records.length, 100) + ' سجل من ' + domain + '\n' + (payload.length > 2600 ? payload.slice(0, 2600) + '\n… تم اختصار التصدير. استخدم البحث لتضييق النتائج.' : payload));
    return true;
  }

  if (action === 'create') {
    if (!fields[0]) { await send(help('.إنشاء', domain)); return true; }
    if (records.length >= 500) { await send('وصل هذا السجل إلى الحد الأقصى وهو 500 عنصر.'); return true; }
    const now = Date.now();
    const id = 'S' + now.toString(36).toUpperCase() + (records.length % 36).toString(36).toUpperCase();
    const record = { id, title: fields[0], description: fields[1] || '', status: 'active', createdBy: actor, createdAt: now, updatedAt: now, history: [] };
    appendHistory(record, 'إنشاء', actor);
    records.push(record); saveDB(db);
    await send('✅ تم إنشاء السجل.\n' + formatRecord(record));
    return true;
  }

  if (action === 'import') {
    let incoming;
    try { incoming = JSON.parse(args); } catch { await send('صيغة الاستيراد غير صحيحة. أرسل JSON صالحًا لمصفوفة سجلات.'); return true; }
    if (!Array.isArray(incoming) || incoming.length > 100) { await send('الاستيراد يقبل مصفوفة لا تتجاوز 100 سجل.'); return true; }
    const imported = incoming.filter(item => item && typeof item === 'object' && clean(item.title, 120)).slice(0, Math.max(0, 500 - records.length));
    const now = Date.now();
    for (const item of imported) {
      const id = 'S' + (now + records.length).toString(36).toUpperCase();
      records.push({ id, title: clean(item.title, 120), description: clean(item.description, 600), status: 'active', createdBy: actor, createdAt: now, updatedAt: now, history: [{ action: 'استيراد', actor, at: now }] });
    }
    saveDB(db);
    await send('✅ تم استيراد ' + imported.length + ' سجل.');
    return true;
  }

  const record = findRecord(records, fields[0]);
  if (action === 'delete') {
    if (!record) { await send('حدد معرف السجل أو اسمه الصحيح للحذف.'); return true; }
    const index = records.indexOf(record);
    records.splice(index, 1); saveDB(db);
    await send('🗑️ تم حذف السجل: ' + record.title);
    return true;
  }

  if (action === 'edit') {
    if (!record || !fields[1]) { await send(help('.تعديل', domain)); return true; }
    record.title = fields[1];
    if (fields[2] !== undefined) record.description = fields[2];
    appendHistory(record, 'تعديل', actor);
    saveDB(db); await send('✅ تم تعديل السجل.\n' + formatRecord(record)); return true;
  }

  if (action === 'copy') {
    if (!record) { await send('حدد معرف السجل المراد نسخه.'); return true; }
    if (records.length >= 500) { await send('وصل هذا السجل إلى الحد الأقصى وهو 500 عنصر.'); return true; }
    const now = Date.now();
    const clone = { ...record, id: 'S' + (now + records.length).toString(36).toUpperCase(), title: record.title + ' (نسخة)', createdBy: actor, createdAt: now, updatedAt: now, history: [] };
    appendHistory(clone, 'نسخ', actor, record.id); records.push(clone); saveDB(db);
    await send('✅ تم نسخ السجل.\n' + formatRecord(clone)); return true;
  }

  if (action === 'rate') {
    if (!record || !fields[1]) { await send('الاستخدام: .تقييم ' + domain + ' المعرف | تقييم من 1 إلى 5'); return true; }
    const value = Number(fields[1]);
    if (!Number.isInteger(value) || value < 1 || value > 5) { await send('التقييم يجب أن يكون رقمًا من 1 إلى 5.'); return true; }
    record.rating = { value, by: actor, at: Date.now() }; appendHistory(record, 'تقييم ' + value, actor); saveDB(db);
    await send('⭐ تم تسجيل التقييم: ' + value + '/5'); return true;
  }

  const statusMap = { activate: 'active', deactivate: 'inactive', approve: 'approved', reject: 'rejected', archive: 'archived', restore: 'active' };
  if (statusMap[action]) {
    if (!record) { await send('حدد معرف السجل أو اسمه أولًا.'); return true; }
    record.status = statusMap[action];
    if (action === 'archive') record.archivedAt = Date.now();
    if (action === 'restore' || action === 'activate') delete record.archivedAt;
    appendHistory(record, operation[0].slice(1), actor);
    saveDB(db); await send('✅ تم تحديث حالة السجل: ' + record.title + ' — ' + record.status); return true;
  }

  if (action === 'share' || action === 'unshare') {
    if (!record) { await send('حدد معرف السجل أو اسمه أولًا.'); return true; }
    record.shared = action === 'share';
    appendHistory(record, action === 'share' ? 'مشاركة' : 'إلغاء مشاركة', actor);
    saveDB(db);
    await send(action === 'share' ? '🔗 تم تمييز السجل للمشاركة داخل مساحة العمل.' : '🔒 تم إلغاء تمييز مشاركة السجل.');
    return true;
  }

  await send(help(operation[0], domain));
  return true;
}
