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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-support-ticket-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_SUPPORT_TICKET_COMMANDS, sonSupportTicketCommand } =
  await import('../whatsapp-bot/commands/support/sonSupportTicketCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('the first 25 section 30 support ticket commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-30');
  assert.ok(section);
  assert.equal(section.commands.length, 50);
  assert.equal(SON_SUPPORT_TICKET_COMMANDS.length, 25);
  for (const command of SON_SUPPORT_TICKET_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must be in section 30');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('support ticket commands are routed before legacy utility handling', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonSupportTicketCommand \} from '\.\.\/commands\/support\/sonSupportTicketCommands\.js'/);
  assert.ok(handler.indexOf('sonSupportTicketCommand(sock, m, text)') < handler.indexOf('extraTools(sock, m, text, sender)'));
});

test('private support ticket lifecycle supports replies, attachments, export, and ratings', async () => {
  const user = '201111111111@s.whatsapp.net';
  const developer = '201222222222@s.whatsapp.net';
  const db = getDB();
  db.developers = [developer];
  saveDB(db);
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const message = sender => ({ key: { remoteJid: sender } });

  await sonSupportTicketCommand(sock, message(user), '.فتح تذكرة مشكلة تسجيل الدخول | لا أستطيع الدخول إلى حسابي');
  const ticket = getDB().supportTickets[0];
  assert.ok(ticket);
  assert.equal(ticket.userJid, user);
  assert.equal(ticket.status, 'open');
  assert.ok(sent.some(item => item.jid === developer && /تذكرة دعم جديدة/.test(item.payload.text)));

  await sonSupportTicketCommand(sock, message(user), '.تذاكري');
  assert.match(sent.at(-1).payload.text, new RegExp(ticket.id));

  await sonSupportTicketCommand(sock, message(user), '.إضافة مرفق للتذكرة ' + ticket.id + ' | https://example.com/log.txt');
  assert.equal(getDB().supportTickets[0].attachments.length, 1);
  await sonSupportTicketCommand(sock, message(user), '.حذف مرفق التذكرة ' + ticket.id + ' | 1');
  assert.equal(getDB().supportTickets[0].attachments.length, 0);

  await sonSupportTicketCommand(sock, message(user), '.الرد على تذكرة ' + ticket.id + ' | جربت مرة أخرى وما زالت المشكلة موجودة');
  assert.equal(getDB().supportTickets[0].messages.at(-1).role, 'user');
  assert.ok(sent.some(item => item.jid === developer && /رد جديد على التذكرة/.test(item.payload.text)));

  await sonSupportTicketCommand(sock, message(developer), '.تصنيف تذكرة ' + ticket.id + ' | technical');
  await sonSupportTicketCommand(sock, message(developer), '.أولوية تذكرة ' + ticket.id + ' | عاجلة');
  await sonSupportTicketCommand(sock, message(developer), '.تعيين مسؤول تذكرة ' + ticket.id + ' | ' + developer);
  await sonSupportTicketCommand(sock, message(developer), '.الرد على تذكرة ' + ticket.id + ' | تم استلام البلاغ وسنعمل على مراجعته');
  assert.ok(sent.some(item => item.jid === user && /رد جديد على تذكرتك/.test(item.payload.text)));
  assert.equal(getDB().supportTickets[0].priority, 'urgent');
  assert.equal(getDB().supportTickets[0].category, 'technical');

  await sonSupportTicketCommand(sock, message(user), '.إغلاق تذكرة ' + ticket.id);
  assert.equal(getDB().supportTickets[0].status, 'closed');
  await sonSupportTicketCommand(sock, message(user), '.تقييم الدعم ' + ticket.id + ' | 5');
  assert.equal(getDB().supportTickets[0].rating.score, 5);

  await sonSupportTicketCommand(sock, message(user), '.تصدير تذكرة ' + ticket.id);
  assert.equal(sent.at(-1).payload.mimetype, 'text/plain');
  assert.equal(sent.at(-1).payload.fileName, 'ticket-' + ticket.id + '.txt');

  await sonSupportTicketCommand(sock, message(user), '.إعادة فتح تذكرة ' + ticket.id);
  assert.equal(getDB().supportTickets[0].status, 'open');
  await sonSupportTicketCommand(sock, message(developer), '.حذف تذكرة ' + ticket.id);
  assert.equal(getDB().supportTickets[0].status, 'deleted');
});

test('support ticket administration is developer-only and group messages are kept private', async () => {
  const user = '201333333333@s.whatsapp.net';
  const other = '201444444444@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  await sonSupportTicketCommand(sock, { key: { remoteJid: user } }, '.قائمة التذاكر');
  assert.match(sent.at(-1).payload.text, /للمطورين المعتمدين/);

  await sonSupportTicketCommand(sock, { key: { remoteJid: '120363000000000001@g.us', participant: user } }, '.فتح تذكرة اختبار | تفاصيل');
  assert.match(sent.at(-1).payload.text, /المحادثة الخاصة فقط/);
});
