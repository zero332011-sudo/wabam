import fs from 'node:fs';
import path from 'node:path';

const file = process.env.INFO_ACCESS_FILE || path.resolve(process.env.DATA_DIR || '.', '..', 'shared', 'info-access.json');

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
    return {
      codes: value?.codes && typeof value.codes === 'object' ? value.codes : {},
      users: value?.users && typeof value.users === 'object' ? value.users : {}
    };
  } catch { return { codes: {}, users: {} }; }
}
function writeStore(value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

export function redeemInfoCode(sender, rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{4,16}$/.test(code)) return false;
  return withStoreLock(() => {
    const store = readStore();
    const entry = store.codes[code];
    if (!entry || entry.usedBy) return false;
    entry.usedBy = sender;
    entry.usedAt = Date.now();
    store.users[sender] = { remaining: 1, grantedAt: Date.now() };
    writeStore(store);
    return true;
  });
}

export function consumeInfoAccess(sender) {
  return withStoreLock(() => {
    const store = readStore();
    const access = store.users[sender];
    if (!access || Number(access.remaining) < 1) return false;
    access.remaining = Number(access.remaining) - 1;
    access.usedAt = Date.now();
    writeStore(store);
    return true;
  });
}
