import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/general.js'), 'utf8');
const handlerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
const sectionMatch = menuSource.match(/const SON_COMMAND_SECTIONS = \[([\s\S]*?)\n\];/);
const routeFiles = {
  jobs: 'whatsapp-bot/system/jobs.js',
  farm: 'whatsapp-bot/system/farm.js',
  projects: 'whatsapp-bot/system/projects.js',
  store: 'whatsapp-bot/system/store.js',
  games: 'whatsapp-bot/commands/games.js',
  competition: 'whatsapp-bot/system/competition.js',
  economy: 'whatsapp-bot/commands/economy.js',
  ranks: 'whatsapp-bot/commands/ranks.js',
  community: 'whatsapp-bot/commands/groupFeatures.js',
  admin: 'whatsapp-bot/commands/groupFeatures.js'
};

test('SON command center exposes exactly 100 unique commands', () => {
  assert.ok(sectionMatch, 'SON_COMMAND_SECTIONS must exist');
  const commands = [...sectionMatch[1].matchAll(/'([.]([^']+))'/g)].map(match => match[1]);
  assert.equal(commands.length, 100, 'the command catalog must contain 100 entries');
  assert.equal(new Set(commands).size, 100, 'the command catalog must not contain duplicates');
});

test('each SON catalog section points to a command handler that recognizes its command prefix', () => {
  assert.ok(sectionMatch, 'SON_COMMAND_SECTIONS must exist');
  const lines = sectionMatch[1].split('\n').filter(line => line.includes('commands:['));
  for (const line of lines) {
    const id = line.match(/id:'([^']+)'/)?.[1];
    const file = routeFiles[id];
    assert.ok(file, 'missing route file for section ' + id);
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    const commands = [...line.matchAll(/'([^']+)'/g)].slice(2).map(match => match[1]);
    for (const command of commands) {
      const prefix = command.trim().split(/\s+/)[0];
      assert.ok(source.includes(prefix), command + ' must exist in ' + file);
    }
  }
});


test('private group commands retain their originating group and expire stale menu context', () => {
  assert.match(handlerSource, /SON_MENU_ORIGIN_TTL/);
  assert.match(handlerSource, /SON_MENU_ORIGIN_MAX/);
  assert.match(handlerSource, /function getSonMenuOrigin/);
  assert.match(handlerSource, /isGroupScopedSonCommand\(sonText\)/);
  assert.match(handlerSource, /return commandHandler\(sock, groupMessage, text\)/);
});

test('SON command catalog keeps public member tools separate from admin tools', () => {
  assert.match(sectionMatch[1], /id:'community'[^\n]*commands:/);
  assert.match(sectionMatch[1], /id:'admin'[^\n]*adminOnly:true/);
});
