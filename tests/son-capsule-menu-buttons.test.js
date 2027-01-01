import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
const start = source.indexOf('async function sendSonHub(');
const end = source.indexOf('\nasync function sendDeveloperAccounts', start);
const menu = source.slice(start, end);

test('SON hub uses capsule copy buttons for menu, developer, and info in one interactive message', () => {
  assert.ok(start >= 0 && end > start, 'SON hub function must exist');
  assert.match(menu, /name: 'cta_copy'[\s\S]*?copy_code: '\.اقسام'/);
  assert.match(menu, /name: 'cta_copy'[\s\S]*?copy_code: '\.المطور'/);
  assert.match(menu, /name: 'cta_copy'[\s\S]*?copy_code: '\.البوت'/);
  assert.equal((menu.match(/name: 'cta_copy'/g) || []).length, 3);
  assert.doesNotMatch(menu, /name: 'quick_reply'|name: 'single_select'/);
  assert.match(menu, /if \(access\.isDeveloper \|\| access\.isOwner\)/);
  assert.match(menu, /nativeFlow: \{ buttons \}/);
});
