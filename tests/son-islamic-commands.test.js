import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/commands/islamic/sonIslamicCommands.js',import.meta.url),'utf8');
const messages=fs.readFileSync(new URL('../whatsapp-bot/handlers/messageHandler.js',import.meta.url),'utf8');

test('SON BOT prayer section exposes all commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-17');
  assert.ok(section);
  assert.equal(section.commands.length,23);
  assert.equal(new Set(section.commands).size,23);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('SON BOT Quran section exposes all commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-18');
  assert.ok(section);
  assert.equal(section.commands.length,24);
  assert.equal(new Set(section.commands).size,24);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('prayer and Quran commands are routed to real data sources and persistent user settings',()=>{
  assert.match(messages,/sonIslamicCommand\(sock, m, text\)/);
  assert.match(source,/getPrayerSchedule/);
  assert.match(source,/api\.alquran\.cloud/);
  assert.match(source,/user\.prayerCity/);
  assert.match(source,/user\.tasbihCount/);
  assert.match(source,/user\.wirdHistory/);
});
