import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';

const media=fs.readFileSync(new URL('../whatsapp-bot/system/sonMediaCommands.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT media section exposes all 25 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-14');
  assert.ok(section);
  assert.equal(section.commands.length,25);
  assert.equal(new Set(section.commands).size,25);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('media commands are routed and use image/audio processing plus persistent sticker storage',()=>{
  assert.match(router,/sonMediaCommand\(sock, m, text\)/);
  assert.match(media,/downloadMediaMessage/);
  assert.match(media,/sharp\(/);
  assert.match(media,/createVideoSticker/);
  assert.match(media,/stickers/);
  assert.match(media,/ffmpegPath/);
});
