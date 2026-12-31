import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { SON_COMMAND_CATALOG } from '../main/commandCatalog.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';

export const SON_WORKSPACE_SECTIONS = SON_COMMAND_CATALOG.slice(43, 59);
export const SON_WORKSPACE_COMMANDS = SON_WORKSPACE_SECTIONS.flatMap(section => section.commands);

const ACTIONS = [
  'إلغاء مشاركة', 'استعراض', 'استعادة', 'استيراد', 'تصدير', 'تفاصيل',
  'إنشاء', 'تعديل', 'تحديث', 'حذف', 'بحث', 'قائمة', 'عرض',
  'تفعيل', 'تعطيل', 'اعتماد', 'رفض', 'أرشفة', 'نسخ', 'معاينة',
  'تقييم', 'سجل', 'تقرير', 'إعدادات', 'صلاحيات', 'مشاركة'
];

const COMMAND_LOOKUP = [...SON_WORKSPACE_COMMANDS].sort((a, b) => b.length - a.length);
const clean = (value, limit = 1000) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
const splitFields = value => String(value ?? '').split('|').map(part => clean(part));
const makeId = () => 'WS-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(3).toString('hex').toUpperCase();

function senderOf(message) {
  const key = message?.key || {};
  const jid = String(key.remoteJid || '');
  return jid.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.senderPn || key.participant || jid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || jid);
}

function mentionedTarget(message, raw) {
  const context = message?.message?.extendedTextMessage?.contextInfo ||
    message?.message?.imageMessage?.contextInfo ||
    message?.message?.videoMessage?.contextInfo || {};
  const mentioned = context.mentionedJid?.[0] || context.mentionedJids?.[0];
  if (mentioned) return mentioned;
  const value = String(raw || '').trim();
  if (value.endsWith('@s.whatsapp.net')) return value;
  const digits = value.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15 ? digits + '@s.whatsapp.net' : null;
}

function addHistory(record, action, actor, detail = '') {
  record.history ||= [];
  record.history.push({ action, actor, detail: clean(detail, 300), at: Date.now() });
  if (record.history.length > 100) record.history.splice(0, record.history.length - 100);
  record.updatedAt = Date.now();
}

function canManage(record, sender, scope, groupScoped, admin) {
  return record.owner === sender || (groupScoped && record.scope === scope && admin);
}

function formatRecord(record, index) {
  return (index + 1) + '. [' + record.id + '] ' + record.title + ' — ' + record.status +
    (record.archivedAt ? ' • مؤرشف' : '') +
    (record.deletedAt ? ' • محذوف' : '');
}

