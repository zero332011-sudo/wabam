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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-productivity-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, getUser, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_PRODUCTIVITY_COMMANDS, sonProductivityCommand } =
  await import('../whatsapp-bot/commands/users/sonProductivityCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('the first 25 section 32 productivity commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-32');
  assert.ok(section);
  assert.equal(section.commands.length, 35);
  assert.equal(SON_PRODUCTIVITY_COMMANDS.length, 25);
  for (const command of SON_PRODUCTIVITY_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must belong to section 32');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('productivity commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonProductivityCommand \} from '\.\.\/commands\/users\/sonProductivityCommands\.js'/);
  assert.match(handler, /sonProductivityCommand\(sock, m, text\)/);
});

test('goals support creation, editing, priority, completion, recurring due dates, and archive', async () => {
  const user = '201111111111@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
  const message = { key: { remoteJid: user } };
  const db = getDB();
  getUser(user).sonProductivity = { goals: [], log: [], breaks: [], totalFocusMinutes: 0, focusPlan: { minutes: 25, label: 'تركيز عام' } };
  saveDB(db);
  const run = text => sonProductivityCommand(sock, message, text);

  await run('.هدف جديد تعلم البرمجة | 2027-01-10 | مرتفعة');
  let goals = getUser(user).sonProductivity.goals;
  const first = goals[0];
  assert.equal(first.priority, 'high');
  assert.ok(first.dueAt);

  await run('.تعديل هدف ' + first.id + ' | تعلم JavaScript | 2027-01-12 | عادية');
  assert.equal(getUser(user).sonProductivity.goals[0].title, 'تعلم JavaScript');
  assert.equal(getUser(user).sonProductivity.goals[0].priority, 'normal');

  await run('.تأجيل مهمة ' + first.id + ' | 3');
  const postponed = getUser(user).sonProductivity.goals[0].dueAt;
  assert.ok(postponed > Date.now());

  await run('.تكرار مهمة ' + first.id + ' | يومي');
  await run('.إنجاز هدف ' + first.id);
  goals = getUser(user).sonProductivity.goals;
  assert.equal(goals[0].status, 'open');
  assert.equal(goals[0].completedCount, 1);
  assert.ok(goals[0].dueAt > Date.now());

  await run('.هدف جديد هدف عادي');
  const second = getUser(user).sonProductivity.goals[1];
  await run('.إنجاز هدف ' + second.id);
  assert.equal(getUser(user).sonProductivity.goals[1].status, 'completed');
  await run('.أهدافي المكتملة');
  assert.match(sent.at(-1), /هدف عادي/);

  await run('.حذف هدف ' + first.id);
  assert.equal(getUser(user).sonProductivity.goals[0].status, 'deleted');
  await run('.أرشيف المهام');
  assert.match(sent.at(-1), /تعلم JavaScript/);
});

test('daily plans, weekly reviews, focus sessions, breaks, and progress are recorded', async () => {
  const user = '201222222222@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
  const message = { key: { remoteJid: user } };
  const db = getDB();
  getUser(user).sonProductivity = { goals: [], log: [], breaks: [], totalFocusMinutes: 0, focusPlan: { minutes: 25, label: 'تركيز عام' } };
  saveDB(db);
  const run = text => sonProductivityCommand(sock, message, text);

  await run('.مهمة عاجلة مراجعة الفصل');
  const urgent = getUser(user).sonProductivity.goals[0];
  assert.equal(urgent.priority, 'urgent');
  await run('.قائمة اليوم');
  assert.match(sent.at(-1), /مراجعة الفصل/);
  await run('.خطة اليوم');
  assert.match(sent.at(-1), /مراجعة الفصل/);
  await run('.خطة الأسبوع');
  await run('.أهدافي');
  await run('.أهدافي المتأخرة');
  await run('.ترتيب الأولويات');
  await run('.أولوية اليوم');
  await run('.مراجعة اليوم');
  await run('.مراجعة الأسبوع');
  await run('.مؤشر الإنجاز');
  await run('.سجل الإنتاجية');

  await run('.جلسة تركيز 25 | قراءة');
  await run('.بدء التركيز');
  assert.ok(getUser(user).sonProductivity.activeFocus);
  await run('.إنهاء التركيز');
  assert.equal(getUser(user).sonProductivity.activeFocus, null);
  assert.ok(getUser(user).sonProductivity.totalFocusMinutes >= 1);

  await run('.استراحة 5');
  assert.equal(getUser(user).sonProductivity.breaks.at(-1).minutes, 5);
  await run('.جدول الاستراحات');
  assert.match(sent.at(-1), /5 دقيقة/);
});
