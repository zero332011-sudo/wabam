import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/commands/stats/sonCommunityCommands.js',import.meta.url),'utf8');
const handler=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT community statistics section exposes unique implemented commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-12');
  assert.ok(section,'section 12 must exist');
  assert.equal(section.commands.length,20);
  assert.equal(new Set(section.commands).size,20);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('community statistics commands are connected to the WhatsApp command router',()=>{
  assert.match(handler,/sonCommunityCommand\(sock, m, text\)/);
  assert.match(source,/export async function sonCommunityCommand/);
  assert.match(source,/groupMetadata/);
  assert.match(source,/getGroupStats/);
});

test('read-only community reports do not reset or replace user/database records',()=>{
  assert.doesNotMatch(source,/saveDB\s*\(/);
  assert.doesNotMatch(source,/writeFile|rmSync|unlinkSync/);
});
