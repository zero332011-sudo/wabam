import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-world-time-'));
process.env.DB_FILE = path.join(tempRoot, 'database.json');

const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const {
  getLocalClock,
  getUserTimeZone,
  getWorldTimeIndexSummary,
  searchWorldTimeLocations,
  worldTimeCommand
} = await import('../whatsapp-bot/commands/prayer/worldTime.js');

function makeSocket() {
  const lists = [];
  const messages = [];
  return {
    lists,
    messages,
    user: { id: 'timezone-test-bot@s.whatsapp.net' },
    relayMessage: async (_jid, message) => { lists.push(message.listMessage); },
    sendMessage: async (...args) => { messages.push(args); }
  };
}

function message(group, sender) {
  return { key: { remoteJid: group, participant: sender } };
}

test('IANA index spans countries and supports Arabic country names, ISO codes, and zones across regions', () => {
  const summary = getWorldTimeIndexSummary();
  assert.ok(summary.countries >= 200, `Expected broad country coverage, got ${summary.countries}`);
  assert.ok(summary.timezones >= 400, `Expected hundreds of IANA zones, got ${summary.timezones}`);

  assert.ok(searchWorldTimeLocations('JP').some(location => location.timezone === 'Asia/Tokyo'));
  assert.ok(searchWorldTimeLocations('اليابان').some(location => location.timezone === 'Asia/Tokyo'));
  assert.ok(searchWorldTimeLocations('America/New_York').some(location => location.timezone === 'America/New_York'));
  assert.ok(searchWorldTimeLocations('India').some(location => location.timezone === 'Asia/Kolkata'));
  assert.ok(searchWorldTimeLocations('Australia').some(location => location.timezone.startsWith('Australia/')));
  assert.ok(searchWorldTimeLocations('Auckland').some(location => location.timezone === 'Pacific/Auckland'));
});

test('global search lists stay compact and choosing a result updates only the matching sender session', async () => {
  const db = getDB();
  db.users = {};
  db.groups = {};
  db.timezoneSessions = {};
  saveDB(db);

  const sock = makeSocket();
  const group = 'timezone-test@g.us';
  const alice = '201555000001@s.whatsapp.net';
  const bob = '201555000002@s.whatsapp.net';
  const run = (sender, text) => worldTimeCommand(sock, message(group, sender), text);

  await run(alice, '.توقيت');
  assert.ok(sock.lists.at(-1).sections[0].rows.length <= 10);
  await run(bob, '.توقيت');
  await run(alice, 'worldtime:world');
  await run(bob, 'worldtime:world');
  assert.equal(getDB().timezoneSessions[alice + ':' + group].step, 'world-search');
  assert.equal(getDB().timezoneSessions[bob + ':' + group].step, 'world-search');

  await run(alice, 'JP');
  const japanList = sock.lists.at(-1);
  assert.ok(japanList.sections[0].rows.length <= 10);
  const tokyoRow = japanList.sections[0].rows.find(row => row.rowId.startsWith('worldtime:zone:'));
  assert.ok(tokyoRow, 'search should expose a selectable Japan timezone');

  await run(bob, 'America/New_York');
  const newYorkList = sock.lists.at(-1);
  const newYorkRow = newYorkList.sections[0].rows.find(row => row.rowId.startsWith('worldtime:zone:'));
  assert.ok(newYorkRow, 'search should expose a selectable New York timezone');

  await run(alice, tokyoRow.rowId);
  await run(bob, newYorkRow.rowId);
  const users = getDB().users;
  assert.equal(users[alice].timezone, 'Asia/Tokyo');
  assert.equal(users[bob].timezone, 'America/New_York');
  assert.equal(getDB().timezoneSessions[alice + ':' + group], undefined);
  assert.equal(getDB().timezoneSessions[bob + ':' + group], undefined);
  assert.equal(getUserTimeZone(users[alice]).timezone, 'Asia/Tokyo');
  assert.equal(getUserTimeZone(users[bob]).timezone, 'America/New_York');
});

test('Intl formats local time for selected zones and invalid zones fall back safely', () => {
  const instant = new Date('2026-01-01T12:00:00.000Z');
  assert.equal(getLocalClock('Asia/Tokyo', instant), new Intl.DateTimeFormat('ar-EG', {
    timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hour12: true
  }).format(instant));
  assert.equal(typeof getLocalClock('Not/A_Zone', instant), 'string');
});
