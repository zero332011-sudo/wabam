import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('free Islamic package can be activated from a WhatsApp group', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-islamic-group-'));
  try {
    const script = `
      import { islamicMessage } from './whatsapp-bot/commands/islamic/islamic.js';
      import { getDB } from './whatsapp-bot/database/db.js';
      const sent = [];
      const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
      const message = { key: { remoteJid: '120000000000000000@g.us', participant: '201000000001@s.whatsapp.net' } };
      for (const text of ['.الباقات', '1', '1', 'لا', '.قرآن']) await islamicMessage(sock, message, text);
      console.log(JSON.stringify({ sent, user: getDB().users['201000000001@s.whatsapp.net'] }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(), env: { ...process.env, DB_FILE: path.join(directory, 'data.json') }, encoding: 'utf8', timeout: 20_000
    });
    const result = JSON.parse(output.trim());
    assert.equal(result.user.islamicPackage.active, true);
    assert.equal(result.user.islamicPackage.prayerEnabled, false);
    assert.ok(result.sent.some(([, payload]) => payload.text.includes('اختر رقم الباقة')));
    assert.ok(result.sent.some(([, payload]) => payload.text.includes('اختر طريقة المصحف')));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('Islamic package features are available to every WhatsApp group member without prior opt-in', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-islamic-group-open-'));
  try {
    const script = `
      import { islamicMessage } from './whatsapp-bot/commands/islamic/islamic.js';
      import { getDB } from './whatsapp-bot/database/db.js';
      const sent = [];
      const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
      const message = { key: { remoteJid: '120000000000000000@g.us', participant: '201000000002@s.whatsapp.net' } };
      await islamicMessage(sock, message, '.دعاء عشوائي');
      await islamicMessage(sock, message, '.تذكير الصلاة تشغيل');
      console.log(JSON.stringify({ sent, user: getDB().users['201000000002@s.whatsapp.net'] }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(), env: { ...process.env, DB_FILE: path.join(directory, 'data.json') }, encoding: 'utf8', timeout: 20_000
    });
    const result = JSON.parse(output.trim());
    assert.equal(result.user.islamicPackage.active, true);
    assert.ok(result.sent.some(([, payload]) => payload.text.includes('🤲')));
    assert.ok(result.sent.some(([, payload]) => payload.text.includes('اكتب وقت استيقاظك')));
    assert.ok(result.sent.every(([, payload]) => !payload.text.includes('اشترك في باقة')));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