export async function sonWorkspaceCommand(sock, message, rawText) {
  const text = clean(rawText, 4000);
  const command = COMMAND_LOOKUP.find(value => text === value || text.startsWith(value + ' '));
  if (!command) return false;

  const section = SON_WORKSPACE_SECTIONS.find(item => item.commands.includes(command));
  if (!section) return false;
  const action = ACTIONS.find(value => command.startsWith('.' + value + ' '));
  if (!action) return false;

  const jid = message.key.remoteJid;
  const groupScoped = String(jid).endsWith('@g.us');
  const sender = senderOf(message);
  const scope = groupScoped ? jid : 'private:' + sender;
  const args = clean(text.slice(command.length), 3000);
  const db = getDB();
  if (!Array.isArray(db.sonWorkspaceRecords)) db.sonWorkspaceRecords = [];
  if (!db.sonWorkspaceSettings || typeof db.sonWorkspaceSettings !== 'object') db.sonWorkspaceSettings = {};
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const needsManager = ['تعديل', 'تحديث', 'حذف', 'تفعيل', 'تعطيل', 'اعتماد', 'رفض', 'أرشفة', 'استعادة', 'نسخ', 'تقييم', 'مشاركة', 'إلغاء مشاركة'].includes(action);
  const admin = isDeveloper(sender) || isOwner(sender) ||
    (groupScoped && needsManager && await canUseDeveloperTools(sock, message, sender));
  const visible = record => record.sectionId === section.id &&
    (record.scope === scope || (record.sharedWith || []).includes(sender));
  const records = () => db.sonWorkspaceRecords.filter(visible);
  const findRecord = id => records().find(record => record.id.toLowerCase() === String(id || '').toLowerCase());
  const save = async body => { saveDB(db); await send(body); };
  const settingsKey = scope + ':' + section.id;
  const settings = db.sonWorkspaceSettings[settingsKey] ||= {};

  if (action === 'عرض') {
    const items = records().filter(record => !record.deletedAt);
    const counts = items.reduce((result, item) => {
      result[item.status] = (result[item.status] || 0) + 1;
      return result;
    }, {});
    const recent = items.slice(-5).reverse();
    await send('📁 ' + section.title + '\nإجمالي السجلات: ' + items.length +
      '\nالنشطة: ' + (counts.active || 0) + '\nالمعتمدة: ' + (counts.approved || 0) +
      '\nالمعلقة: ' + (counts.draft || 0) + '\nالمرفوضة: ' + (counts.rejected || 0) +
      '\n' + (recent.length ? recent.map(formatRecord).join('\n') : 'لا توجد سجلات بعد.'));
    return true;
  }

  if (action === 'قائمة' || action === 'استعراض') {
    const items = records().filter(record => action === 'استعراض' || (!record.deletedAt && !record.archivedAt));
    await send('📋 ' + section.title + '\n' +
      (items.length ? items.slice(-25).reverse().map(formatRecord).join('\n') : 'لا توجد سجلات في هذا القسم.'));
    return true;
  }

  if (action === 'إنشاء') {
    const [title, description = ''] = splitFields(args);
    if (!title) { await send('استخدم: ' + command + ' اسم السجل|الوصف'); return true; }
    const record = {
      id: makeId(), sectionId: section.id, sectionTitle: section.title,
      scope, owner: sender, title: title.slice(0, 120), description: description.slice(0, 1000),
      status: 'draft', archivedAt: null, deletedAt: null, sharedWith: [], ratings: [],
      history: [], createdAt: Date.now(), updatedAt: Date.now()
    };
    addHistory(record, 'إنشاء', sender, 'إنشاء سجل جديد');
    db.sonWorkspaceRecords.push(record);
    if (db.sonWorkspaceRecords.length > 5000) db.sonWorkspaceRecords.splice(0, db.sonWorkspaceRecords.length - 5000);
    await save('✅ تم إنشاء السجل.\nالمعرّف: ' + record.id + '\nالعنوان: ' + record.title);
    return true;
  }

  if (action === 'بحث') {
    if (!args) { await send('استخدم: ' + command + ' كلمة البحث'); return true; }
    const query = args.toLocaleLowerCase('ar');
    const items = records().filter(record => !record.deletedAt &&
      (record.title + ' ' + record.description).toLocaleLowerCase('ar').includes(query));
    await send('🔎 نتائج البحث في ' + section.title + '\n' +
      (items.length ? items.slice(-20).reverse().map(formatRecord).join('\n') : 'لا توجد نتائج مطابقة.'));
    return true;
  }

  if (action === 'إعدادات') {
    if (!args) {
      await send('⚙️ إعدادات ' + section.title + '\n' +
        (Object.keys(settings).length ? Object.entries(settings).map(([key, value]) => key + ': ' + value).join('\n') : 'لا توجد إعدادات مخصصة.') +
        '\nللتعديل: ' + command + ' المفتاح=القيمة');
      return true;
    }
    const [key, ...rest] = args.split('=');
    const settingKey = clean(key, 50);
    const settingValue = clean(rest.join('='), 200);
    if (!settingKey || !settingValue || !/^[\p{L}\p{N}_-]+$/u.test(settingKey)) {
      await send('استخدم: ' + command + ' المفتاح=القيمة');
      return true;
    }
    settings[settingKey] = settingValue;
    await save('✅ تم حفظ إعداد ' + settingKey + ' في ' + section.title + '.');
    return true;
  }

  if (action === 'تصدير') {
    const items = records().filter(record => !record.deletedAt).slice(-5).map(record => ({
      id: record.id, title: record.title, description: String(record.description || '').slice(0, 250), status: record.status,
      createdAt: record.createdAt, updatedAt: record.updatedAt
    }));
    await send('📤 تصدير ' + section.title + '\n' + JSON.stringify(items));
    return true;
  }

  if (action === 'استيراد') {
    let imported;
    try {
      imported = JSON.parse(args);
    } catch {
      await send('أرسل JSON صحيحًا بعد الأمر. يمكن استيراد سجل واحد أو مصفوفة سجلات.');
      return true;
    }
    const items = Array.isArray(imported) ? imported : [imported];
    const valid = items.slice(0, 10).filter(item => item && typeof item === 'object' &&
      typeof item.title === 'string' && clean(item.title, 120));
    if (!valid.length) { await send('لم أجد سجلات صالحة للاستيراد. الحقل title مطلوب.'); return true; }
    const created = valid.map(item => {
      const record = {
        id: makeId(), sectionId: section.id, sectionTitle: section.title, scope, owner: sender,
        title: clean(item.title, 120), description: clean(item.description, 1000),
        status: 'draft', archivedAt: null, deletedAt: null, sharedWith: [], ratings: [],
        history: [], createdAt: Date.now(), updatedAt: Date.now()
      };
      addHistory(record, 'استيراد', sender, 'استيراد سجل');
      db.sonWorkspaceRecords.push(record);
      return record;
    });
    await save('✅ تم استيراد ' + created.length + ' سجل.\n' + created.map(item => item.id + ' — ' + item.title).join('\n'));
    return true;
  }

  if (action === 'تقرير') {
    const items = records().filter(record => !record.deletedAt);
    const average = items.flatMap(item => item.ratings || []).reduce((sum, item, _, all) => sum + Number(item.score || 0) / (all.length || 1), 0);
    const byStatus = items.reduce((result, item) => {
      result[item.status] = (result[item.status] || 0) + 1;
      return result;
    }, {});
    await send('📊 تقرير ' + section.title + '\nالإجمالي: ' + items.length +
      '\nمسودة: ' + (byStatus.draft || 0) + '\nنشط: ' + (byStatus.active || 0) +
      '\nمعتمد: ' + (byStatus.approved || 0) + '\nمرفوض: ' + (byStatus.rejected || 0) +
      '\nمتوسط التقييم: ' + (items.some(item => (item.ratings || []).length) ? average.toFixed(2) : 'لا يوجد'));
    return true;
  }

  const [id, field1 = '', field2 = ''] = splitFields(args);
  const record = findRecord(id);
  if (!record) {
    await send('لم أجد سجلًا بهذا المعرّف في ' + section.title + '.\nاكتب ' + command + ' المعرّف الصحيح.');
    return true;
  }
  if (['تعديل', 'تحديث', 'حذف', 'تفعيل', 'تعطيل', 'اعتماد', 'رفض', 'أرشفة', 'استعادة', 'نسخ', 'تقييم', 'مشاركة', 'إلغاء مشاركة'].includes(action) &&
      !canManage(record, sender, scope, groupScoped, admin)) {
    await send('⛔ لا تملك صلاحية تعديل هذا السجل.');
    return true;
  }

  if (action === 'تفاصيل' || action === 'معاينة') {
    await send((action === 'تفاصيل' ? '🧾 تفاصيل ' : '👁️ معاينة ') + section.title +
      '\nالمعرّف: ' + record.id + '\nالعنوان: ' + record.title +
      '\nالحالة: ' + record.status + '\nالوصف: ' + (record.description || 'بدون وصف') +
      '\nتاريخ الإنشاء: ' + new Date(record.createdAt).toLocaleString('ar-EG') +
      (action === 'تفاصيل' ? '\nالمشاركون: ' + (record.sharedWith || []).length + '\nالتقييمات: ' + (record.ratings || []).length : ''));
    return true;
  }

  if (action === 'تعديل') {
    if (!field1 && !field2) { await send('استخدم: ' + command + ' المعرّف|العنوان الجديد|الوصف الجديد'); return true; }
    if (field1) record.title = field1.slice(0, 120);
    if (field2) record.description = field2.slice(0, 1000);
    addHistory(record, 'تعديل', sender, 'تعديل بيانات السجل');
    await save('✏️ تم تعديل السجل ' + record.id + '.');
    return true;
  }

  if (action === 'تحديث') {
    if (!field1) { await send('استخدم: ' + command + ' المعرّف|ملاحظة التحديث'); return true; }
    record.lastUpdateNote = field1.slice(0, 300);
    addHistory(record, 'تحديث', sender, record.lastUpdateNote);
    await save('🔄 تم تحديث السجل وإضافة ملاحظة متابعة.');
    return true;
  }

  if (action === 'حذف') {
    record.deletedAt = Date.now();
    record.status = 'deleted';
    addHistory(record, 'حذف', sender, 'حذف منطقي مع الاحتفاظ بإمكانية الاستعادة');
    await save('🗑️ تم نقل السجل إلى المحذوفات ويمكن استعادته بأمر ' + command.replace('.حذف', '.استعادة') + ' ' + record.id);
    return true;
  }

  if (action === 'تفعيل' || action === 'تعطيل' || action === 'اعتماد' || action === 'رفض') {
    const statuses = { 'تفعيل': 'active', 'تعطيل': 'inactive', 'اعتماد': 'approved', 'رفض': 'rejected' };
    record.status = statuses[action];
    addHistory(record, action, sender, 'تغيير حالة السجل');
    await save('✅ تم تحديث حالة السجل إلى: ' + record.status);
    return true;
  }

  if (action === 'أرشفة') {
    record.archivedAt = Date.now();
    record.status = 'archived';
    addHistory(record, 'أرشفة', sender, 'أرشفة السجل');
    await save('📦 تمت أرشفة السجل ' + record.id + '.');
    return true;
  }

  if (action === 'استعادة') {
    record.deletedAt = null;
    record.archivedAt = null;
    record.status = 'active';
    addHistory(record, 'استعادة', sender, 'استعادة السجل');
    await save('♻️ تمت استعادة السجل ' + record.id + '.');
    return true;
  }

  if (action === 'نسخ') {
    const copy = {
      ...record, id: makeId(), title: 'نسخة من ' + record.title, owner: sender, scope,
      status: 'draft', archivedAt: null, deletedAt: null, sharedWith: [], ratings: [],
      history: [], createdAt: Date.now(), updatedAt: Date.now()
    };
    addHistory(copy, 'نسخ', sender, 'نسخ من ' + record.id);
    db.sonWorkspaceRecords.push(copy);
    await save('📄 تم نسخ السجل.\nالمعرّف الجديد: ' + copy.id);
    return true;
  }

  if (action === 'تقييم') {
    const score = Number(field1);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      await send('استخدم: ' + command + ' المعرّف|تقييم من 1 إلى 5|تعليق اختياري');
      return true;
    }
    record.ratings ||= [];
    record.ratings.push({ by: sender, score, note: field2.slice(0, 200), at: Date.now() });
    addHistory(record, 'تقييم', sender, score + '/5');
    await save('⭐ تم حفظ تقييمك ' + score + '/5 للسجل ' + record.id + '.');
    return true;
  }

  if (action === 'سجل') {
    const history = record.history || [];
    await send('📜 سجل ' + record.title + '\n' +
      (history.length ? history.slice(-15).reverse().map((item, index) =>
        (index + 1) + '. ' + item.action + ' — ' + item.actor + ' — ' +
        new Date(item.at).toLocaleString('ar-EG') + (item.detail ? ' — ' + item.detail : '')).join('\n') : 'لا يوجد سجل تغييرات.'));
    return true;
  }

  if (action === 'صلاحيات') {
    await send('🔐 صلاحيات ' + record.title + '\nالمالك: ' + record.owner +
      '\nالمشاركون: ' + ((record.sharedWith || []).length ? record.sharedWith.join('\n') : 'لا يوجد') +
      '\nالتعديل متاح للمالك أو مشرف المجموعة.');
    return true;
  }

  if (action === 'مشاركة' || action === 'إلغاء مشاركة') {
    const target = mentionedTarget(message, field1);
    if (!target) { await send('استخدم: ' + command + ' المعرّف|@العضو'); return true; }
    record.sharedWith ||= [];
    if (action === 'مشاركة') {
      if (!record.sharedWith.includes(target)) record.sharedWith.push(target);
      addHistory(record, 'مشاركة', sender, target);
      await save('🔗 تمت مشاركة السجل مع ' + target + '.');
    } else {
      record.sharedWith = record.sharedWith.filter(value => value !== target);
      addHistory(record, 'إلغاء مشاركة', sender, target);
      await save('🔒 تم إلغاء مشاركة السجل مع ' + target + '.');
    }
    return true;
  }

  return false;
}
