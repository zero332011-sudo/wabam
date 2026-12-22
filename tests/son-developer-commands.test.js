import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/system/sonDeveloperCommands.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT developer section exposes 25 implemented commands behind developer access',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-19');
  assert.ok(section);
  assert.equal(section.commands.length,25);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.equal(section.developerOnly,true);
});

test('developer diagnostics and developer management use owner/developer authorization',()=>{
  assert.match(router,/sonDeveloperCommand\(sock, m, text\)/);
  assert.match(source,/isDeveloper\(sender\)/);
  assert.match(source,/isOwner\(sender\)/);
  assert.match(source,/SON_IMPLEMENTED_COMMANDS\.size/);
  assert.match(source,/saveDB\(db\)/);
});
