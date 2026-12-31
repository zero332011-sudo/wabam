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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-user-preferences-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, getUser, saveDB } = await import('../whatsapp-bot/database/db.js');
const {
  SON_USER_PREFERENCE_COMMANDS, sonUserPreferenceCommand,
  shouldSendSonNotification, isSonMentionAllowed
} = await import('../whatsapp-bot/commands/users/sonUserPreferenceCommands.js');
const { buildGroupReportText } = await import('../whatsapp-bot/commands/stats/sonReportCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 31 user preference commands are registered in the canonical catalogue', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-31');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_USER_PREFERENCE_COMMANDS.length, 25);
  for (const command of SON_USER_PREFERENCE_COMMANDS) {
    assert.ok(section.commands.includes(command), command + ' must be in section 31');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('user preference commands are connected to the main dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonUserPreferenceCommand \} from '\.\.\/commands\/users\/sonUserPreferenceCommands\.js'/);
  assert.match(handler, /sonUserPreferenceCommand\(sock, m, text\)/);
});

test('timezone, display, notification, privacy, language, and response preferences are persisted', async () => {
  const user = '201111111111@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload); } };
  const message = { key: { remoteJid: user } };
  const run = text => sonUserPreferenceCommand(sock, message, text);

  await run('.تغيير الاسم الظاهر SON User');
  await run('.تغيير المنطقة الزمنية Africa/Cairo');
  await run('.تنسيق الوقت 12');
  await run('.تنسيق التاريخ iso');
  await run('.إشعارات إيقاف');
  assert.equal(shouldSendSonNotification(getDB(), user), false);
  await run('.إشعارات تشغيل');
  assert.equal(shouldSendSonNotification(getDB(), user), true);
  await run('.كتم الإشعارات');
  assert.equal(shouldSendSonNotification(getDB(), user), false);
  await run('.تفعيل الإشعارات');
  await run('.من يمكنه مراسلتي لا أحد');
  assert.equal(shouldSendSonNotification(getDB(), user), false);
  await run('.من يمكنه مراسلتي الجميع');
  assert.equal(shouldSendSonNotification(getDB(), user), true);
  await run('.منع المنشن');
  assert.equal(isSonMentionAllowed(getDB(), user), false);
  await run('.السماح بالمنشن');
  assert.equal(isSonMentionAllowed(getDB(), user), true);
  await run('.لغة الردود English');
  await run('.حجم الخط كبير');
  await run('.وضع مختصر');

  const prefs = getUser(user).sonPreferences;
  assert.equal(prefs.displayName, 'SON User');
  assert.equal(prefs.timezone, 'Africa/Cairo');
  assert.equal(prefs.timeFormat, '12h');
  assert.equal(prefs.dateFormat, 'iso');
  assert.equal(prefs.replyLanguage, 'en');
  assert.equal(prefs.fontSize, 'large');
  assert.equal(prefs.responseMode, 'short');

  await run('.إعداداتي');
  assert.match(sent.at(-1).text, /SON User/);
  await run('.إعدادات الخصوصية');
  assert.match(sent.at(-1).text, /إعدادات الخصوصية/);
  await run('.إعدادات الإشعارات');
  assert.match(sent.at(-1).text, /إعدادات الإشعارات/);
});

test('preference backup can be exported, restored, reset, and audited', async () => {
  const user = '201222222222@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload); } };
  const message = { key: { remoteJid: user } };
  const run = text => sonUserPreferenceCommand(sock, message, text);

  await run('.تغيير الاسم الظاهر Backup Name');
  await run('.لغة الردود English');
  await run('.نسخة إعداداتي');
  const backup = JSON.parse(sent.at(-1).document.toString('utf8'));
  assert.equal(backup.preferences.displayName, 'Backup Name');

  await run('.تغيير الاسم الظاهر Temporary Name');
  await run('.استعادة إعداداتي ' + JSON.stringify(backup));
  assert.equal(getUser(user).sonPreferences.displayName, 'Backup Name');
  assert.equal(getUser(user).sonPreferences.replyLanguage, 'en');

  await run('.سجل تغييرات إعداداتي');
  assert.match(sent.at(-1).text, /displayName|replyLanguage|all/);

  await run('.إعادة ضبط التفضيلات');
  assert.equal(getUser(user).sonPreferences.displayName, '');
  assert.equal(getUser(user).sonPreferences.replyLanguage, 'ar');
});

test('mention preference is respected by group activity reports', () => {
  const group = '120363000000000030@g.us';
  const member = '201333333333@s.whatsapp.net';
  const db = getDB();
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.TIMEZONE || 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const key = today.replaceAll('/', '-');
  db.messageStats[group] = { daily: { [key]: { total: 3 } }, members: { [member]: 3 } };
  getUser(member).sonPreferences = { allowMentions: false };
  saveDB(db);

  const report = buildGroupReportText(db, group, 1);
  assert.match(report, /عضو لا يرغب بالمنشن/);
  assert.equal(report.includes('@201333333333'), false);
});
