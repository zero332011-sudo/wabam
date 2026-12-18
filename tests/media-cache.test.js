import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

test('sticker media cache records survive database normalization and reload', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-db-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const dbFile = path.join(directory, 'data.json');
  const dbModule = pathToFileURL(path.resolve('whatsapp-bot/database/db.js')).href;
  const script = `
    const db = await import(${JSON.stringify(dbModule)} + '?isolated=' + process.pid);
    const state = db.getDB();
    state.mediaCache['group:sticker'] = { kind: 'sticker', filePath: '/tmp/sticker.webp', createdAt: 1 };
    db.saveDB(state);
    const reloaded = db.reloadDB();
    console.log(JSON.stringify(reloaded.mediaCache['group:sticker'] || null));
  `;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: path.resolve('.'), env: { ...process.env, DB_FILE: dbFile }, encoding: 'utf8'
  });
  const record = JSON.parse(output.trim());
  assert.equal(record.kind, 'sticker');
  assert.equal(record.filePath, '/tmp/sticker.webp');
});
