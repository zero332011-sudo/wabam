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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-announcement-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_ANNOUNCEMENT_COMMANDS, sonAnnouncementCommand } =
  await import('../whatsapp-bot/commands/group/sonAnnouncementCommands.js');
const { dispatchDueScheduleItems } =
  await import('../whatsapp-bot/commands/scheduler/sonScheduleCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 26 announcement and discussion commands are registered within the canonical section', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-26');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 50);
  for (const command of SON_ANNOUNCEMENT_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 26');
    assert.ok(generalSource.includes(command), command + ' must be registered');
  }
  assert.equal(SON_ANNOUNCEMENT_COMMANDS.length, 25);
  assert.match(generalSource, /\.\.\.SON_ANNOUNCEMENT_COMMANDS/);
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('announcement and discussion commands are routed through the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonAnnouncementCommand \} from '\.\.\/commands\/group\/sonAnnouncementCommands\.js'/);
  assert.match(handler, /sonAnnouncementCommand\(sock, m, text\)/);
});

test('announcements schedule through the persistent scheduler and group settings update correctly', async () => {
  const group = '120363000000000000@g.us';
  const owner = '201111111111@s.whatsapp.net';
  const instanceId = '201000000000@s.whatsapp.net';
  process.env.INSTANCE_NUMBER = instanceId;
  const sent = [];
  const sock = {
    user: { id: instanceId },
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ participants: [{ id: owner, admin: 'admin' }] })
  };
  const message = { key: { remoteJid: group, participant: owner } };

  await sonAnnouncementCommand(sock, message, '.إعلان جديد اجتماع المجموعة | الاجتماع يوم الجمعة');
  let groupData = getDB().groups[group];
  const announcement = groupData.sonAnnouncements[0];
  assert.equal(announcement.status, 'draft');

  const due = new Date(Date.now() + 60_000).toISOString();
  await sonAnnouncementCommand(sock, message, '.جدولة إعلان ' + announcement.id + ' | ' + due);
  let db = getDB();
  const scheduled = db.users[owner].schedule.scheduledMessages[0];
  assert.equal(announcement.id, scheduled.announcementId);
  scheduled.dueAt = Date.now() - 1000;
  saveDB(db);
  await dispatchDueScheduleItems(sock, Date.now() + 1000);
  db = getDB();
  assert.equal(db.groups[group].sonAnnouncements[0].status, 'published');
  assert.ok(db.groups[group].sonAnnouncements[0].publishedAt);

  await sonAnnouncementCommand(sock, message, '.رسالة للأعضاء الجدد أهلاً {name} في {group}');
  assert.equal(getDB().groups[group].welcomeMessage, 'أهلاً {name} في {group}');

  await sonAnnouncementCommand(sock, message, '.موضوع نقاش تنظيم الفعاليات | شاركوا اقتراحاتكم');
  assert.equal(getDB().groups[group].sonTopics[0].status, 'open');

  db = getDB();
  db.groups[group].sonPinnedAnnouncement = announcement.id;
  saveDB(db);
  await sonAnnouncementCommand(sock, message, '.إلغاء إعلان مثبت');
  assert.equal(getDB().groups[group].sonPinnedAnnouncement, null);
  assert.ok(sent.length >= 5);
});
