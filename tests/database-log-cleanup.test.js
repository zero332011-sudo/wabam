import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('database v4 migration clears stored activity logs and preserves user data and backup', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-log-cleanup-'));
  try {
    const databaseDir = path.join(root, 'database');
    fs.mkdirSync(databaseDir, { recursive: true });
    const databaseFile = path.join(databaseDir, 'data.json');
    const original = {
      schemaVersion: 4,
      users: { '201000000000@s.whatsapp.net': { nickname: 'Member', wallet: 123, bank: 456, xp: 78 } },
      groups: { 'group@g.us': { prayerEnabled: true, warningCounts: { '201000000000': 1 } } },
      messageStats: { 'group@g.us': { total: 99, members: { '201000000000@s.whatsapp.net': 99 }, daily: { '2026-12-20': { total: 99 } } } },
      transfers: [{ from: 'a', to: 'b', amount: 10 }],
      anime: { sample: { title: 'Preserve me' } }
    };
    fs.writeFileSync(databaseFile, JSON.stringify(original));
    fs.writeFileSync(databaseFile + '.bak', JSON.stringify(original));

    const moduleUrl = new URL('../whatsapp-bot/database/db.js', import.meta.url).href;
    const script = `import { getDB } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(getDB()));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { ...process.env, DB_FILE: databaseFile, DATA_DIR: root }
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const migrated = JSON.parse(result.stdout.trim().split('\\n').at(-1));
    assert.deepEqual(migrated.messageStats, {});
    assert.equal(migrated.schemaVersion, 5);
    assert.deepEqual(migrated.users, original.users);
    assert.deepEqual(migrated.groups, original.groups);
    assert.deepEqual(migrated.transfers, original.transfers);
    assert.deepEqual(migrated.anime, original.anime);

    const saved = JSON.parse(fs.readFileSync(databaseFile, 'utf8'));
    const backup = JSON.parse(fs.readFileSync(databaseFile + '.bak', 'utf8'));
    assert.deepEqual(saved.messageStats, {});
    assert.deepEqual(backup.messageStats, {});
    assert.equal(backup.schemaVersion, 5);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
