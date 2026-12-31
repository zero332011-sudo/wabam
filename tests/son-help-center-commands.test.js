import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-help-center-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_HELP_CENTER_COMMANDS, sonHelpCenterCommand, getPublicHelpArticles } =
  await import('../whatsapp-bot/commands/support/sonHelpCenterCommands.js');
const { sonSupportTicketCommand } =
  await import('../whatsapp-bot/commands/support/sonSupportTicketCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('the second 25 section 30 help center commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-30');
  assert.ok(section);
  assert.equal(section.commands.length, 50);
  assert.equal(SON_HELP_CENTER_COMMANDS.length, 25);
  for (const command of SON_HELP_CENTER_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must be in section 30');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('help center commands are routed before support shortcuts and the legacy media handler', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonHelpCenterCommand \} from '\.\.\/commands\/support\/sonHelpCenterCommands\.js'/);
  assert.ok(handler.indexOf('sonHelpCenterCommand(sock, m, text)') <
    handler.indexOf('sonSupportTicketCommand(sock, m, text)'));
  assert.ok(handler.indexOf('sonHelpCenterCommand(sock, m, text)') <
    handler.indexOf('extraTools(sock, m, text, sender)'));
});

test('help articles require approval, publish into the public help menu, and can be rated', async () => {
  const developer = '201111111111@s.whatsapp.net';
  const user = '201222222222@s.whatsapp.net';
  const db = getDB();
  db.developers = [developer];
  saveDB(db);
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const message = sender => ({ key: { remoteJid: sender } });

  await sonHelpCenterCommand(sock, message(developer),
    '.إنشاء مركز المساعدة تسجيل الدخول | faq | افتح صفحة تسجيل الدخول ثم اتبع التعليمات.');
  let article = getDB().sonHelpCenter.articles[0];
  assert.equal(article.status, 'draft');
  assert.equal(getPublicHelpArticles(getDB()).length, 0);

  await sonHelpCenterCommand(sock, message(developer), '.اعتماد مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.تفعيل مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.مشاركة مركز المساعدة ' + article.id);
  assert.equal(getPublicHelpArticles(getDB()).length, 1);

  await sonHelpCenterCommand(sock, message(user), '.عرض مركز المساعدة');
  assert.match(sent.at(-1).payload.text, /تسجيل الدخول/);
  await sonSupportTicketCommand(sock, message(user), '.مركز المساعدة');
  assert.match(sent.at(-1).payload.text, /اتبع التعليمات/);
  await sonSupportTicketCommand(sock, message(user), '.الأسئلة الشائعة');
  assert.match(sent.at(-1).payload.text, /تسجيل الدخول/);

  await sonHelpCenterCommand(sock, message(user), '.تقييم مركز المساعدة ' + article.id + ' | 5');
  article = getDB().sonHelpCenter.articles[0];
  assert.equal(article.ratings[0].score, 5);
});

test('help article disable and re-enable preserve approval but require resharing', async () => {
  const developer = '201333333333@s.whatsapp.net';
  const user = '201444444444@s.whatsapp.net';
  const db = getDB();
  db.developers = [developer];
  saveDB(db);
  const sock = { sendMessage: async () => {} };
  const message = sender => ({ key: { remoteJid: sender } });

  await sonHelpCenterCommand(sock, message(developer),
    '.إنشاء مركز المساعدة إعداد البوت | عام | اكتب .اوامر لعرض الأوامر.');
  const article = getDB().sonHelpCenter.articles.at(-1);
  await sonHelpCenterCommand(sock, message(developer), '.اعتماد مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.تفعيل مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.مشاركة مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.تعطيل مركز المساعدة ' + article.id);
  await sonHelpCenterCommand(sock, message(developer), '.تعطيل مركز المساعدة ' + article.id);
  assert.equal(getDB().sonHelpCenter.articles.at(-1).disabledFromStatus, 'active');

  await sonHelpCenterCommand(sock, message(developer), '.تفعيل مركز المساعدة ' + article.id);
  const reactivated = getDB().sonHelpCenter.articles.at(-1);
  assert.equal(reactivated.status, 'active');
  assert.equal(reactivated.shared, false);
  assert.equal(getPublicHelpArticles(getDB()).length, 1);

  await sonHelpCenterCommand(sock, message(developer), '.مشاركة مركز المساعدة ' + article.id);
  assert.equal(getPublicHelpArticles(getDB()).length, 2);
  await sonHelpCenterCommand(sock, message(developer), '.أرشفة مركز المساعدة ' + article.id);
  assert.equal(getPublicHelpArticles(getDB()).length, 1);
});

test('global help center logs, reports, settings, export, and copy do not require an article ID', async () => {
  const developer = '201555555555@s.whatsapp.net';
  const db = getDB();
  db.developers = [developer];
  saveDB(db);
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload); } };
  const message = { key: { remoteJid: developer } };

  await sonHelpCenterCommand(sock, message, '.تقرير مركز المساعدة');
  assert.match(sent.at(-1).text, /تقرير مركز المساعدة/);
  await sonHelpCenterCommand(sock, message, '.سجل مركز المساعدة');
  assert.match(sent.at(-1).text, /سجل مركز المساعدة/);
  await sonHelpCenterCommand(sock, message, '.إعدادات مركز المساعدة');
  assert.match(sent.at(-1).text, /إعدادات مركز المساعدة/);
  await sonHelpCenterCommand(sock, message, '.صلاحيات مركز المساعدة');
  assert.match(sent.at(-1).text, /المطورون المعتمدون/);
});
