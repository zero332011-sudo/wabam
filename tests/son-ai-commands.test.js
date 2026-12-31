import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const ai=fs.readFileSync(new URL('../whatsapp-bot/commands/ai/ai.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT AI section exposes all 31 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-16');
  assert.ok(section);
  assert.equal(section.commands.length,31);
  assert.equal(new Set(section.commands).size,31);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('AI writing, research and coding commands route through the configured AI service',()=>{
  assert.match(router,/aiCommand\(sock, m, nightAiAlias\)/);
  assert.match(ai,/const AI_TASKS =/);
  assert.match(ai,/await sendAI\(sock, jid, instruction \+ prompt, useSearch, m\)/);
  assert.match(ai,/\.إيقاف الذكاء/);
  assert.match(ai,/\.حالة الذكاء/);
});
