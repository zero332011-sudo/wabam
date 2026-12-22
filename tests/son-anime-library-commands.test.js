import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';

const anime=fs.readFileSync(new URL('../whatsapp-bot/commands/anime.js',import.meta.url),'utf8');
const library=fs.readFileSync(new URL('../whatsapp-bot/system/sharedAnimeLibrary.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');
const ai=fs.readFileSync(new URL('../whatsapp-bot/system/ai.js',import.meta.url),'utf8');

test('SON BOT anime section exposes all 25 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-15');
  assert.ok(section);
  assert.equal(section.commands.length,25);
  assert.equal(new Set(section.commands).size,25);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('anime library commands use the shared library and persist user features',()=>{
  assert.match(router,/animeCommand\(sock, m, text\)/);
  assert.match(anime,/animeFavorites/);
  assert.match(anime,/animeRatings/);
  assert.match(anime,/animeProgress/);
  assert.match(anime,/animeRequests/);
  assert.match(library,/createdAt: Date\.now\(\)/);
  assert.match(anime,/filter\(item=>item\.createdAt>0\)/);
  assert.match(ai,/trimmed\.startsWith\('\.بحث انمي'\)/);
});
