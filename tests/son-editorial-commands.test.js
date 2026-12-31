import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const generalSource = read('whatsapp-bot/commands/main/general.js');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-editorial-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { SON_EDITORIAL_COMMANDS, sonEditorialCommand } =
  await import('../whatsapp-bot/commands/group/sonEditorialCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 26 editorial commands are registered within the canonical section', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-26');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 50);
  for (const command of SON_EDITORIAL_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 26');
    assert.ok(generalSource.includes(command), command + ' must be registered');
  }
  assert.equal(SON_EDITORIAL_COMMANDS.length, 25);
  assert.match(generalSource, /\.\.\.SON_EDITORIAL_COMMANDS/);
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('editorial commands are connected to the central WhatsApp dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonEditorialCommand \} from '\.\.\/commands\/group\/sonEditorialCommands\.js'/);
  assert.match(handler, /sonEditorialCommand\(sock, m, text\)/);
});

test('editorial content requires approval before activation and sharing', async () => {
  const group = '120363000000000000@g.us';
  const author = '201111111111@s.whatsapp.net';
  const admin = '201222222222@s.whatsapp.net';
  const reader = '201333333333@s.whatsapp.net';
  const sent = [];
  const sock = {
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ participants: [{ id: admin, admin: 'admin' }] })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonEditorialCommand(sock, message(author), '.إنشاء المحتوى التحريري قواعد المجموعة | احترام الجميع والتزام النظام');
  let item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.status, 'draft');

  await sonEditorialCommand(sock, message(admin), '.تفعيل المحتوى التحريري ' + item.id);
  assert.equal(getDB().groups[group].sonEditorial[0].status, 'draft');

  await sonEditorialCommand(sock, message(admin), '.اعتماد المحتوى التحريري ' + item.id);
  await sonEditorialCommand(sock, message(admin), '.تفعيل المحتوى التحريري ' + item.id);
  await sonEditorialCommand(sock, message(admin), '.مشاركة المحتوى التحريري ' + item.id);
  item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.status, 'active');
  assert.equal(item.shared, true);

  await sonEditorialCommand(sock, message(admin), '.تعطيل المحتوى التحريري ' + item.id);
  item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.status, 'disabled');
  assert.equal(item.disabledFromStatus, 'active');
  assert.equal(item.shared, false);

  await sonEditorialCommand(sock, message(admin), '.تفعيل المحتوى التحريري ' + item.id);
  item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.status, 'active');
  assert.equal(item.disabledFromStatus, undefined);
  assert.equal(item.shared, false);

  await sonEditorialCommand(sock, message(admin), '.مشاركة المحتوى التحريري ' + item.id);
  assert.equal(getDB().groups[group].sonEditorial[0].shared, true);

  await sonEditorialCommand(sock, message(reader), '.تقييم المحتوى التحريري ' + item.id + ' | 5');
  item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.ratings[0].score, 5);

  await sonEditorialCommand(sock, message(admin), '.تحديث المحتوى التحريري ' + item.id + ' | قواعد محدثة | نسخة جديدة من القواعد');
  item = getDB().groups[group].sonEditorial[0];
  assert.equal(item.status, 'draft');
  assert.equal(item.shared, false);
  assert.equal(item.title, 'قواعد محدثة');
  assert.ok(sent.length >= 7);
});
