import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';
import { SON_STICKER_EFFECTS } from '../whatsapp-bot/system/sonMediaCommands.js';
import { resolveFFmpegExecutable } from '../whatsapp-bot/system/mediaRuntime.js';

const media=fs.readFileSync(new URL('../whatsapp-bot/system/sonMediaCommands.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT media section exposes all 37 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-14');
  assert.ok(section);
  assert.equal(section.commands.length,37);
  assert.equal(new Set(section.commands).size,37);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('media commands are routed and use image/audio processing plus persistent sticker storage',()=>{
  assert.match(router,/sonMediaCommand\(sock, m, text\)/);
  assert.match(media,/downloadMediaMessage/);
  assert.match(media,/sharp\(/);
  assert.match(media,/createVideoSticker/);
  assert.match(media,/stickers/);
  assert.match(media,/import \\{ resolveFFmpegExecutable \\} from '\\.\\/mediaRuntime\\.js'/);
  assert.match(media,/execFileAsync\\(resolveFFmpegExecutable\\(\\)/);
  assert.equal(typeof resolveFFmpegExecutable(), 'string');
});

test('more than ten distinct sticker effects are registered and routed to image processing',()=>{
  assert.equal(SON_STICKER_EFFECTS.length,12);
  assert.ok(SON_STICKER_EFFECTS.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  for(const method of ['grayscale','recomb','modulate','negate','flop','blur','sharpen','tint']) assert.ok(media.includes('.'+method+'(')||media.includes('image.'+method+'('));
});
