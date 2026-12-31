import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';
import { sonAccessPolicyPermissionEnabled } from './sonAccessPolicyCommands.js';

export const SON_MEMBERSHIP_COMMANDS = [
  '.دعوة عضو', '.دعواتي', '.إلغاء دعوة', '.قائمة الدعوات', '.قبول عضو',
  '.رفض عضو', '.تعليق عضوية', '.استعادة عضوية', '.حالة العضوية', '.مدة العضوية',
  '.تجديد عضوية', '.انتهاء العضوية', '.قائمة الموقوفين', '.رفع إيقاف عضو',
  '.منح صلاحية', '.سحب صلاحية', '.قائمة الصلاحيات', '.صلاحياتي', '.إنشاء دور',
  '.تعديل دور', '.حذف دور', '.أدوار المجموعة', '.أعضاء الدور', '.إضافة عضو لدور',
  '.إزالة عضو من دور'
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
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const ensureMembership = group => {
  group.sonMembership ||= {};
  const data = group.sonMembership;
  data.invites = Array.isArray(data.invites) ? data.invites : [];
  data.members = Array.isArray(data.members) ? data.members : [];
  data.directPermissions ||= {};
  data.roles = Array.isArray(data.roles) ? data.roles : [];
  data.policies = Array.isArray(data.policies) ? data.policies : [];
  data.policyLog = Array.isArray(data.policyLog) ? data.policyLog : [];
  data.settings = { approvalRequired: true, ...(data.settings || {}) };
  return data;
};
const memberRecord = (data, jid) => data.members.find(item => sameUser(item.jid, jid));
const activeInvites = (data, now = Date.now()) => data.invites.filter(item =>
  item.status === 'pending' && item.expiresAt > now);
const roleBy = (data, key) => data.roles.find(item =>
  item.id.toLowerCase() === String(key || '').toLowerCase() ||
  item.name.toLocaleLowerCase() === String(key || '').toLocaleLowerCase());
const parseDays = value => {
  if (!value) return null;
  const normalized = String(value).replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
  const days = Number(normalized);
  return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : NaN;
};
const getMentions = message => {
  const root = message.message || {};
  const body = root.extendedTextMessage || root.ephemeralMessage?.message?.extendedTextMessage ||
    root.viewOnceMessage?.message?.extendedTextMessage || {};
  return body.contextInfo?.mentionedJid || [];
};
const permissionNames = data => [...new Set([
  ...Object.values(data.directPermissions).flat(),
  ...data.roles.flatMap(role => role.permissions || [])
])].sort((a, b) => a.localeCompare(b, 'ar'));

async function groupAdmin(sock, jid, sender) {
  if (isDeveloper(sender)) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value => sameUser(value, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}

async function resolveTarget(sock, message, raw, sender) {
  const jid = message.key.remoteJid;
  const metadata = await sock.groupMetadata(jid);
  const participants = metadata.participants || [];
  const mentioned = getMentions(message);
  const digits = String(raw || '').replace(/\D/g, '');
  const wanted = mentioned[0] || (digits ? digits : '');
  if (!wanted) return null;
  return participants.find(member =>
    [member.id, member.lid, member.phoneNumber].filter(Boolean).some(value =>
      sameUser(value, wanted) || (digits && jidNumber(value) === digits))) || null;
}
const participantJid = member => member?.id || member?.lid || member?.phoneNumber || null;
const formatMember = item => mention(item.jid) + ' — ' + (item.status === 'suspended' ? 'موقوف' : 'نشط') +
  (item.expiresAt ? ' — ينتهي ' + new Date(item.expiresAt).toLocaleDateString('ar-EG') : ' — دون تاريخ انتهاء');

export function hasSonMembershipPermission(db, groupJid, userJid, permission) {
  const data = db.groups?.[groupJid]?.sonMembership;
  if (!data) return false;
  const membership = (data.members || []).find(item => sameUser(item.jid, userJid));
  if (membership && (membership.status !== 'active' ||
      (membership.expiresAt && membership.expiresAt <= Date.now()))) return false;
  if (!sonAccessPolicyPermissionEnabled(db, groupJid, permission)) return false;
  const direct = Object.entries(data.directPermissions || {}).find(([jid]) => sameUser(jid, userJid))?.[1] || [];
  if (direct.includes('*') || direct.includes(permission)) return true;
  return (data.roles || []).some(role =>
    (role.members || []).some(jid => sameUser(jid, userJid)) &&
    (role.permissions || []).some(value => value === '*' || value === permission));
}

export async function sonMembershipCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('👥 أوامر العضوية والصلاحيات تعمل داخل مجموعات واتساب.'); return true; }

  const db = getDB();
  db.groups ||= {};
  db.groups[jid] ||= {};
  const group = db.groups[jid];
  const data = ensureMembership(group);
  let expiryChanged = false;
  const now = Date.now();
  for (const member of data.members) {
    if (member.status === 'suspended' && member.suspendedUntil && member.suspendedUntil <= now) {
      member.status = 'active';
      member.suspendedUntil = null;
      member.restoredAt = now;
      expiryChanged = true;
    }
    if (member.status === 'active' && member.expiresAt && member.expiresAt <= now) {
      member.status = 'expired';
      member.expiredAt = now;
      expiryChanged = true;
    }
  }
  if (expiryChanged) saveDB(db);
  const admin = await groupAdmin(sock, jid, sender);
  const persist = async body => { saveDB(db); await send(body); };
  const requireAdmin = async () => {
    if (admin) return true;
    await send('⛔ هذا الإجراء متاح لمشرفي المجموعة فقط.');
    return false;
  };

  if (command === '.دعواتي') {
    const mine = activeInvites(data).filter(item => sameUser(item.targetJid, sender));
    await send('📨 『 دعواتي 』\n' + (mine.length ? mine.map(item =>
      '[' + item.id + '] دعوة من ' + mention(item.createdBy) + ' — تنتهي ' + new Date(item.expiresAt).toLocaleString('ar-EG')).join('\n') :
      'لا توجد دعوات معلقة لك في هذه المجموعة.'));
    return true;
  }

  if (command === '.قبول عضو' || command === '.رفض عضو') {
    const invite = activeInvites(data).find(item => sameUser(item.targetJid, sender) &&
      (!args || item.id.toLowerCase() === args.toLowerCase()));
    if (!invite) { await send('ℹ️ لا توجد دعوة معلقة لك بهذا الرقم في المجموعة. استخدم .دعواتي.'); return true; }
    invite.status = command === '.قبول عضو' ? 'accepted' : 'declined';
    invite.respondedAt = Date.now();
    if (command === '.قبول عضو') {
      let member = memberRecord(data, sender);
      if (!member) {
        member = { jid: invite.targetJid, status: 'active', joinedAt: Date.now(), expiresAt: null, roles: [] };
        data.members.push(member);
      } else {
        member.status = 'active';
        member.expiresAt = null;
        member.joinedAt = Date.now();
      }
      await persist('✅ تم قبول الدعوة وتسجيل عضويتك داخل نظام SON للمجموعة.');
    } else {
      await persist('تم رفض الدعوة.');
    }
    return true;
  }

  if (command === '.دعوة عضو') {
    if (!await requireAdmin()) return true;
    const target = await resolveTarget(sock, message, args, sender);
    const targetJid = participantJid(target);
    if (!targetJid) { await send('الصيغة: .دعوة عضو @العضو أو رقم هاتفه الموجود في المجموعة.'); return true; }
    if (sameUser(targetJid, sender)) { await send('لا يمكنك دعوة نفسك.'); return true; }
    if (memberRecord(data, targetJid)?.status === 'active') { await send('ℹ️ هذا العضو مسجل بالفعل كعضو نشط.'); return true; }
    if (activeInvites(data).some(item => sameUser(item.targetJid, targetJid))) { await send('ℹ️ توجد دعوة معلقة لهذا العضو بالفعل.'); return true; }
    const invite = { id: makeId('inv'), targetJid, createdBy: sender, createdAt: Date.now(),
      expiresAt: Date.now() + 7 * 86400000, status: 'pending' };
    data.invites.push(invite);
    await persist('📨 تمت دعوة ' + mention(targetJid) + ' إلى نظام عضوية SON. عليه استخدام .دعواتي ثم .قبول عضو أو .رفض عضو.');
    return true;
  }

  if (command === '.قائمة الدعوات' || command === '.إلغاء دعوة') {
    if (!await requireAdmin()) return true;
    if (command === '.قائمة الدعوات') {
      const items = activeInvites(data);
      await send('📨 『 الدعوات المعلقة 』\n' + (items.length ? items.map(item =>
        '[' + item.id + '] ' + mention(item.targetJid) + ' — ' + new Date(item.expiresAt).toLocaleDateString('ar-EG')).join('\n') :
        'لا توجد دعوات معلقة.'));
      return true;
    }
    if (!args) { await send('اكتب رقم الدعوة أو رقم العضو لإلغائها.'); return true; }
    const invite = data.invites.find(item => item.status === 'pending' &&
      (item.id.toLowerCase() === args.toLowerCase() || sameUser(item.targetJid, args)));
    if (!invite) { await send('❌ الدعوة غير موجودة أو سبق الرد عليها.'); return true; }
    invite.status = 'cancelled';
    invite.cancelledAt = Date.now();
    await persist('🗑️ تم إلغاء الدعوة.');
    return true;
  }

  if (command === '.حالة العضوية' || command === '.مدة العضوية' || command === '.انتهاء العضوية') {
    const target = args ? await resolveTarget(sock, message, args, sender) : null;
    const targetJid = target ? participantJid(target) : sender;
    if (args && !targetJid) { await send('لم أجد العضو في قائمة المجموعة.'); return true; }
    const member = memberRecord(data, targetJid);
    if (!member) { await send('ℹ️ لا توجد عضوية مسجلة لهذا العضو في نظام SON.'); return true; }
    if (command === '.حالة العضوية') {
      await send('👤 حالة عضوية ' + mention(targetJid) + ': ' + (member.status === 'suspended' ? 'موقوفة' : 'نشطة') +
        (member.reason ? '\nالسبب: ' + member.reason : ''));
    } else if (command === '.مدة العضوية') {
      const duration = member.joinedAt ? Math.max(0, Math.floor((Date.now() - member.joinedAt) / 86400000)) : 0;
      await send('🕒 مدة العضوية: ' + duration + ' يوم' + (member.expiresAt ? '\nتاريخ الانتهاء: ' + new Date(member.expiresAt).toLocaleDateString('ar-EG') : '\nالعضوية دون تاريخ انتهاء.'));
    } else {
      await send('📅 انتهاء العضوية: ' + (member.expiresAt ? new Date(member.expiresAt).toLocaleString('ar-EG') : 'لا يوجد تاريخ انتهاء محدد.'));
    }
    return true;
  }

  if (command === '.قائمة الموقوفين') {
    if (!await requireAdmin()) return true;
    const items = data.members.filter(item => item.status === 'suspended');
    await send('⛔ 『 الأعضاء الموقوفون 』\n' + (items.length ? items.map(formatMember).join('\n') : 'لا يوجد أعضاء موقوفون.'));
    return true;
  }

  if (command === '.تعليق عضوية' || command === '.استعادة عضوية' ||
      command === '.تجديد عضوية' || command === '.رفع إيقاف عضو') {
    if (!await requireAdmin()) return true;
    const [targetText, durationText, reason] = split(args);
    const target = await resolveTarget(sock, message, targetText, sender);
    const targetJid = participantJid(target);
    if (!targetJid) { await send('اكتب منشن العضو أو رقمه الموجود في المجموعة.'); return true; }
    let member = memberRecord(data, targetJid);
    if (!member) {
      member = { jid: targetJid, status: 'active', joinedAt: Date.now(), expiresAt: null, roles: [] };
      data.members.push(member);
    }
    if (command === '.تعليق عضوية') {
      const days = parseDays(durationText);
      if (durationText && !Number.isFinite(days)) { await send('مدة الإيقاف يجب أن تكون عدد أيام من 1 إلى 3650.'); return true; }
      member.status = 'suspended';
      member.suspendedAt = Date.now();
      member.suspendedUntil = days ? Date.now() + days * 86400000 : null;
      member.reason = reason || '';
      await persist('⛔ تم تعليق عضوية ' + mention(targetJid) + (days ? ' لمدة ' + days + ' يوم.' : ' دون مدة محددة.'));
      return true;
    }
    if (command === '.تجديد عضوية') {
      const days = parseDays(durationText);
      if (!days) { await send('الصيغة: .تجديد عضوية @العضو | عدد الأيام'); return true; }
      member.status = 'active';
      member.expiresAt = Date.now() + days * 86400000;
      await persist('🔄 تم تجديد عضوية ' + mention(targetJid) + ' لمدة ' + days + ' يوم.');
      return true;
    }
    member.status = 'active';
    member.reason = '';
    member.suspendedUntil = null;
    member.restoredAt = Date.now();
    await persist('✅ تمت استعادة عضوية ' + mention(targetJid) + ' ورفع الإيقاف.');
    return true;
  }

  if (command === '.منح صلاحية' || command === '.سحب صلاحية') {
    if (!await requireAdmin()) return true;
    const [targetText, permission] = split(args);
    const target = await resolveTarget(sock, message, targetText, sender);
    const targetJid = participantJid(target);
    if (!targetJid || !permission) { await send('الصيغة: ' + command + ' @العضو | اسم الصلاحية'); return true; }
    if (permission.length > 80 || /[\r\n]/.test(permission)) { await send('اسم الصلاحية غير صالح.'); return true; }
    data.directPermissions[targetJid] = Array.isArray(data.directPermissions[targetJid]) ? data.directPermissions[targetJid] : [];
    const permissions = data.directPermissions[targetJid];
    if (command === '.منح صلاحية') {
      if (!permissions.includes(permission)) permissions.push(permission);
      await persist('🔐 تم منح صلاحية «' + permission + '» إلى ' + mention(targetJid) + '.');
    } else {
      data.directPermissions[targetJid] = permissions.filter(value => value !== permission);
      await persist('🔓 تم سحب صلاحية «' + permission + '» من ' + mention(targetJid) + '.');
    }
    return true;
  }

  if (command === '.قائمة الصلاحيات') {
    const names = permissionNames(data);
    await send('🔐 『 صلاحيات المجموعة المسجلة 』\n' + (names.length ? names.map((name, i) => (i + 1) + '. ' + name).join('\n') : 'لا توجد صلاحيات مخصصة مسجلة بعد.'));
    return true;
  }

  if (command === '.صلاحياتي') {
    const direct = Object.entries(data.directPermissions).find(([user]) => sameUser(user, sender))?.[1] || [];
    const roles = data.roles.filter(role => role.members.some(user => sameUser(user, sender)));
    const all = [...new Set([...direct, ...roles.flatMap(role => role.permissions || [])])];
    await send('🔐 『 صلاحياتي داخل SON 』\n' + (all.length ? all.map((name, i) => (i + 1) + '. ' + name).join('\n') : 'لا توجد صلاحيات مخصصة ممنوحة لك.'));
    return true;
  }

  if (command === '.إنشاء دور') {
    if (!await requireAdmin()) return true;
    const [name, rawPermissions] = split(args);
    if (!name) { await send('الصيغة: .إنشاء دور اسم الدور | صلاحية1، صلاحية2'); return true; }
    if (data.roles.some(role => role.name.toLocaleLowerCase() === name.toLocaleLowerCase())) { await send('يوجد دور بهذا الاسم بالفعل.'); return true; }
    const permissions = [...new Set((rawPermissions || '').split(/[،,]/).map(clean).filter(Boolean))].slice(0, 30);
    const role = { id: makeId('role'), name, permissions, members: [], createdBy: sender, createdAt: Date.now() };
    data.roles.push(role);
    await persist('✅ تم إنشاء الدور «' + name + '». رقمه: ' + role.id);
    return true;
  }

  if (command === '.أدوار المجموعة') {
    await send('👥 『 أدوار المجموعة 』\n' + (data.roles.length ? data.roles.map(role =>
      '[' + role.id + '] ' + role.name + ' — ' + role.members.length + ' عضو — ' + role.permissions.length + ' صلاحية').join('\n') :
      'لا توجد أدوار مخصصة.'));
    return true;
  }

  if (command === '.تعديل دور' || command === '.حذف دور') {
    if (!await requireAdmin()) return true;
    const [roleKey, name, rawPermissions] = split(args);
    const role = roleBy(data, roleKey);
    if (!role) { await send('❌ الدور غير موجود.'); return true; }
    if (command === '.حذف دور') {
      data.roles = data.roles.filter(item => item.id !== role.id);
      await persist('🗑️ تم حذف الدور «' + role.name + '».');
      return true;
    }
    if (!name) { await send('الصيغة: .تعديل دور رقم الدور | الاسم الجديد | الصلاحيات'); return true; }
    role.name = name;
    if (rawPermissions) role.permissions = [...new Set(rawPermissions.split(/[،,]/).map(clean).filter(Boolean))].slice(0, 30);
    role.updatedAt = Date.now();
    await persist('✏️ تم تعديل الدور.');
    return true;
  }

  if (command === '.أعضاء الدور') {
    const role = roleBy(data, args);
    if (!role) { await send('اكتب رقم الدور. استخدم .أدوار المجموعة.'); return true; }
    await send('👥 أعضاء الدور «' + role.name + '»\n' +
      (role.members.length ? role.members.map(mention).join('\n') : 'لا يوجد أعضاء في هذا الدور.'));
    return true;
  }

  if (command === '.إضافة عضو لدور' || command === '.إزالة عضو من دور') {
    if (!await requireAdmin()) return true;
    const [targetText, roleKey] = split(args);
    const target = await resolveTarget(sock, message, targetText, sender);
    const targetJid = participantJid(target);
    const role = roleBy(data, roleKey);
    if (!targetJid || !role) { await send('الصيغة: ' + command + ' @العضو | رقم الدور'); return true; }
    role.members ||= [];
    if (command === '.إضافة عضو لدور') {
      if (!role.members.some(user => sameUser(user, targetJid))) role.members.push(targetJid);
      await persist('✅ تمت إضافة ' + mention(targetJid) + ' إلى الدور «' + role.name + '».');
    } else {
      role.members = role.members.filter(user => !sameUser(user, targetJid));
      await persist('تمت إزالة العضو من الدور.');
    }
    return true;
  }

  return false;
}
