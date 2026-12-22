import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/system/sonDownloadCommands.js',import.meta.url),'utf8');
const media=fs.readFileSync(new URL('../whatsapp-bot/system/mediaSearch.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT download section exposes all 25 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-13');
  assert.ok(section);
  assert.equal(section.commands.length,25);
  assert.equal(new Set(section.commands).size,25);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('download, link, and file commands are routed to real media/search services',()=>{
  assert.match(router,/sonDownloadCommand\(sock, m, text\)/);
  assert.match(source,/mediaSearchCommand/);
  assert.match(source,/inspectUrl/);
  assert.match(source,/attachmentNode/);
  assert.match(media,/export function cancelMediaSearch/);
  assert.match(media,/downloadQuality/);
});
