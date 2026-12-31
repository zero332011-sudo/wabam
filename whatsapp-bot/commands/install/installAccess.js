import fs from 'node:fs';
import path from 'node:path';

const file = process.env.INSTALL_CODES_FILE ||
  path.resolve(process.env.DATA_DIR || '.', '..', 'shared', 'install-codes.json');

function withStoreLock(operation) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = file + '.lock';
  let descriptor;
  try {
    try {
      descriptor = fs.openSync(lock, 'wx');
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - fs.statSync(lock).mtimeMs > 30_000) {
          fs.unlinkSync(lock);
          descriptor = fs.openSync(lock, 'wx');
        }
      } catch (staleError) {
        if (staleError?.code !== 'ENOENT' && staleError?.code !== 'EEXIST') throw staleError;
      }
      if (descriptor === undefined) return false;
    }
    return operation();
  } finally {
    if (descriptor !== undefined) {
      fs.closeSync(descriptor);
      try { fs.unlinkSync(lock); } catch {}
    }
  }
}

function readStore() {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' && value.codes && typeof value.codes === 'object'
      ? value : { codes: {} };
  } catch { return { codes: {} }; }
}

export function consumeInstallCode(rawCode, sender) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(code)) return false;
  return withStoreLock(() => {
    const store = readStore();
    const entry = store.codes[code];
    if (!entry || entry.usedBy || entry.disabled) return false;
    entry.usedBy = String(sender || 'unknown');
    entry.usedAt = Date.now();
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(store, null, 2));
    fs.renameSync(temp, file);
    return true;
  });
}
