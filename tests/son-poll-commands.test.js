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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-poll-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { SON_POLL_COMMANDS, sonPollCommand } = await import('../whatsapp-bot/commands/group/sonPollCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 25 poll commands are active and match the canonical catalog', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-25');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 25);
  assert.deepEqual(new Set(catalog.commands), new Set(SON_POLL_COMMANDS));
  for (const command of SON_POLL_COMMANDS) assert.ok(generalSource.includes(command), command + ' must be registered');
  assert.match(generalSource, /\.\.\.SON_POLL_COMMANDS/);
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('poll commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonPollCommand \} from '\.\.\/commands\/group\/sonPollCommands\.js'/);
  assert.match(handler, /sonPollCommand\(sock, m, text\)/);
});

test('group polls support creation, voting, vote locks, and extension by hours', async () => {
  const group = '120363000000000000@g.us';
  const owner = '201111111111@s.whatsapp.net';
  const voter = '201222222222@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonPollCommand(sock, message(owner), '.استطلاع جديد أفضل وقت للمذاكرة | الصباح | المساء');
  let poll = getDB().groups[group].sonPolls[0];
  assert.equal(poll.title, 'أفضل وقت للمذاكرة');
  assert.equal(poll.options.length, 2);
  assert.equal(poll.status, 'open');

  await sonPollCommand(sock, message(voter), '.تصويت ' + poll.id + ' | 2');
  poll = getDB().groups[group].sonPolls[0];
  assert.equal(poll.votes[voter], 1);
  assert.deepEqual(poll.options[1].votes, [voter]);

  await sonPollCommand(sock, message(owner), '.منع تغيير التصويت ' + poll.id);
  await sonPollCommand(sock, message(voter), '.تصويت ' + poll.id + ' | 1');
  poll = getDB().groups[group].sonPolls[0];
  assert.equal(poll.votes[voter], 1);
  assert.equal(poll.allowChange, false);

  await sonPollCommand(sock, message(owner), '.تمديد استطلاع ' + poll.id + ' | 24');
  poll = getDB().groups[group].sonPolls[0];
  assert.ok(poll.endsAt > Date.now());
  assert.equal(sent.length, 5);
});


test('poll votes stay unique when the same phone uses different WhatsApp JID aliases', async () => {
  const group = '120363000000000000@g.us';
  const owner = '201333333333@s.whatsapp.net';
  const voter = '201444444444@s.whatsapp.net';
  const voterAlias = '201444444444@c.us';
  const sock = { sendMessage: async () => {} };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonPollCommand(sock, message(owner), '.استطلاع جديد اختبار aliases | أول | ثاني');
  const poll = getDB().groups[group].sonPolls.at(-1);
  await sonPollCommand(sock, message(voter), '.تصويت ' + poll.id + ' | 1');
  await sonPollCommand(sock, message(voterAlias), '.تصويت ' + poll.id + ' | ۲');

  const stored = getDB().groups[group].sonPolls.find(item => item.id === poll.id);
  assert.equal(Object.keys(stored.votes).length, 1);
  assert.equal(stored.votes[voterAlias], 1);
  assert.deepEqual(stored.options[0].votes, []);
  assert.deepEqual(stored.options[1].votes, [voterAlias]);
});
