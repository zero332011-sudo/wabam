import { jidNumber } from './helpers.js';

export const SON_PERMISSION_OPTIONS = {
  'poll.manage': 'إدارة التصويت',
  'announcement.manage': 'إدارة الإعلانات',
  'editorial.manage': 'إدارة المحتوى التحريري',
  'membership.manage': 'إدارة العضوية والصلاحيات',
  'reports.view': 'عرض التقارير',
  'schedule.manage': 'إدارة الجدولة',
  'moderation.manage': 'إدارة الحماية',
  'all': 'جميع صلاحيات SON BOT'
};

const sameUser = (a, b) => String(a || '') === String(b || '') ||
  (jidNumber(a) && jidNumber(a) === jidNumber(b));

export function getSonPermissions(db, groupJid, userJid) {
  const group = db?.groups?.[groupJid] || {};
  const direct = (group.sonPermissions || []).find(item => sameUser(item.jid, userJid))?.permissions || [];
  const roleIds = (group.sonRoleAssignments || []).find(item => sameUser(item.jid, userJid))?.roleIds || [];
  const rolePermissions = (group.sonRoles || []).filter(role => roleIds.includes(role.id)).flatMap(role => role.permissions || []);
  return [...new Set([...direct, ...rolePermissions])];
}

export function hasSonPermission(db, groupJid, userJid, permission) {
  const permissions = getSonPermissions(db, groupJid, userJid);
  return permissions.includes('all') || permissions.includes(permission);
}
