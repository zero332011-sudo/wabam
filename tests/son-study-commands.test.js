import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';
import { SON_STUDY_COMMANDS, evaluateStudyExpression } from '../whatsapp-bot/commands/study/sonStudyCommands.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('section 22 study commands are active and visible', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-22');
  const visible = SON_COMMAND_SECTIONS.find(section => section.id === 'section-22');
  assert.ok(catalog);
  assert.ok(visible);
  assert.equal(catalog.commands.length, 25);
  assert.deepEqual(new Set(catalog.commands), new Set(SON_STUDY_COMMANDS));
  for (const command of SON_STUDY_COMMANDS) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(visible.commands.includes(command), command + ' must appear in the active section');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('study commands are connected to the WhatsApp dispatcher and use persistent user data', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const implementation = read('whatsapp-bot/commands/study/sonStudyCommands.js');
  assert.match(handler, /import \{ sonStudyCommand \} from '\.\.\/commands\/study\/sonStudyCommands\.js'/);
  assert.match(handler, /sonStudyCommand\(sock, m, text\)/);
  assert.match(implementation, /getUser\(sender\)/);
  assert.match(implementation, /saveDB\(db\)/);
  for (const command of SON_STUDY_COMMANDS) assert.ok(implementation.includes(command), command + ' must be handled');
});

test('study math evaluator handles precedence, parentheses, powers, and Arabic digits without eval', () => {
  assert.equal(evaluateStudyExpression('(12 + 8) * 3'), 60);
  assert.equal(evaluateStudyExpression('2^3 + 4 / 2'), 10);
  assert.equal(evaluateStudyExpression('١٢ + ٨'), 20);
  assert.throws(() => evaluateStudyExpression('4 / 0'), /صفر/);
  assert.throws(() => evaluateStudyExpression('process.exit()'), /رمز غير مدعوم/);
});
