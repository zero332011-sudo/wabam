import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';

const moduleSource=fs.readFileSync(new URL('../whatsapp-bot/system/sonGroupManagementCommands.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');
const welcome=fs.readFileSync(new URL('../whatsapp-bot/index.js',import.meta.url),'utf8');
const groupFeatures=fs.readFileSync(new URL('../whatsapp-bot/commands/groupFeatures.js',import.meta.url),'utf8');

test('SON BOT section 10 exposes 25 unique implemented group-management commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-10');
  assert.ok(section);
  assert.equal(section.commands.length,25);
  assert.equal(new Set(section.commands).size,25);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('group management commands are routed and welcome settings are applied',()=>{
  assert.match(router,/sonGroupManagementCommand\(sock, m, text\)/);
  assert.match(moduleSource,/groupRequestParticipantsList/);
  assert.match(moduleSource,/groupRequestParticipantsUpdate/);
  assert.match(moduleSource,/groupUpdateSubject/);
  assert.match(welcome,/groupSettings\.welcomeMessage/);
  assert.match(welcome,/groupSettings\.nicknames/);
  assert.match(groupFeatures,/welcomeEnabled = value === 'تشغيل'/);
});


test('primary and reception onboarding extras stay disabled until both distinct groups are configured',()=>{
  const index=fs.readFileSync(new URL('../whatsapp-bot/index.js',import.meta.url),'utf8');
  const links=fs.readFileSync(new URL('../whatsapp-bot/system/sonGroupManagementCommands.js',import.meta.url),'utf8');
  assert.match(index,/const communitySetupComplete = communityGroupsAreDistinct\(db\)/);
  assert.match(index,/communitySetupComplete && primaryId === groupJid/);
  assert.match(index,/communitySetupComplete && receptionId === groupJid/);
  assert.match(links,/if\(!communityGroupsAreDistinct\(db\)\)/);
  assert.match(groupFeatures,/const setupReady = communityGroupsAreDistinct\(db\)/);
});
