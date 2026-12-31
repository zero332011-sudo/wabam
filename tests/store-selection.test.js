import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

for (const input of ['11', '.11']) {
  test(`store menu handles product selection ${JSON.stringify(input)} without falling through to AI`, () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-store-test-'));
    try {
      const dbFile = path.join(directory, 'data.json');
      const script = `
        import { storeCommand } from './whatsapp-bot/commands/economy/store.js';
        import { getDB } from './whatsapp-bot/database/db.js';
        const sent = [];
        const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
        const message = { key: { remoteJid: '201000000001@s.whatsapp.net', id: 'test-message' } };
        await storeCommand(sock, message, '.المتجر');
        const handled = await storeCommand(sock, message, ${JSON.stringify(input)});
        console.log(JSON.stringify({ handled, sent, user: getDB().users['201000000001@s.whatsapp.net'] }));
      `;
      const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: process.cwd(), env: { ...process.env, DB_FILE: dbFile }, encoding: 'utf8', timeout: 20_000
      });
      const result = JSON.parse(output.trim());
      assert.equal(result.handled, true);
      assert.equal(result.user.pendingStorePurchase.id, 'diamond');
      assert.equal(result.user.storeSelectionUntil, undefined);
      assert.ok(result.sent.some(([jid, payload]) => (payload.caption || payload.text || '').includes('ماسة نادرة')));
      assert.ok(result.sent.length >= 2, 'the menu selection sends the product details and a confirmation prompt');
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
