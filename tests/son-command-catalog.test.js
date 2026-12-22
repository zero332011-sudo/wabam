import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/general.js'), 'utf8');
const sectionMatch = menuSource.match(/const SON_COMMAND_SECTIONS = \[([\s\S]*?)\n\];/);

test('SON command center exposes exactly 100 unique routed commands', () => {
  assert.ok(sectionMatch, 'SON_COMMAND_SECTIONS must exist');
  const commands = [...sectionMatch[1].matchAll(/'([.]([^']+))'/g)].map(match => match[1]);
  assert.equal(commands.length, 100, 'the command catalog must contain 100 entries');
  assert.equal(new Set(commands).size, 100, 'the command catalog must not contain duplicates');
});

test('SON command catalog keeps public member tools separate from admin tools', () => {
  assert.match(sectionMatch[1], /id:'community'[^\n]*commands:/);
  assert.match(sectionMatch[1], /id:'admin'[^\n]*adminOnly:true/);
});
