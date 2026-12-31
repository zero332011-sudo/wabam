import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';
import { SON_EMPIRE_COMMANDS } from '../whatsapp-bot/commands/community/sonEmpireCommands.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('section 21 empire commands are active, visible, and uniquely catalogued', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-21');
  const visible = SON_COMMAND_SECTIONS.find(section => section.id === 'section-21');
  assert.ok(catalog);
  assert.ok(visible);
  assert.equal(catalog.commands.length, 17);
  assert.deepEqual(new Set(catalog.commands), new Set(SON_EMPIRE_COMMANDS));
  for (const command of SON_EMPIRE_COMMANDS) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(visible.commands.includes(command), command + ' must appear in the active section');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('empire command handler is connected to the central WhatsApp dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const implementation = read('whatsapp-bot/commands/community/sonEmpireCommands.js');
  assert.match(handler, /import \{ sonEmpireCommand \} from '\.\.\/commands\/community\/sonEmpireCommands\.js'/);
  assert.match(handler, /sonEmpireCommand\(sock, m, text\)/);
  for (const command of SON_EMPIRE_COMMANDS) {
    assert.ok(implementation.includes(command), command + ' must have a command branch');
  }
});

test('empire membership, invitations, and leadership operations enforce their required state', () => {
  const implementation = read('whatsapp-bot/commands/community/sonEmpireCommands.js');
  assert.match(implementation, /if \(!current\) \{/);
  assert.match(implementation, /if \(!canLead\).*التجنيد متاح للمؤسس أو القادة فقط/s);
  assert.match(implementation, /member\.role !== 'owner'.*طرد الأعضاء من صلاحية مؤسس الإمبراطورية فقط/s);
  assert.match(implementation, /member\.role !== 'owner'.*إدارة التحالفات متاحة للمؤسس فقط/s);
  assert.ok(implementation.indexOf("command === '.قبول انضمام'") < implementation.indexOf("if (!current) {\n    await send('⚠️ هذا الأمر يتطلب الانضمام إلى إمبراطورية."),
    'invited non-members must be able to accept before the member-only command guard');
  assert.match(implementation, /sameUser\(invite\.jid, sender\)/);
});
