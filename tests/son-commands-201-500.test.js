import test from 'node:test';
import assert from 'node:assert/strict';
import { SON_COMMANDS_201_500, SON_COMMANDS_201_500_TOTAL, SON_COMMANDS_201_500_UNIQUE } from '../whatsapp-bot/commands/main/commands201to500.js';

test('SON BOT catalogue 201-500 contains twelve complete sections', () => {
 assert.equal(SON_COMMANDS_201_500.length, 12);
 assert.equal(SON_COMMANDS_201_500_TOTAL, 300);
 for (const section of SON_COMMANDS_201_500) assert.equal(section.commands.length, 25, section.id);
 assert.equal(SON_COMMANDS_201_500[0].commands[0], '.المسابقات');
 assert.equal(SON_COMMANDS_201_500.at(-1).commands.at(-1), '.مساعدة التنصيب');
 assert.ok(SON_COMMANDS_201_500_UNIQUE.length < SON_COMMANDS_201_500_TOTAL, 'known aliases must be deduplicated in the effective command count');
});
