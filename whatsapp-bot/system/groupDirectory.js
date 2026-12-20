import fs from 'node:fs';
import path from 'node:path';

const digits = value => String(value || '').replace(/\D/g, '');

function groupDirectoryPath() {
  const configured = String(process.env.GROUP_DIRECTORY_DIR || '').trim();
  if (configured) return path.resolve(configured);
  const shared = String(process.env.SHARED_DATA_DIR || '').trim();
  if (shared) return path.join(path.resolve(shared), 'group-directory');
  return path.resolve(process.env.DATA_DIR || '.', 'shared', 'group-directory');
}

/**
 * Read the last successful group snapshot written by every linked WhatsApp
 * instance. Each instance owns a separate JSON file in the shared directory.
 */
export function readGroupDirectory(directory = groupDirectoryPath()) {
  if (!fs.existsSync(directory)) return [];
  const merged = new Map();
  for (const filename of fs.readdirSync(directory).filter(name => /^\d{7,15}\.json$/.test(name)).sort()) {
    let snapshot;
    try {
      snapshot = JSON.parse(fs.readFileSync(path.join(directory, filename), 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      console.warn('Skipping unreadable group-directory snapshot:', filename, error?.message || error);
      continue;
    }
    const number = digits(snapshot?.number || filename.replace(/\.json$/, ''));
    for (const group of Array.isArray(snapshot?.groups) ? snapshot.groups : []) {
      const id = String(group?.id || '');
      if (!id.endsWith('@g.us')) continue;
      const key = id;
      const current = merged.get(key) || {
        id,
        name: String(group.name || id).slice(0, 100),
        inviteUrl: '',
        numbers: new Set(),
        updatedAt: 0
      };
      if (number) current.numbers.add(number);
      if (!current.inviteUrl && /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+$/.test(String(group.inviteUrl || ''))) {
        current.inviteUrl = String(group.inviteUrl);
      }
      current.updatedAt = Math.max(current.updatedAt, Number(group.updatedAt || snapshot.updatedAt || 0));
      if (group.name) current.name = String(group.name).slice(0, 100);
      merged.set(key, current);
    }
  }
  return [...merged.values()]
    .map(group => ({ ...group, numbers: [...group.numbers].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
}

export function formatGroupDirectory(groups) {
  const rows = [
    '🌀 SON Bot — روابط مجموعات الأرقام المرتبطة',
    '📊 إجمالي المجموعات المختلفة: ' + groups.length,
    ''
  ];
  for (const [index, group] of groups.entries()) {
    rows.push(
      (index + 1) + '. 🏘️ ' + group.name,
      '📱 أرقام البوت الموجودة: ' + (group.numbers.length ? group.numbers.map(number => '+' + number).join('، ') : 'غير معروف'),
      group.inviteUrl ? '🔗 ' + group.inviteUrl : '⚠️ رابط الدعوة غير متاح لهذا الرقم (قد يحتاج إلى صلاحية مشرف).',
      ''
    );
  }
  rows.push('ℹ️ تم دمج المجموعات المتكررة؛ إذا كان أكثر من رقم موجودًا في المجموعة نفسها فستظهر المجموعة مرة واحدة مع جميع الأرقام.');
  return rows.join('\n');
}
