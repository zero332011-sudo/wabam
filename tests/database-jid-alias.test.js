import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('getUser reuses the same account across WhatsApp PN and legacy c.us JIDs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-jid-alias-'));
  try {
    const dbFile = path.join(directory, 'data.json');
    const script = `
      import { getDB, getUser } from './whatsapp-bot/database/db.js';
      const primary = getUser('201000000001@s.whatsapp.net');
      primary.wallet = 875;
      const legacy = getUser('201000000001@c.us');
      const db = getDB();
      console.log(JSON.stringify({
        sameObject: primary === legacy,
        wallet: legacy.wallet,
        userCount: Object.keys(db.users).length
      }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      env: { ...process.env, DB_FILE: dbFile },
      encoding: 'utf8',
      timeout: 20000
    });
    assert.deepEqual(JSON.parse(output.trim()), {
      sameObject: true,
      wallet: 875,
      userCount: 1
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
