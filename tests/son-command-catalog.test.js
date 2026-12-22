import test from 'node:test';
import assert from 'node:assert/strict';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS, findSonCommand } from '../whatsapp-bot/commands/commandCatalog.js';

test('SON BOT catalogue contains exactly 500 unique commands in 20 sections of 25', () => {
  assert.equal(SON_COMMAND_CATALOG.length, 20);
  assert.equal(SON_COMMAND_COUNT, 500);
  assert.equal(SON_COMMANDS.length, 500);
  for (const section of SON_COMMAND_CATALOG) assert.equal(section.commands.length, 25, section.title);
});

test('SON BOT command resolver chooses the longest matching multi-word command', () => {
  assert.deepEqual(findSonCommand('.تذكير الصلاة تشغيل'), { command: '.تذكير الصلاة تشغيل', section: 'section-17' });
  assert.deepEqual(findSonCommand('.شراء بذور قمح 5'), { command: '.شراء بذور', section: 'section-7' });
  assert.equal(findSonCommand('.not-a-son-command'), null);
});
