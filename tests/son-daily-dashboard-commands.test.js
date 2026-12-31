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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-daily-dashboard-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getUser } = await import('../whatsapp-bot/database/db.js');
const { SON_DAILY_DASHBOARD_COMMANDS, sonDailyDashboardCommand } =
  await import('../whatsapp-bot/commands/users/sonDailyDashboardCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('the dashboard 10 commands complete section 32 registration', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-32');
  assert.ok(section);
  assert.equal(section.commands.length, 35);
  assert.equal(SON_DAILY_DASHBOARD_COMMANDS.length, 10);
  for (const command of SON_DAILY_DASHBOARD_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must belong to section 32');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('dashboard commands are connected to the main dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonDailyDashboardCommand \} from '\.\.\/commands\/users\/sonDailyDashboardCommands\.js'/);
  assert.match(handler, /sonDailyDashboardCommand\(sock, m, text\)/);
});

test('personal dashboards support creation, review, rendering, edit, disable, reactivation, and deletion', async () => {
  const user = '201111111111@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload.text); } };
  const message = { key: { remoteJid: user } };
  const run = text => sonDailyDashboardCommand(sock, message, text);
  const productivity = getUser(user).sonProductivity = {
    goals: [{ id: 'goal-1', title: 'مراجعة الدرس', status: 'open', priority: 'urgent', completedCount: 0 }],
    totalFocusMinutes: 40,
    breaks: [{ minutes: 5, at: Date.now() }]
  };

  await run('.إنشاء لوحة المتابعة اليومية لوحة الدراسة | الأهداف، التركيز، الاستراحات، التقدم، الأولويات');
  let dashboard = getUser(user).sonProductivity.dashboards[0];
  assert.equal(dashboard.status, 'draft');
  assert.equal(dashboard.widgets.length, 5);

  await run('.تفاصيل لوحة المتابعة اليومية ' + dashboard.id);
  assert.match(sent.at(-1), /لوحة الدراسة/);
  await run('.اعتماد لوحة المتابعة اليومية ' + dashboard.id);
  await run('.تفعيل لوحة المتابعة اليومية ' + dashboard.id);
  assert.equal(getUser(user).sonProductivity.activeDashboardId, dashboard.id);

  await run('.عرض لوحة المتابعة اليومية');
  assert.match(sent.at(-1), /وقت التركيز المسجل: 40 دقيقة/);
  assert.match(sent.at(-1), /مراجعة الدرس/);

  await run('.بحث لوحة المتابعة اليومية الدراسة');
  assert.match(sent.at(-1), /لوحة الدراسة/);
  await run('.استعراض لوحة المتابعة اليومية');
  assert.match(sent.at(-1), /لوحة الدراسة/);

  await run('.تعطيل لوحة المتابعة اليومية ' + dashboard.id);
  assert.equal(getUser(user).sonProductivity.dashboards[0].status, 'disabled');
  await run('.تفعيل لوحة المتابعة اليومية ' + dashboard.id);
  assert.equal(getUser(user).sonProductivity.dashboards[0].status, 'active');

  await run('.تعديل لوحة المتابعة اليومية ' + dashboard.id + ' | لوحة مختصرة | الأهداف، التقدم');
  dashboard = getUser(user).sonProductivity.dashboards[0];
  assert.equal(dashboard.status, 'draft');
  assert.equal(dashboard.widgets.length, 2);
  await run('.اعتماد لوحة المتابعة اليومية ' + dashboard.id);
  await run('.تفعيل لوحة المتابعة اليومية ' + dashboard.id);
  await run('.حذف لوحة المتابعة اليومية ' + dashboard.id);
  assert.equal(getUser(user).sonProductivity.dashboards.length, 0);
  assert.equal(getUser(user).sonProductivity.activeDashboardId, undefined);
  assert.ok(productivity);
});
