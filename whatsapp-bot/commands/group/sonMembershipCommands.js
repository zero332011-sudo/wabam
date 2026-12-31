import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';
import { isDeveloper } from '../../utils/permissions.js';
import { getSonPermissions, hasSonPermission, SON_PERMISSION_OPTIONS } from '../../utils/sonPermissions.js';

export const SON_MEMBERSHIP_COMMANDS = [
  '.دعوة عضو', '.دعواتي', '.إلغاء دعوة', '.قائمة الدعوات', '.قبول عضو',
  '.رفض عضو', '.تعليق عضوية', '.استعادة عضوية', '.حالة العضوية', '.مدة العضوية',
  '.تجديد عضوية', '.انتهاء العضوية', '.قائمة الموقوفين', '.رفع إيقاف عضو',
  '.منح صلاحية', '.سحب صلاحية', '.قائمة الصلاحيات', '.صلاحياتي', '.إنشاء دور',
  '.تعديل دور', '.حذف دور', '.أدوار المجموعة', '.أعضاء الدور',
  '.إضافة عضو لدور', '.إزالة عضو من دور'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 300);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + randomBytes(3).toString('hex').toUpperCase();
const commandOf = text => [...SON_MEMBERSHIP_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const sameUser = (a, b) => String(a || '') === String(b || '') ||
  (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const targetOf = message => getTargetJid(message) ||
  message?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || null;
const ensureGroup = (db, jid) => {
  db.groups ||= {};
  db.groups[jid] ||= {};
  const group = db.groups[jid];
  group.sonMembershipInvites = Array.isArray(group.sonMembershipInvites) ? group.sonMembershipInvites : [];
  group.sonMembershipRecords = Array.isArray(group.sonMembershipRecords) ? group.sonMembershipRecords : [];
  group.sonSuspensions = Array.isArray(group.sonSuspensions) ? group.sonSuspensions : [];
  group.sonRoles = Array.isArray(group.sonRoles) ? group.sonRoles : [];
  group.sonRoleAssignments = Array.isArray(group.sonRoleAssignments) ? group.sonRoleAssignments : [];
  group.sonPermissions = Array.isArray(group.sonPermissions) ? group.sonPermissions : [];
  return group;
};
const recordFor = (group, user) => group.sonMembershipRecords.find(item => sameUser(item.jid, user));
const roleFor = (group, value) => group.sonRoles.find(item => item.id === value || item.name.toLocaleLowerCase() === String(value || '').toLocaleLowerCase());
const permissionNames = Object.entries(SON_PERMISSION_OPTIONS).map(([key, label]) => key + ' — ' + label).join('\n');
async function canManage(sock, db, jid, sender) {
  if (isDeveloper(sender) || hasSonPermission(db, jid, sender, 'membership.manage')) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value => sameUser(value, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}

export async function sonMembershipCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('👥 إدارة العضوية والصلاحيات تعمل داخل مجموعات واتساب.'); return true; }
  const db = getDB();
  const group = ensureGroup(db, jid);
  const manage = await canManage(sock, db, jid, sender);
  const persist = async body => { saveDB(db); await send(body); };
  const [key, second, third] = split(args);
  const invite = group.sonMembershipInvites.find(item => item.id === key);
  const target = targetOf(message) || (key.includes('@') ? key : null);

  if (command === '.دعوة عضو') {
    if (!manage) { await send('⛔ دعوة الأعضاء متاحة لمشرفي المجموعة أو أصحاب صلاحية membership.manage.'); return true; }
    if (!target || sameUser(target, sender)) { await send('اعمل منشن للعضو المراد دعوته: .دعوة عضو @عضو'); return true; }
    if (group.sonSuspensions.some(item => sameUser(item.jid, target))) { await send('⛔ هذا العضو موقوف في نظام عضوية SON BOT.'); return true; }
    const existingRecord = recordFor(group, target);
    if (existingRecord?.status === 'active' && (!existingRecord.expiresAt || existingRecord.expiresAt > Date.now())) { await send('ℹ️ العضو مسجل بالفعل في نظام العضوية.'); return true; }
    const pending = group.sonMembershipInvites.find(item => sameUser(item.jid, target) && item.status === 'pending');
    if (pending) { await send('ℹ️ توجد دعوة معلقة لهذا العضو بالفعل. رقمها: ' + pending.id); return true; }
    const created = { id: makeId('invite'), jid: target, invitedBy: sender, createdAt: Date.now(), status: 'pending' };
    group.sonMembershipInvites.push(created);
    saveDB(db);
    try { await sock.sendMessage(target, { text: '📨 تمت دعوتك للانضمام إلى نظام عضوية المجموعة. للقبول أرسل داخل المجموعة: .قبول عضو ' + created.id + '، وللرفض: .رفض عضو ' + created.id }); } catch {}
    await send('📨 تم إنشاء دعوة للعضو ' + mention(target) + '. رقم الدعوة: ' + created.id);
    return true;
  }

  if (command === '.دعواتي' || command === '.قائمة الدعوات') {
    const invites = command === '.دعواتي'
      ? group.sonMembershipInvites.filter(item => sameUser(item.jid, sender) && item.status === 'pending')
      : group.sonMembershipInvites.filter(item => item.status === 'pending');
    if (command === '.قائمة الدعوات' && !manage) { await send('⛔ قائمة الدعوات الكاملة متاحة للمشرفين فقط. استخدم .دعواتي لعرض دعواتك.'); return true; }
    await send('📨 『 ' + command.slice(1) + ' 』\n' +
      (invites.length ? invites.map((item, i) => (i + 1) + '. [' + item.id + '] ' + mention(item.jid) +
        ' — بواسطة ' + mention(item.invitedBy)).join('\n') : 'لا توجد دعوات معلقة.'));
    return true;
  }

  if (command === '.قبول عضو' || command === '.رفض عضو') {
    const selected = group.sonMembershipInvites.find(item => item.id === key && item.status === 'pending');
    if (!selected) { await send('❌ الدعوة غير موجودة أو انتهت صلاحيتها. استخدم .دعواتي.'); return true; }
    if (!sameUser(selected.jid, sender)) { await send('⛔ لا يمكنك قبول أو رفض دعوة موجهة إلى عضو آخر.'); return true; }
    selected.status = command === '.قبول عضو' ? 'accepted' : 'rejected';
    selected.respondedAt = Date.now();
    if (command === '.قبول عضو') {
      const existing = recordFor(group, sender);
      if (existing) { existing.status = 'active'; existing.joinedAt ||= Date.now(); existing.expiresAt = null; }
      else group.sonMembershipRecords.push({ jid: sender, status: 'active', joinedAt: Date.now(), expiresAt: null, invitedBy: selected.invitedBy });
    }
    await persist(command === '.قبول عضو' ? '✅ تم قبول الدعوة وتفعيل عضويتك داخل نظام SON BOT.' : 'تم رفض الدعوة.');
    return true;
  }

  if (command === '.إلغاء دعوة') {
    const selected = group.sonMembershipInvites.find(item => item.id === key && item.status === 'pending');
    if (!selected) { await send('❌ الدعوة غير موجودة.'); return true; }
    if (!manage && !sameUser(selected.invitedBy, sender)) { await send('⛔ لا يمكنك إلغاء هذه الدعوة.'); return true; }
    selected.status = 'cancelled'; selected.cancelledAt = Date.now();
    await persist('🗑️ تم إلغاء الدعوة.');
    return true;
  }

  if (command === '.حالة العضوية' || command === '.مدة العضوية') {
    const member = target || sender;
    if (!sameUser(member, sender) && !manage) { await send('⛔ يمكنك عرض عضويتك فقط.'); return true; }
    const item = recordFor(group, member);
    const suspension = group.sonSuspensions.find(value => sameUser(value.jid, member));
    if (!item) { await send('ℹ️ لا يوجد سجل عضوية لهذا العضو في نظام SON BOT.'); return true; }
    const days = Math.max(0, Math.floor((Date.now() - item.joinedAt) / 86400000));
    const expired = Boolean(item.expiresAt && item.expiresAt <= Date.now());
    const remaining = item.expiresAt ? Math.ceil((item.expiresAt - Date.now()) / 86400000) : null;
    await send((command === '.حالة العضوية' ? '👤 حالة العضوية' : '⏳ مدة العضوية') +
      '\nالعضو: ' + mention(member) + '\nالحالة: ' + (suspension ? 'موقوفة' : expired ? 'منتهية' : item.status) +
      '\nتاريخ البداية: ' + new Date(item.joinedAt).toLocaleDateString('ar-EG') +
      '\nالمدة: ' + days + ' يوم' + (item.expiresAt ? '\nالانتهاء: ' + new Date(item.expiresAt).toLocaleDateString('ar-EG') +
        '\nالمتبقي: ' + remaining + ' يوم' : '\nالانتهاء: غير محدد'));
    return true;
  }

  if (command === '.تعليق عضوية' || command === '.استعادة عضوية' || command === '.رفع إيقاف عضو') {
    if (!manage) { await send('⛔ هذا الإجراء متاح لمشرفي المجموعة فقط.'); return true; }
    const member = target || key;
    if (!member || member === args) { await send('اعمل منشن للعضو المستهدف.'); return true; }
    const existing = recordFor(group, member);
    if (command === '.تعليق عضوية') {
      const reason = second || 'لم يذكر سبب';
      group.sonSuspensions = group.sonSuspensions.filter(item => !sameUser(item.jid, member));
      group.sonSuspensions.push({ jid: member, reason, by: sender, at: Date.now() });
      if (existing) existing.status = 'suspended';
      await persist('⛔ تم تعليق العضوية داخل نظام SON BOT للعضو ' + mention(member) + '. هذا لا يزيله من مجموعة واتساب.');
      return true;
    }
    if (command === '.استعادة عضوية') {
      if (!existing) { await send('ℹ️ لا يوجد سجل عضوية لاستعادته.'); return true; }
      group.sonSuspensions = group.sonSuspensions.filter(item => !sameUser(item.jid, member));
      existing.status = existing.expiresAt && existing.expiresAt <= Date.now() ? 'expired' : 'active';
      await persist(existing.status === 'expired' ? '♻️ تمت استعادة السجل، لكن مدة العضوية منتهية وتحتاج إلى تجديد.' : '♻️ تمت استعادة سجل العضوية.');
    } else {
      const before = group.sonSuspensions.length;
      group.sonSuspensions = group.sonSuspensions.filter(item => !sameUser(item.jid, member));
      if (before === group.sonSuspensions.length) { await send('ℹ️ لا يوجد إيقاف مسجل لهذا العضو.'); return true; }
      if (existing) existing.status = existing.expiresAt && existing.expiresAt <= Date.now() ? 'expired' : 'active';
      await persist('✅ تم رفع الإيقاف الداخلي عن العضو.');
    }
    return true;
  }

  if (command === '.تجديد عضوية') {
    if (!manage) { await send('⛔ تجديد العضويات متاح لمشرفي المجموعة فقط.'); return true; }
    const member = target || key;
    const days = Number(second);
    if (!member || !Number.isInteger(days) || days < 1 || days > 3650) { await send('الصيغة: .تجديد عضوية @عضو | عدد الأيام (1 إلى 3650)'); return true; }
    let item = recordFor(group, member);
    if (!item) {
      item = { jid: member, status: 'active', joinedAt: Date.now(), expiresAt: null };
      group.sonMembershipRecords.push(item);
    }
    item.status = 'active';
    item.expiresAt = Date.now() + days * 86400000;
    await persist('🔄 تم تجديد عضوية ' + mention(member) + ' لمدة ' + days + ' يومًا.');
    return true;
  }

  if (command === '.انتهاء العضوية') {
    if (!manage) { await send('⛔ تقرير انتهاء العضوية متاح للمشرفين فقط.'); return true; }
    const expired = group.sonMembershipRecords.filter(item => item.expiresAt && item.expiresAt <= Date.now());
    for (const item of expired) item.status = 'expired';
    if (expired.length) saveDB(db);
    await send('⌛ 『 العضويات المنتهية 』\n' +
      (expired.length ? expired.map(item => mention(item.jid) + ' — انتهت ' + new Date(item.expiresAt).toLocaleDateString('ar-EG')).join('\n') : 'لا توجد عضويات منتهية.'));
    return true;
  }

  if (command === '.قائمة الموقوفين') {
    if (!manage) { await send('⛔ قائمة الموقوفين متاحة للمشرفين فقط.'); return true; }
    await send('⛔ 『 الموقوفون في نظام SON BOT 』\n' +
      (group.sonSuspensions.length ? group.sonSuspensions.map(item => mention(item.jid) + ' — ' + item.reason).join('\n') : 'لا يوجد أعضاء موقوفون.'));
    return true;
  }

  if (command === '.قائمة الصلاحيات') {
    await send('🔐 『 صلاحيات SON BOT الداخلية 』\n' + Object.entries(SON_PERMISSION_OPTIONS).map(([key, label]) => key + ' — ' + label).join('\n') +
      '\n\nهذه صلاحيات داخل البوت وليست صلاحيات مشرف واتساب.');
    return true;
  }

  if (command === '.صلاحياتي') {
    const permissions = getSonPermissions(db, jid, sender);
    await send('🔑 『 صلاحياتي 』\n' +
      (permissions.length ? permissions.map(value => value + ' — ' + (SON_PERMISSION_OPTIONS[value] || value)).join('\n') : 'لا توجد صلاحيات SON إضافية مسندة لحسابك.'));
    return true;
  }

  if (command === '.منح صلاحية' || command === '.سحب صلاحية') {
    if (!manage) { await send('⛔ منح أو سحب الصلاحيات متاح لمشرفي المجموعة فقط.'); return true; }
    const member = target || key;
    const permission = second;
    if (!member || !Object.hasOwn(SON_PERMISSION_OPTIONS, permission)) { await send('الصيغة: ' + command + ' @عضو | permission.key\nاستخدم .قائمة الصلاحيات.'); return true; }
    group.sonPermissions ||= [];
    let entry = group.sonPermissions.find(item => sameUser(item.jid, member));
    if (!entry) { entry = { jid: member, permissions: [] }; group.sonPermissions.push(entry); }
    if (command === '.منح صلاحية') {
      if (!entry.permissions.includes(permission)) entry.permissions.push(permission);
    } else entry.permissions = entry.permissions.filter(value => value !== permission);
    await persist(command === '.منح صلاحية' ? '✅ تم منح ' + permission + ' إلى ' + mention(member) + '.' : 'تم سحب ' + permission + ' من ' + mention(member) + '.');
    return true;
  }

  if (command === '.إنشاء دور') {
    if (!manage) { await send('⛔ إنشاء الأدوار متاح لمشرفي المجموعة فقط.'); return true; }
    const [name, rawPermissions] = split(args);
    if (!name || !rawPermissions) { await send('الصيغة: .إنشاء دور اسم الدور | permission1,permission2'); return true; }
    const permissions = rawPermissions.split(/[،,]/).map(clean).filter(value => Object.hasOwn(SON_PERMISSION_OPTIONS, value));
    if (!permissions.length) { await send('⚠️ لم يتم تحديد صلاحيات صحيحة. استخدم .قائمة الصلاحيات.'); return true; }
    const role = { id: makeId('role'), name, permissions: [...new Set(permissions)], createdBy: sender, createdAt: Date.now() };
    group.sonRoles.push(role);
    await persist('✅ تم إنشاء الدور «' + name + '». رقمه: ' + role.id);
    return true;
  }

  if (command === '.تعديل دور') {
    if (!manage) { await send('⛔ تعديل الأدوار متاح لمشرفي المجموعة فقط.'); return true; }
    const [roleId, name, rawPermissions] = split(args);
    const role = roleFor(group, roleId);
    if (!role || !name || !rawPermissions) { await send('الصيغة: .تعديل دور رقم الدور | الاسم | permission1,permission2'); return true; }
    const permissions = rawPermissions.split(/[،,]/).map(clean).filter(value => Object.hasOwn(SON_PERMISSION_OPTIONS, value));
    if (!permissions.length) { await send('⚠️ لم يتم تحديد صلاحيات صحيحة.'); return true; }
    role.name = name; role.permissions = [...new Set(permissions)]; role.updatedAt = Date.now();
    await persist('✏️ تم تعديل الدور «' + name + '».');
    return true;
  }

  if (command === '.حذف دور') {
    if (!manage) { await send('⛔ حذف الأدوار متاح لمشرفي المجموعة فقط.'); return true; }
    const role = roleFor(group, key);
    if (!role) { await send('❌ الدور غير موجود.'); return true; }
    group.sonRoles = group.sonRoles.filter(item => item.id !== role.id);
    for (const assignment of group.sonRoleAssignments) assignment.roleIds = assignment.roleIds.filter(id => id !== role.id);
    await persist('🗑️ تم حذف الدور وإزالة تعييناته.');
    return true;
  }

  if (command === '.أدوار المجموعة') {
    await send('👥 『 أدوار المجموعة 』\n' +
      (group.sonRoles.length ? group.sonRoles.map(item => '[' + item.id + '] ' + item.name + ' — ' + item.permissions.join(', ')).join('\n') : 'لا توجد أدوار مخصصة.'));
    return true;
  }

  if (command === '.أعضاء الدور') {
    const role = roleFor(group, key);
    if (!role) { await send('❌ الدور غير موجود.'); return true; }
    const members = group.sonRoleAssignments.filter(item => item.roleIds.includes(role.id));
    await send('👥 أعضاء الدور «' + role.name + '»\n' +
      (members.length ? members.map(item => mention(item.jid)).join('\n') : 'لا يوجد أعضاء معينون لهذا الدور.'));
    return true;
  }

  if (command === '.إضافة عضو لدور' || command === '.إزالة عضو من دور') {
    if (!manage) { await send('⛔ تعيين الأعضاء للأدوار متاح لمشرفي المجموعة فقط.'); return true; }
    const role = roleFor(group, key);
    const member = target || second;
    if (!role || !member) { await send('الصيغة: ' + command + ' رقم الدور | @عضو'); return true; }
    let assignment = group.sonRoleAssignments.find(item => sameUser(item.jid, member));
    if (!assignment) { assignment = { jid: member, roleIds: [] }; group.sonRoleAssignments.push(assignment); }
    if (command === '.إضافة عضو لدور') {
      if (!assignment.roleIds.includes(role.id)) assignment.roleIds.push(role.id);
    } else assignment.roleIds = assignment.roleIds.filter(value => value !== role.id);
    await persist(command === '.إضافة عضو لدور' ? '✅ تمت إضافة ' + mention(member) + ' إلى الدور «' + role.name + '».' : 'تمت إزالة العضو من الدور.');
    return true;
  }

  return false;
}
