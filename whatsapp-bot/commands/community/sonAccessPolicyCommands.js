import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';

export const SON_ACCESS_POLICY_COMMANDS = [
  '.عرض الوصول والصلاحيات', '.إنشاء الوصول والصلاحيات', '.تعديل الوصول والصلاحيات',
  '.حذف الوصول والصلاحيات', '.بحث الوصول والصلاحيات', '.استعراض الوصول والصلاحيات',
  '.تفاصيل الوصول والصلاحيات', '.تفعيل الوصول والصلاحيات', '.تعطيل الوصول والصلاحيات',
  '.اعتماد الوصول والصلاحيات', '.رفض الوصول والصلاحيات', '.أرشفة الوصول والصلاحيات',
  '.استعادة الوصول والصلاحيات', '.تصدير الوصول والصلاحيات', '.استيراد الوصول والصلاحيات',
  '.نسخ الوصول والصلاحيات', '.معاينة الوصول والصلاحيات', '.تقييم الوصول والصلاحيات',
  '.سجل الوصول والصلاحيات', '.تقرير الوصول والصلاحيات', '.إعدادات الوصول والصلاحيات',
  '.صلاحيات الوصول والصلاحيات', '.مشاركة الوصول والصلاحيات',
  '.إلغاء مشاركة الوصول والصلاحيات', '.تحديث الوصول والصلاحيات'
];

const clean = value => String(value || '').trim().slice(0, 1800);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'policy-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_ACCESS_POLICY_COMMANDS].sort((a, b) => b.length - a.length)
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
  group.sonMembership ||= {};
  group.sonMembership.policies = Array.isArray(group.sonMembership.policies) ? group.sonMembership.policies : [];
  group.sonMembership.policyLog = Array.isArray(group.sonMembership.policyLog) ? group.sonMembership.policyLog : [];
  group.sonMembership.settings = { approvalRequired: true, ...(group.sonMembership.settings || {}) };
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
const policyBy = (policies, key) => policies.find(item =>
  item.id.toLowerCase() === String(key || '').toLowerCase() ||
  item.title.toLocaleLowerCase() === String(key || '').toLocaleLowerCase());
const visibleTo = (item, sender, admin) => admin ||
  (item.shared && ['approved', 'active'].includes(item.status)) || sameUser(item.createdBy, sender);
const logAction = (group, item, sender, action, details = '') => {
  group.sonMembership.policyLog.push({
    id: makeId(), policyId: item?.id || null, sender, action, details, at: Date.now()
  });
  if (group.sonMembership.policyLog.length > 500) {
    group.sonMembership.policyLog.splice(0, group.sonMembership.policyLog.length - 500);
  }
};

export function sonAccessPolicyPermissionEnabled(db, groupJid, permission) {
  const policies = db.groups?.[groupJid]?.sonMembership?.policies || [];
  const policy = policies.find(item => item.permission === permission);
  return !policy || policy.status === 'active';
}

