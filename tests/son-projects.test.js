import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('virtual projects can be purchased, renamed, upgraded, and collect capped passive income', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-projects-test-'));
  try {
    const dbFile = path.join(directory, 'data.json');
    const script = `
      import { projectsCommand } from './whatsapp-bot/commands/economy/projects.js';
      import { getDB, getUser, saveDB } from './whatsapp-bot/database/db.js';
      const jid = '201000000001@s.whatsapp.net';
      const message = { key: { remoteJid: jid, id: 'test-message' } };
      const sent = [];
      const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
      const user = getUser(jid);
      user.wallet = 500000;
      saveDB(getDB());
      const purchase = await projectsCommand(sock, message, '.شراء مشروع متجر');
      const project = user.businessProjects[0];
      project.incomeClaimedAt = Date.now() - 2 * 86400000;
      saveDB(getDB());
      const rename = await projectsCommand(sock, message, '.اسم المشروع ' + project.id + ' | متجر مالك');
      const upgrade = await projectsCommand(sock, message, '.تطوير مشروع ' + project.id);
      const collect = await projectsCommand(sock, message, '.استلام دخل المشاريع');
      console.log(JSON.stringify({ purchase, rename, upgrade, collect, project, wallet: user.wallet, sent: sent.map(x => x[1].text) }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(), env: { ...process.env, DB_FILE: dbFile }, encoding: 'utf8', timeout: 20000
    });
    const result = JSON.parse(output.trim());
    assert.equal(result.purchase, true);
    assert.equal(result.rename, true);
    assert.equal(result.upgrade, true);
    assert.equal(result.collect, true);
    assert.equal(result.project.name, 'متجر مالك');
    assert.equal(result.project.level, 2);
    assert.ok(result.wallet > 0);
    assert.ok(result.sent.some(text => String(text).includes('تم شراء مشروعك الافتراضي')));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
