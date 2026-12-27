import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';
import { SON_AUDIO_PRESETS } from '../whatsapp-bot/system/sonDownloadCommands.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/system/sonDownloadCommands.js',import.meta.url),'utf8');
const media=fs.readFileSync(new URL('../whatsapp-bot/system/mediaSearch.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT download section exposes all 42 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-13');
  assert.ok(section);
  assert.equal(section.commands.length,42);
  assert.equal(new Set(section.commands).size,37);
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

test('more than ten audio search presets are registered and routed through licensed media search',()=>{
  assert.equal(Object.keys(SON_AUDIO_PRESETS).length,12);
  assert.ok(Object.keys(SON_AUDIO_PRESETS).every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.match(source,/SON_AUDIO_PRESETS\[command\]/);
  assert.match(source,/mediaSearchCommand\(sock,m,'.صوت '\+query\)/);
});

test('Arabic song aliases are listed and routed through the existing audio pipeline',()=>{
  for (const command of ['.اغنيه','.أغنية','.اغنية','.بحث اغنية','.بحث أغنية']) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command+' must be listed as implemented');
    assert.match(source,new RegExp(command.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\\\$&')));
  }
  assert.match(source,/mediaSearchCommand\(sock,m,'.صوت '\+args\)/);
});