export async function sonAccessPolicyCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('🔐 إدارة سياسات الوصول تعمل داخل مجموعات واتساب.'); return true; }

  const db = getDB();
  const group = ensureGroup(db, jid);
  const admin = await isGroupAdmin(sock, jid, sender);
  const policies = group.sonMembership.policies;
  const itemKey = split(args)[0];
  const item = policyBy(policies, itemKey);
  const persist = async body => { saveDB(db); await send(body); };
  const requireAdmin = async () => {
    if (admin) return true;
    await send('⛔ هذا الإجراء متاح لمشرفي المجموعة فقط.');
    return false;
  };
  const listItems = items => items.map((entry, index) =>
    (index + 1) + '. [' + entry.id + '] ' + entry.title + ' — ' + entry.permission + ' — ' + entry.status).join('\n');

  if (command === '.إنشاء الوصول والصلاحيات' || command === '.استيراد الوصول والصلاحيات') {
    const [title, permission, description] = split(args);
    if (!title || !permission) {
      await send('الصيغة: ' + command + ' اسم السياسة | اسم الصلاحية | وصف السياسة');
      return true;
    }
    if (permission.length > 100 || /[\r\n]/.test(permission)) { await send('اسم الصلاحية غير صالح.'); return true; }
    if (policies.some(value => value.permission === permission)) {
      await send('⚠️ توجد سياسة أخرى مرتبطة بهذه الصلاحية. عدّل السياسة الموجودة أو أرشفها أولًا.');
      return true;
    }
    const created = {
      id: makeId(), title, permission, description: description || '',
      createdBy: sender, createdAt: Date.now(), updatedAt: Date.now(),
      status: 'draft', shared: false, ratings: [], rejectionReason: ''
    };
    policies.push(created);
    logAction(group, created, sender, command === '.استيراد الوصول والصلاحيات' ? 'import' : 'create');
    await persist('✅ تم حفظ سياسة الوصول كمسودة. رقمها: ' + created.id);
    return true;
  }

  if (command === '.عرض الوصول والصلاحيات' || command === '.استعراض الوصول والصلاحيات') {
    const visible = policies.filter(entry => visibleTo(entry, sender, admin));
    await send('🔐 『 سياسات الوصول والصلاحيات 』\n' +
      (visible.length ? listItems(visible.slice(-30).reverse()) : 'لا توجد سياسات متاحة للعرض.'));
    return true;
  }

  if (command === '.بحث الوصول والصلاحيات') {
    if (!args) { await send('اكتب كلمة للبحث في اسم السياسة أو الصلاحية أو الوصف.'); return true; }
    const query = args.toLocaleLowerCase();
    const results = policies.filter(entry => visibleTo(entry, sender, admin) &&
      [entry.title, entry.permission, entry.description].some(value => String(value || '').toLocaleLowerCase().includes(query))).slice(0, 20);
    await send('🔎 نتائج البحث (' + results.length + ')\n' + (results.length ? listItems(results) : 'لا توجد نتائج.'));
    return true;
  }

  if (command === '.سجل الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    const logs = group.sonMembership.policyLog.slice(-30).reverse();
    await send('📜 『 سجل سياسات الوصول 』\n' + (logs.length ? logs.map((entry, index) =>
      (index + 1) + '. ' + entry.action + ' — ' + mention(entry.sender) +
      (entry.policyId ? ' — ' + entry.policyId : '') + ' — ' + new Date(entry.at).toLocaleString('ar-EG')).join('\n') :
      'السجل فارغ.'));
    return true;
  }

  if (command === '.تقرير الوصول والصلاحيات') {
    const count = status => policies.filter(entry => entry.status === status).length;
    await send('📊 『 تقرير الوصول والصلاحيات 』\nالإجمالي: ' + policies.length +
      '\nالمسودات: ' + count('draft') + '\nالمعتمدة: ' + count('approved') +
      '\nالنشطة: ' + count('active') + '\nالمعطلة: ' + count('disabled') +
      '\nالمرفوضة: ' + count('rejected') + '\nالمؤرشفة: ' + count('archived'));
    return true;
  }

  if (command === '.إعدادات الوصول والصلاحيات') {
    await send('⚙️ 『 إعدادات سياسات الوصول 』\nاعتماد المشرف قبل التفعيل: ' +
      (group.sonMembership.settings.approvalRequired ? 'مطلوب' : 'غير مطلوب') +
      '\nعدد السياسات: ' + policies.length);
    return true;
  }

  if (command === '.صلاحيات الوصول والصلاحيات') {
    const roles = group.sonMembership.roles || [];
    const permissions = [...new Set([
      ...Object.values(group.sonMembership.directPermissions || {}).flat(),
      ...roles.flatMap(role => role.permissions || []),
      ...policies.filter(entry => entry.status === 'active').map(entry => entry.permission)
    ])].sort((a, b) => a.localeCompare(b, 'ar'));
    await send('🔐 『 الصلاحيات المتاحة 』\n' +
      (permissions.length ? permissions.map((value, index) => (index + 1) + '. ' + value).join('\n') :
        'لا توجد صلاحيات مسجلة.'));
    return true;
  }

  if (!item) { await send('❌ سياسة الوصول غير موجودة. استخدم .عرض الوصول والصلاحيات.'); return true; }
  if (!visibleTo(item, sender, admin)) { await send('⛔ لا تملك صلاحية الوصول إلى هذه السياسة.'); return true; }

  if (command === '.تفاصيل الوصول والصلاحيات') {
    await send('🧾 『 تفاصيل سياسة الوصول 』\nالرقم: ' + item.id +
      '\nالاسم: ' + item.title + '\nالصلاحية: ' + item.permission +
      '\nالحالة: ' + item.status + '\nمشاركة: ' + (item.shared ? 'نعم' : 'لا') +
      '\nالمنشئ: ' + mention(item.createdBy) +
      '\nالتقييمات: ' + item.ratings.length +
      (item.description ? '\nالوصف: ' + item.description : ''));
    return true;
  }

  if (command === '.معاينة الوصول والصلاحيات' || command === '.تصدير الوصول والصلاحيات') {
    await send('🔐 『 ' + item.title + ' 』\nالصلاحية: ' + item.permission +
      (item.description ? '\nالوصف: ' + item.description : '') +
      '\nالحالة: ' + item.status);
    return true;
  }

  if (command === '.تعديل الوصول والصلاحيات' || command === '.تحديث الوصول والصلاحيات') {
    const [id, title, permission, description] = split(args);
    if (!title || !permission) {
      await send('الصيغة: ' + command + ' رقم السياسة | الاسم الجديد | الصلاحية | الوصف');
      return true;
    }
    if (!admin && !sameUser(item.createdBy, sender)) { await send('⛔ لا يمكنك تعديل سياسة لا تملكها.'); return true; }
    if (policies.some(value => value.id !== item.id && value.permission === permission)) {
      await send('⚠️ توجد سياسة أخرى مرتبطة بهذه الصلاحية.'); return true;
    }
    item.title = title;
    item.permission = permission;
    item.description = description || '';
    item.updatedAt = Date.now();
    item.status = 'draft';
    item.shared = false;
    item.approvedAt = null;
    logAction(group, item, sender, 'update');
    await persist('✏️ تم تحديث السياسة وإعادتها للمراجعة كمسودة.');
    return true;
  }

  if (command === '.حذف الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    policies.splice(policies.findIndex(value => value.id === item.id), 1);
    for (const [user, permissions] of Object.entries(group.sonMembership.directPermissions || {})) {
      group.sonMembership.directPermissions[user] = (permissions || []).filter(value => value !== item.permission);
    }
    for (const role of group.sonMembership.roles || []) {
      role.permissions = (role.permissions || []).filter(value => value !== item.permission);
    }
    logAction(group, item, sender, 'delete');
    await persist('🗑️ تم حذف سياسة الوصول نهائيًا.');
    return true;
  }

  if (command === '.أرشفة الوصول والصلاحيات') {
    if (!admin && !sameUser(item.createdBy, sender)) { await send('⛔ لا يمكنك أرشفة سياسة لا تملكها.'); return true; }
    item.status = 'archived';
    item.shared = false;
    item.archivedAt = Date.now();
    logAction(group, item, sender, 'archive');
    await persist('🗄️ تمت أرشفة سياسة الوصول.');
    return true;
  }

  if (command === '.استعادة الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    item.status = 'draft';
    item.shared = false;
    item.restoredAt = Date.now();
    logAction(group, item, sender, 'restore');
    await persist('♻️ تمت استعادة السياسة كمسودة تحتاج إلى المراجعة.');
    return true;
  }

  if (command === '.اعتماد الوصول والصلاحيات' || command === '.رفض الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    item.status = command === '.اعتماد الوصول والصلاحيات' ? 'approved' : 'rejected';
    item.approvedAt = item.status === 'approved' ? Date.now() : null;
    item.rejectionReason = command === '.رفض الوصول والصلاحيات' ? split(args)[1] || 'لم يُذكر سبب' : '';
    item.reviewedBy = sender;
    item.reviewedAt = Date.now();
    logAction(group, item, sender, item.status, item.rejectionReason);
    await persist(item.status === 'approved' ? '✅ تمت الموافقة على سياسة الوصول.' : '❌ تم رفض سياسة الوصول.');
    return true;
  }

  if (command === '.تفعيل الوصول والصلاحيات' || command === '.تعطيل الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    if (command === '.تفعيل الوصول والصلاحيات' && group.sonMembership.settings.approvalRequired &&
        item.status !== 'approved' &&
        !(item.status === 'disabled' && ['approved', 'active'].includes(item.disabledFromStatus))) {
      await send('⚠️ يجب اعتماد السياسة أولًا قبل تفعيلها.'); return true;
    }
    if (command === '.تفعيل الوصول والصلاحيات') {
      if (item.status === 'active') { await send('ℹ️ السياسة مفعلة بالفعل.'); return true; }
      item.status = 'active';
      delete item.disabledFromStatus;
    } else {
      if (item.status === 'disabled') { await send('ℹ️ السياسة معطلة بالفعل.'); return true; }
      item.disabledFromStatus = item.status;
      item.status = 'disabled';
      item.shared = false;
    }
    logAction(group, item, sender, item.status);
    await persist(item.status === 'active' ? '🟢 تم تفعيل سياسة الوصول.' : '⏸️ تم تعطيل سياسة الوصول.');
    return true;
  }

  if (command === '.نسخ الوصول والصلاحيات') {
    const [id, title, permission, description] = split(args);
    if (!title || !permission) {
      await send('الصيغة: .نسخ الوصول والصلاحيات رقم السياسة | الاسم الجديد | الصلاحية الجديدة | الوصف');
      return true;
    }
    if (policies.some(value => value.permission === permission)) {
      await send('⚠️ توجد سياسة بالفعل للصلاحية الجديدة. اختر اسم صلاحية مختلفًا.'); return true;
    }
    const copy = { ...item, id: makeId(), title, permission, description: description || item.description,
      createdBy: sender, createdAt: Date.now(), updatedAt: Date.now(),
      status: 'draft', shared: false, ratings: [], approvedAt: null, disabledFromStatus: undefined };
    policies.push(copy);
    logAction(group, copy, sender, 'copy', item.id);
    await persist('📑 تم نسخ سياسة الوصول كمسودة جديدة. رقمها: ' + copy.id);
    return true;
  }

  if (command === '.تقييم الوصول والصلاحيات') {
    const scoreText = split(args)[1];
    const score = Number(String(scoreText || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit))));
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      await send('الصيغة: .تقييم الوصول والصلاحيات رقم السياسة | تقييم من 1 إلى 5'); return true;
    }
    item.ratings ||= [];
    const previous = item.ratings.find(value => sameUser(value.user, sender));
    if (previous) previous.score = score;
    else item.ratings.push({ user: sender, score, at: Date.now() });
    logAction(group, item, sender, 'rate', String(score));
    await persist('⭐ تم تسجيل تقييمك: ' + score + '/5.');
    return true;
  }

  if (command === '.مشاركة الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    if (!['approved', 'active'].includes(item.status)) {
      await send('⚠️ يجب اعتماد السياسة قبل مشاركتها.'); return true;
    }
    item.shared = true;
    item.sharedAt = Date.now();
    logAction(group, item, sender, 'share');
    await persist('🔗 تمت مشاركة سياسة الوصول مع أعضاء المجموعة.');
    return true;
  }

  if (command === '.إلغاء مشاركة الوصول والصلاحيات') {
    if (!await requireAdmin()) return true;
    item.shared = false;
    item.unsharedAt = Date.now();
    logAction(group, item, sender, 'unshare');
    await persist('🔒 تم إلغاء مشاركة سياسة الوصول.');
    return true;
  }

  return false;
}
