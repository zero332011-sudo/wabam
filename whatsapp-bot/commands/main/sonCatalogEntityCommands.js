import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { SON_COMMAND_CATALOG } from '../main/commandCatalog.js';

const ACTIONS = [
  ['.إلغاء مشاركة', 'unshare'],
  ['.استعراض', 'list'],
  ['.إنشاء', 'create'],
  ['.تعديل', 'edit'],
  ['.حذف', 'delete'],
  ['.قائمة', 'list'],
  ['.تفاصيل', 'details'],
  ['.تفعيل', 'activate'],
  ['.تعطيل', 'deactivate'],
  ['.اعتماد', 'approve'],
  ['.رفض', 'reject'],
  ['.أرشفة', 'archive'],
  ['.استعادة', 'restore'],
  ['.تصدير', 'export'],
  ['.استيراد', 'import'],
  ['.معاينة', 'preview'],
  ['.تقييم', 'rate'],
  ['.سجل', 'log'],
  ['.تقرير', 'report'],
  ['.إعدادات', 'settings'],
  ['.صلاحيات', 'permissions'],
  ['.مشاركة', 'share'],
  ['.تحديث', 'edit']
];

const entitySection = id => {
  const number = Number(String(id || '').replace('section-', ''));
  return Number.isInteger(number) && ((number >= 44 && number <= 74) || number === 9);
};
const commandMap = new Map();
for (const section of SON_COMMAND_CATALOG.filter(item => entitySection(item.id))) {
  for (const command of section.commands || []) {
    const action = ACTIONS.find(([prefix]) => command.startsWith(prefix + ' '));
    if (!action) continue;
    const entity = command.slice(action[0].length).trim();
    if (section.id === 'section-9' && entity !== 'تشغيل الفعاليات') continue;
    commandMap.set(command, { sectionId: section.id, sectionTitle: section.title, entity, action: action[1] });
  }
}
export const SON_CATALOG_ENTITY_COMMANDS = [...commandMap.keys()];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1600);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'ENT-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(3).toString('hex').toUpperCase();
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.senderPn || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const isAdmin = sender => isDeveloper(sender) || isOwner(sender);

