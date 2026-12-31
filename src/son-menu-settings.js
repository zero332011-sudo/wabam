import fs from 'node:fs';
import path from 'node:path';

const MODES = new Set(['buttons', 'text', 'buttons_text']);

function settingsPath(sharedDir, instanceNumber) {
  const number = String(instanceNumber || 'default').replace(/[^0-9]/g, '') || 'default';
  return path.join(path.resolve(sharedDir || '.'), 'son-menu-settings', number + '.json');
}

export function readSonMenuMode(sharedDir, instanceNumber) {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(sharedDir, instanceNumber), 'utf8'));
    return MODES.has(saved?.mode) ? saved.mode : 'buttons';
  } catch {
    return 'buttons';
  }
}

export function saveSonMenuMode(sharedDir, instanceNumber, mode) {
  if (!MODES.has(mode)) throw new Error('نظام العرض غير صالح.');
  const file = settingsPath(sharedDir, instanceNumber);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ mode, updatedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  return mode;
}
