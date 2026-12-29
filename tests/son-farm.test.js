import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('virtual farm supports seeds, planting, watering, harvesting, and animal products', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-farm-test-'));
  try {
    const dbFile = path.join(directory, 'data.json');
    const script = `
      import { farmCommand } from './whatsapp-bot/commands/economy/farm.js';
      import { getDB, getUser, saveDB } from './whatsapp-bot/database/db.js';
      const jid = '201000000001@s.whatsapp.net';
      const message = { key: { remoteJid: jid, id: 'farm-test' } };
      const sent = [];
      const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
      const user = getUser(jid);
      user.wallet = 100000;
      saveDB(getDB());
      const run = command => farmCommand(sock, message, command);
      const seed = await run('.شراء بذور قمح 2');
      const plant = await run('.زراعة قمح');
      const water = await run('.سقي');
      user.farm.crops[0].plantedAt = Date.now() - 3600000;
      const harvest = await run('.حصاد');
      const sale = await run('.بيع المحصول');
      const animal = await run('.شراء حيوان دجاجة');
      const feed = await run('.إطعام');
      user.farm.animals[0].fedAt = Date.now() - 7 * 3600000;
      const collect = await run('.جمع المنتجات');
      const productSale = await run('.بيع منتجات الحيوانات');
      console.log(JSON.stringify({ seed, plant, water, harvest, sale, animal, feed, collect, productSale, farm: user.farm, wallet: user.wallet }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(), env: { ...process.env, DB_FILE: dbFile }, encoding: 'utf8', timeout: 20000
    });
    const result = JSON.parse(output.trim());
    for (const key of ['seed','plant','water','harvest','sale','animal','feed','collect','productSale']) assert.equal(result[key], true, key);
    assert.equal(result.farm.crops.length, 0);
    assert.equal(result.farm.products['قمح'], 0);
    assert.equal(result.farm.products['بيض'], 0);
    assert.ok(result.wallet > 0);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