export async function sonCatalogEntityCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_CATALOG_ENTITY_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;

  const meta = commandMap.get(command);
  const action = meta.action;
  const args = clean(text.slice(command.length));
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const scope = jid.endsWith('@g.us') ? jid : sender;
  const db = getDB();
  db.sonCatalogEntities ||= {};
  db.sonCatalogEntityLogs ||= {};
  db.sonCatalogEntitySettings ||= {};
  const records = db.sonCatalogEntities[meta.sectionId] ||= [];
  const logs = db.sonCatalogEntityLogs[meta.sectionId] ||= [];
  const settings = db.sonCatalogEntitySettings[meta.sectionId] ||= {};
  const admin = isAdmin(sender);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const visible = item => item.scope === scope && (admin || item.owner === sender || item.shared);
  const find = id => records.find(item => item.id.toLowerCase() === String(id || '').toLowerCase() && visible(item));
  const log = (item, event, detail = '') => {
    logs.push({ id: item?.id || null, owner: sender, event, detail, at: Date.now() });
    if (logs.length > 300) logs.splice(0, logs.length - 300);
  };
  const persist = async body => { saveDB(db); await send(body); };
  const usage = example => send('ℹ️ ' + meta.sectionTitle + '\nالاستخدام: ' + example);

  if (action === 'create') {
    const [title, description] = split(args);
    if (!title) { await usage(command + ' عنوان العنصر|الوصف'); return true; }
    const item = {
      id: makeId(), sectionId: meta.sectionId, entity: meta.entity, title, description: description || '',
      owner: sender, scope, status: 'draft', active: false, shared: false,
      ratings: [], createdAt: Date.now(), updatedAt: Date.now()
    };
    records.push(item);
    log(item, 'create', title);
    await persist('✅ تم إنشاء «' + title + '» ضمن ' + meta.entity + '.\nالمعرّف: ' + item.id);
    return true;
  }

  if (action === 'list') {
    const rows = records.filter(item => visible(item) && (item.status !== 'deleted'));
    await send('📚 『 ' + meta.entity + ' 』\n' + (rows.length
      ? rows.slice(-30).reverse().map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.title + ' — ' + item.status + (item.active ? ' — مفعّل' : '')).join('\n')
      : 'لا توجد عناصر محفوظة بعد. استخدم ' + command.replace(/^\.(?:قائمة|استعراض)/, '.إنشاء') + ' لإضافة أول عنصر.'));
    return true;
  }

  if (action === 'settings') {
    if (!args) {
      const entries = Object.entries(settings);
      await send('⚙️ إعدادات ' + meta.entity + '\n' + (entries.length ? entries.map(([key, value]) => '• ' + key + ': ' + value).join('\n') : 'لا توجد إعدادات مخصصة.'));
      return true;
    }
    if (!admin) { await send('⛔ تعديل إعدادات هذا القسم متاح لمالك البوت فقط.'); return true; }
    const [key, value] = split(args);
    if (!key || !value) { await usage(command + ' اسم الإعداد|القيمة'); return true; }
    settings[key] = value;
    logs.push({ id: null, owner: sender, event: 'settings', detail: key, at: Date.now() });
    await persist('✅ تم تحديث إعداد «' + key + '».');
    return true;
  }

  if (action === 'log') {
    const rows = logs.filter(item => item.owner === sender || admin).slice(-20).reverse();
    await send('🧾 سجل ' + meta.entity + '\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. ' + item.event + (item.id ? ' [' + item.id + ']' : '') + (item.detail ? ' — ' + item.detail : '') + ' — ' + new Date(item.at).toLocaleString('ar-EG')).join('\n')
      : 'لا توجد عمليات مسجلة.'));
    return true;
  }

  if (action === 'report') {
    const rows = records.filter(visible);
    const count = status => rows.filter(item => item.status === status).length;
    await send('📊 تقرير ' + meta.entity + '\nالإجمالي: ' + rows.length +
      '\nمسودة: ' + count('draft') + '\nنشط: ' + count('active') +
      '\nمعتمد: ' + count('approved') + '\nمرفوض: ' + count('rejected') +
      '\nمؤرشف: ' + count('archived') + '\nمشارك: ' + rows.filter(item => item.shared).length);
    return true;
  }

  if (action === 'export') {
    const rows = records.filter(visible).slice(-20).map(({ id, entity, title, description, status, active, shared, createdAt, updatedAt }) =>
      ({ id, entity, title, description, status, active, shared, createdAt, updatedAt }));
    await send('📤 تصدير ' + meta.entity + '\n' + JSON.stringify(rows).slice(0, 3500));
    return true;
  }

  if (action === 'import') {
    if (!args) { await usage(command + ' بيانات JSON'); return true; }
    let imported;
    try { imported = JSON.parse(args); } catch { await send('⚠️ صيغة JSON غير صالحة.'); return true; }
    const rows = Array.isArray(imported) ? imported : [imported];
    if (!rows.length || rows.length > 20 || rows.some(item => !item || typeof item !== 'object' || !clean(item.title))) {
      await send('⚠️ الاستيراد يقبل من 1 إلى 20 عنصرًا، ولكل عنصر عنوان صالح.'); return true;
    }
    for (const source of rows) {
      const item = {
        id: makeId(), sectionId: meta.sectionId, entity: meta.entity,
        title: clean(source.title), description: clean(source.description),
        owner: sender, scope, status: 'draft', active: false, shared: false,
        ratings: [], createdAt: Date.now(), updatedAt: Date.now()
      };
      records.push(item);
      log(item, 'import', item.title);
    }
    await persist('✅ تم استيراد ' + rows.length + ' عنصرًا إلى ' + meta.entity + '.');
    return true;
  }

  if (action === 'rate') {
    const [id, scoreText, note] = split(args);
    const item = find(id);
    const score = Number(scoreText);
    if (!item || !Number.isInteger(score) || score < 1 || score > 5) {
      await usage(command + ' ENT-ID|تقييم من 1 إلى 5|ملاحظة'); return true;
    }
    item.ratings ||= [];
    item.ratings.push({ owner: sender, score, note: note || '', at: Date.now() });
    item.updatedAt = Date.now();
    log(item, 'rate', String(score));
    await persist('⭐ تم حفظ تقييم ' + score + '/5 للعنصر «' + item.title + '».');
    return true;
  }

  const [id, title, description] = split(args);
  if (!id) { await usage(command + ' ENT-ID'); return true; }
  const item = find(id);
  if (!item) { await send('❌ العنصر غير موجود في ' + meta.entity + ' أو لا تملك صلاحية الوصول إليه.'); return true; }

  if (action === 'details' || action === 'preview') {
    await send((action === 'preview' ? '👁️ معاينة ' : '📄 تفاصيل ') + meta.entity +
      '\nالعنوان: ' + item.title + '\nالمعرّف: ' + item.id + '\nالوصف: ' + (item.description || 'لا يوجد') +
      '\nالحالة: ' + item.status + '\nالتفعيل: ' + (item.active ? 'مفعّل' : 'متوقف') +
      '\nالمشاركة: ' + (item.shared ? 'مفعّلة' : 'خاصة') +
      '\nالتقييم: ' + (item.ratings?.length ? (item.ratings.reduce((sum, row) => sum + row.score, 0) / item.ratings.length).toFixed(1) + '/5' : 'لا يوجد'));
    return true;
  }

  if (action === 'permissions') {
    await send('🔐 صلاحيات ' + item.title + ': ' + (item.shared ? 'مشترك' : 'خاص') +
      '\nللتغيير: ' + command + ' ' + item.id + '|مشترك أو خاص');
    if (title) {
      if (!canManage(item, sender, admin)) { await send('⛔ لا تملك صلاحية تعديل هذا العنصر.'); return true; }
      item.shared = ['مشترك', 'عام', 'shared', 'public'].includes(title.toLowerCase());
      item.updatedAt = Date.now();
      log(item, 'permissions', item.shared ? 'shared' : 'private');
      await persist('✅ تم تحديث صلاحية العنصر.');
    }
    return true;
  }

  if (action === 'delete') {
    if (!canManage(item, sender, admin)) { await send('⛔ لا تملك صلاحية حذف هذا العنصر.'); return true; }
    records.splice(records.indexOf(item), 1);
    log(item, 'delete', item.title);
    await persist('🗑️ تم حذف «' + item.title + '».');
    return true;
  }

  if (action === 'edit') {
    if (!canManage(item, sender, admin)) { await send('⛔ لا تملك صلاحية تعديل هذا العنصر.'); return true; }
    if (!title) { await usage(command + ' ENT-ID|العنوان الجديد|الوصف الجديد'); return true; }
    item.title = title;
    item.description = description || item.description;
    item.updatedAt = Date.now();
    log(item, 'edit', item.title);
    await persist('✏️ تم تحديث «' + item.title + '».');
    return true;
  }

  if (action === 'activate' || action === 'deactivate' || action === 'approve' || action === 'reject' || action === 'archive' || action === 'restore' || action === 'share' || action === 'unshare') {
    if (!canManage(item, sender, admin)) { await send('⛔ لا تملك صلاحية إدارة هذا العنصر.'); return true; }
    const states = {
      activate: ['active', true], deactivate: ['inactive', false],
      approve: ['approved', item.active], reject: ['rejected', false],
      archive: ['archived', false], restore: ['draft', false]
    };
    if (action === 'share' || action === 'unshare') item.shared = action === 'share';
    else { item.status = states[action][0]; item.active = states[action][1]; }
    item.updatedAt = Date.now();
    log(item, action, item.title);
    await persist(action === 'share' ? '🔗 تمت مشاركة العنصر.' :
      action === 'unshare' ? '🔒 تم إلغاء مشاركة العنصر.' :
      '✅ تم تحديث حالة «' + item.title + '» إلى ' + item.status + '.');
    return true;
  }

  return false;
}

function canManage(item, sender, admin) {
  return admin || item.owner === sender;
}
