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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-scheduler-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_SCHEDULE_COMMANDS, parseTimerDuration, nextDailyAt, dispatchDueScheduleItems, sonScheduleCommand } =
  await import('../whatsapp-bot/commands/scheduler/sonScheduleCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 24 scheduling commands are active and visible', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-24');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 25);
  assert.deepEqual(new Set(catalog.commands), new Set(SON_SCHEDULE_COMMANDS));
  for (const command of SON_SCHEDULE_COMMANDS) {
    assert.ok(generalSource.includes(command), command + ' must be registered in the implementation set');
  }
  assert.match(generalSource, /\.\.\.SON_SCHEDULE_COMMANDS/);
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('scheduler commands are routed and scheduler lifecycle follows WhatsApp connection', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const index = read('whatsapp-bot/index.js');
  const implementation = read('whatsapp-bot/commands/scheduler/sonScheduleCommands.js');
  assert.match(handler, /import \{ sonScheduleCommand \} from '\.\.\/commands\/scheduler\/sonScheduleCommands\.js'/);
  assert.match(handler, /sonScheduleCommand\(sock, m, text\)/);
  assert.match(index, /startSonScheduler\(sock\)/);
  assert.match(index, /stopSonScheduler\(\)/);
  assert.match(implementation, /dispatchDueScheduleItems/);
});

test('timer durations and recurring daily times are parsed safely', () => {
  assert.equal(parseTimerDuration('30'), 30);
  assert.equal(parseTimerDuration('5m'), 300);
  assert.equal(parseTimerDuration('1h'), 3600);
  assert.equal(parseTimerDuration('١٠ثانية'), 10);
  assert.throws(() => parseTimerDuration('0'), /بين ثانية/);
  assert.throws(() => parseTimerDuration('1 week'), /مدة مثل/);
  const after = new Date(2027, 0, 1, 8, 0, 0).getTime();
  const next = nextDailyAt('07:30', after);
  assert.ok(next > after);
  assert.equal(new Date(next).getHours(), 7);
  assert.equal(new Date(next).getMinutes(), 30);
  assert.throws(() => nextDailyAt('25:70', after), /غير صالح/);
});

test('due events deliver only to their saved chat and persist sent/repeating state', async () => {
  const now = Date.now();
  const target = '120363000000000000@g.us';
  const instanceId = '201000000000@s.whatsapp.net';
  process.env.INSTANCE_NUMBER = instanceId;
  const db = getDB();
  db.users['201111111111@s.whatsapp.net'] = {
    jid: '201111111111@s.whatsapp.net',
    schedule: {
      appointments: [{ id: 'a1', title: 'appointment', dueAt: now - 1000, chatJid: target, instanceId, status: 'pending', sentAt: null }],
      reminders: [
        { id: 'r1', title: 'one-shot', dueAt: now - 1000, chatJid: target, instanceId, active: true, repeat: null, sentAt: null },
        { id: 'r2', title: 'daily', dueAt: now - 1000, chatJid: target, instanceId, active: true, repeat: 'daily', repeatTime: '23:59', sentAt: null }
      ],
      alarms: [{ id: 'al1', title: 'alarm', dueAt: now - 1000, chatJid: target, instanceId, sentAt: null }],
      scheduledMessages: [{ id: 'm1', title: 'scheduled text', dueAt: now - 1000, chatJid: target, instanceId, sentAt: null }],
      activeTimer: { id: 'timer-1', dueAt: now - 1000, chatJid: target, instanceId }
    }
  };
  saveDB(db);
  const sent = [];
  const sock = { user: { id: instanceId }, sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const count = await dispatchDueScheduleItems(sock, now);
  assert.equal(count, 6);
  assert.equal(sent.length, 6);
  assert.ok(sent.every(item => item.jid === target));
  const stored = getDB();
  assert.equal(stored.users['201111111111@s.whatsapp.net'].schedule.appointments[0].sentAt, now);
  assert.ok(stored.users['201111111111@s.whatsapp.net'].schedule.reminders[0].sentAt);
  assert.equal(stored.users['201111111111@s.whatsapp.net'].schedule.reminders[1].sentAt, null);
  assert.ok(stored.users['201111111111@s.whatsapp.net'].schedule.reminders[1].dueAt > now);
  assert.equal(stored.users['201111111111@s.whatsapp.net'].schedule.activeTimer, null);
});


test('starting a timer never overwrites an existing active timer', async () => {
  const sender = '201222222222@s.whatsapp.net';
  const db = getDB();
  const existing = {
    id: 'timer-existing',
    dueAt: Date.now() + 60_000,
    chatJid: sender,
    instanceId: 'timer-test-instance'
  };
  db.users[sender] = { jid: sender, schedule: { activeTimer: existing } };
  saveDB(db);
  const sent = [];
  const sock = {
    user: { id: 'timer-test-instance' },
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); }
  };
  const message = { key: { remoteJid: sender } };

  await sonScheduleCommand(sock, message, '.مؤقت 10s');
  assert.equal(getDB().users[sender].schedule.activeTimer.id, 'timer-existing');
  assert.match(sent.at(-1).payload.text, /مؤقت نشط بالفعل/);

  await sonScheduleCommand(sock, message, '.إيقاف المؤقت');
  assert.equal(getDB().users[sender].schedule.activeTimer, null);

  await sonScheduleCommand(sock, message, '.مؤقت 10s');
  assert.match(getDB().users[sender].schedule.activeTimer.id, /^timer-/);
  assert.notEqual(getDB().users[sender].schedule.activeTimer.id, 'timer-existing');
});
