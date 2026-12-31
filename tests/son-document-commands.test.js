import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';
import { SON_DOCUMENT_COMMANDS, parseImportedNotebookContent } from '../whatsapp-bot/commands/documents/sonDocumentCommands.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('section 23 notebook and document commands are active and visible', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-23');
  const visible = SON_COMMAND_SECTIONS.find(section => section.id === 'section-23');
  assert.ok(catalog);
  assert.ok(visible);
  assert.equal(catalog.commands.length, 25);
  assert.deepEqual(new Set(catalog.commands), new Set(SON_DOCUMENT_COMMANDS));
  for (const command of SON_DOCUMENT_COMMANDS) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(visible.commands.includes(command), command + ' must appear in the active section');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('document commands are routed and persist per-user notebooks, drafts, folders, and files', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const implementation = read('whatsapp-bot/commands/documents/sonDocumentCommands.js');
  assert.match(handler, /import \{ sonDocumentCommand \} from '\.\.\/commands\/documents\/sonDocumentCommands\.js'/);
  assert.match(handler, /sonDocumentCommand\(sock, m, text\)/);
  assert.match(implementation, /getUser\(sender\)/);
  assert.match(implementation, /saveDB\(db\)/);
  for (const command of SON_DOCUMENT_COMMANDS) assert.ok(implementation.includes(command), command + ' must be handled');
});

test('notebook import preserves page boundaries, headings, and multiline content', () => {
  assert.deepEqual(parseImportedNotebookContent('# First page\nline one\nline two\n---\n## Second page\nsecond body'), [
    { title: 'First page', content: 'line one\nline two' },
    { title: 'Second page', content: 'second body' }
  ]);
});
