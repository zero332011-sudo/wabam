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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-membership-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { SON_MEMBERSHIP_COMMANDS, sonMembershipCommand } =
  await import('../whatsapp-bot/commands/group/sonMembershipCommands.js');
const { hasSonPermission } = await import('../whatsapp-bot/utils/sonPermissions.js');
const { sonPollCommand } = await import('../whatsapp-bot/commands/group/sonPollCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 27 membership and role commands are registered', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-27');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 50);
  for (const command of SON_MEMBERSHIP_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 27');
    assert.ok(generalSource.includes(command), command + ' must be registered');
  }
  assert.equal(SON_MEMBERSHIP_COMMANDS.length, 25);
  assert.match(generalSource, /\.\.\.SON_MEMBERSHIP_COMMANDS/);
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('membership and role commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonMembershipCommand \} from '\.\.\/commands\/group\/sonMembershipCommands\.js'/);
  assert.match(handler, /sonMembershipCommand\(sock, m, text\)/);
});

test('invites, membership suspension, roles, and feature permissions work together', async () => {
  const group = '120363000000000000@g.us';
  const admin = '201111111111@s.whatsapp.net';
  const member = '201222222222@s.whatsapp.net';
  const author = '201333333333@s.whatsapp.net';
  const sent = [];
  const sock = {
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ participants: [{ id: admin, admin: 'admin' }] })
  };
  const message = (sender, target) => ({
    key: { remoteJid: group, participant: sender },
    message: target ? { extendedTextMessage: { contextInfo: { mentionedJid: [target] } } } : {}
  });

  await sonMembershipCommand(sock, message(admin, member), '.دعوة عضو');
  let invite = getDB().groups[group].sonMembershipInvites[0];
  assert.equal(invite.jid, member);
  await sonMembershipCommand(sock, message(member), '.قبول عضو ' + invite.id);
  let membership = getDB().groups[group].sonMembershipRecords.find(item => item.jid === member);
  assert.equal(membership.status, 'active');

  await sonMembershipCommand(sock, message(admin, member), '.تجديد عضوية ' + member + ' | 30');
  membership = getDB().groups[group].sonMembershipRecords.find(item => item.jid === member);
  assert.ok(membership.expiresAt > Date.now());

  await sonMembershipCommand(sock, message(admin, member), '.تعليق عضوية | مخالفة قواعد المجموعة');
  assert.equal(getDB().groups[group].sonMembershipRecords.find(item => item.jid === member).status, 'suspended');
  await sonMembershipCommand(sock, message(admin, member), '.رفع إيقاف عضو');
  assert.equal(getDB().groups[group].sonMembershipRecords.find(item => item.jid === member).status, 'active');

  await sonMembershipCommand(sock, message(admin), '.إنشاء دور مشرف التصويت | poll.manage');
  let role = getDB().groups[group].sonRoles[0];
  await sonMembershipCommand(sock, message(admin, member), '.إضافة عضو لدور ' + role.id);
  assert.equal(hasSonPermission(getDB(), group, member, 'poll.manage'), true);

  await sonPollCommand(sock, message(author), '.استطلاع جديد سؤال تجريبي | نعم | لا');
  const poll = getDB().groups[group].sonPolls[0];
  await sonPollCommand(sock, message(member), '.إغلاق التصويت ' + poll.id);
  assert.equal(getDB().groups[group].sonPolls[0].status, 'closed');
  assert.ok(sent.length >= 8);
});
