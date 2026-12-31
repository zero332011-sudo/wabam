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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-reports-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_REPORT_COMMANDS, sonReportCommand, nextReportAt, buildGroupReportText } =
  await import('../whatsapp-bot/commands/stats/sonReportCommands.js');
const { dispatchDueScheduleItems } =
  await import('../whatsapp-bot/commands/scheduler/sonScheduleCommands.js');
const { activityReportCommand } = await import('../whatsapp-bot/commands/stats/activityReport.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

const dateKey = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.TIMEZONE || 'Africa/Cairo',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
};

test('section 28 reporting commands are registered in the canonical catalogue', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-28');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 25);
  assert.equal(SON_REPORT_COMMANDS.length, 25);
  for (const command of SON_REPORT_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 28');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('report commands are connected to the dispatcher and scheduler', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const scheduler = read('whatsapp-bot/commands/scheduler/sonScheduleCommands.js');
  assert.match(handler, /import \{ sonReportCommand \} from '\.\.\/commands\/stats\/sonReportCommands\.js'/);
  assert.match(handler, /sonReportCommand\(sock, m, text\)/);
  assert.match(scheduler, /buildGroupReportText/);
  assert.match(scheduler, /group\.sonReportSchedule/);
});

test('group reports use stored daily/member statistics and create comparable snapshots', async () => {
  const group = '120363000000000020@g.us';
  const admin = '201111111111@s.whatsapp.net';
  const member = '201222222222@s.whatsapp.net';
  const db = getDB();
  db.messageStats[group] = {
    daily: { [dateKey()]: { total: 12 } },
    members: { [member]: 8, [admin]: 4 }
  };
  saveDB(db);
  const sent = [];
  const sock = {
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ subject: 'SON Test Group', participants: [
      { id: admin, admin: 'admin' }, { id: member, admin: null }
    ] })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonReportCommand(sock, message(admin), '.تقرير يومي');
  assert.match(sent.at(-1).payload.text, /12/);

  await sonReportCommand(sock, message(admin), '.إنشاء تقرير تقرير اليوم | 1');
  await sonReportCommand(sock, message(admin), '.إنشاء تقرير تقرير الأسبوع | 7');
  const reports = getDB().groups[group].sonReports;
  assert.equal(reports.length, 2);
  assert.equal(reports[0].messages, 12);

  await sonReportCommand(sock, message(admin), '.مقارنة التقارير');
  assert.match(sent.at(-1).payload.text, /مقارنة التقارير/);
  await sonReportCommand(sock, message(admin), '.تقاريري');
  assert.match(sent.at(-1).payload.text, /تقرير اليوم/);

  const body = buildGroupReportText(getDB(), group, 1);
  assert.match(body, /إجمالي الرسائل المسجلة: 12/);
});

test('report exports send text documents and recurring group reports advance their schedule', async () => {
  const group = '120363000000000021@g.us';
  const admin = '201333333333@s.whatsapp.net';
  const instanceId = '201000000000@s.whatsapp.net';
  process.env.INSTANCE_NUMBER = instanceId;
  const db = getDB();
  db.groups[group] = {
    sonReports: [{ id: 'report-one', title: 'تقرير اختبار', days: 7, createdBy: admin,
      createdAt: Date.now(), messages: 5, activeMembers: 1, daily: [], body: 'محتوى التقرير' }],
    sonReportLog: [],
    sonReportSchedule: { active: true, frequency: 'daily', time: '08:00',
      nextAt: Date.now() - 1000, instanceId, createdBy: admin }
  };
  saveDB(db);
  const sent = [];
  const sock = {
    user: { id: instanceId },
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ participants: [{ id: admin, admin: 'admin' }] })
  };
  const message = { key: { remoteJid: group, participant: admin } };

  await sonReportCommand(sock, message, '.تنزيل التقرير');
  assert.equal(sent.at(-1).payload.mimetype, 'text/plain');
  assert.equal(sent.at(-1).payload.fileName, 'son-report-one.txt');

  const now = Date.now();
  const count = await dispatchDueScheduleItems(sock, now);
  assert.equal(count, 1);
  const plan = getDB().groups[group].sonReportSchedule;
  assert.equal(plan.lastSentAt, now);
  assert.ok(plan.nextAt > now);
  assert.ok(sent.some(item => item.jid === group && /تقرير دوري للمجموعة/.test(item.payload.text || '')));
});

test('daily weekly and monthly recurrence dates are calculated correctly', () => {
  const mondayMorning = new Date(2027, 0, 4, 7, 0, 0).getTime();
  const mondayNext = nextReportAt('weekly', '08:00', mondayMorning);
  assert.equal(new Date(mondayNext).getDay(), 1);
  assert.equal(new Date(mondayNext).getHours(), 8);

  const mondayAfterTime = new Date(2027, 0, 4, 9, 0, 0).getTime();
  const nextMonday = nextReportAt('weekly', '08:00', mondayAfterTime);
  assert.equal(new Date(nextMonday).getDate(), 11);

  const monthEnd = new Date(2027, 0, 31, 9, 0, 0).getTime();
  const nextMonth = nextReportAt('monthly', '08:00', monthEnd);
  assert.equal(new Date(nextMonth).getMonth(), 1);
  assert.equal(new Date(nextMonth).getDate(), 28);
  assert.throws(() => nextReportAt('yearly', '08:00', monthEnd), /نوع التقرير/);
});


test('legacy developer report no longer intercepts section 28 report subcommands', async () => {
  const jid = '201888888888@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (target, payload) => { sent.push({ target, payload }); } };
  const message = { key: { remoteJid: jid } };

  assert.equal(await activityReportCommand(sock, message, '.تقرير يومي'), false);
  assert.equal(await activityReportCommand(sock, message, '.تقرير أسبوعي'), false);
  assert.equal(await activityReportCommand(sock, message, '.تقرير مخصص 14'), false);
  assert.equal(await activityReportCommand(sock, message, '.تقرير'), true);
  assert.match(sent.at(-1).payload.text, /للمطورين المعتمدين/);
});
