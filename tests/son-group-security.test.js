import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const security=fs.readFileSync(new URL('../whatsapp-bot/commands/security/sonGroupSecurityCommands.js',import.meta.url),'utf8');
const filter=fs.readFileSync(new URL('../whatsapp-bot/commands/security/filter.js',import.meta.url),'utf8');
const messages=fs.readFileSync(new URL('../whatsapp-bot/handlers/messageHandler.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT section 11 exposes all 37 security commands as implemented',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-11');
  assert.ok(section);
  assert.equal(section.commands.length,37);
  assert.equal(new Set(section.commands).size,37);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.equal(section.adminOnly,true);
});

test('security commands are routed and enforce group protection settings',()=>{
  assert.match(router,/sonGroupSecurityCommand\(sock, m, text\)/);
  assert.match(security,/export async function sonGroupSecurityCommand/);
  assert.match(filter,/group\.linkProtectionEnabled !== false/);
  assert.match(filter,/group\.spamProtectionEnabled/);
  assert.match(filter,/group\.mediaLocked/);
  assert.match(filter,/group\.stickersLocked/);
  assert.match(messages,/commandsLocked/);
});

test('protection controls preserve existing default link filtering',()=>{
  assert.match(filter,/group\.linkProtectionEnabled !== false && LINK_PATTERN/);
  assert.match(filter,/group\.protectionEnabled === false/);
});
