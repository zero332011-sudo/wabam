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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-membership-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_MEMBERSHIP_COMMANDS, sonMembershipCommand, hasSonMembershipPermission } =
  await import('../whatsapp-bot/commands/community/sonMembershipCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 27 membership and role commands are registered in the canonical catalogue', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-27');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 50);
  assert.equal(SON_MEMBERSHIP_COMMANDS.length, 25);
  for (const command of SON_MEMBERSHIP_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 27');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('membership and role commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  const implementation = read('whatsapp-bot/commands/community/sonMembershipCommands.js');
  assert.match(handler, /import \{ sonMembershipCommand \} from '\.\.\/commands\/community\/sonMembershipCommands\.js'/);
  assert.match(handler, /sonMembershipCommand\(sock, m, text\)/);
  assert.match(implementation, /export function hasSonMembershipPermission/);
});

test('group invitations can be accepted by the invited participant only', async () => {
  const group = '120363000000000000@g.us';
  const admin = '201111111111@s.whatsapp.net';
  const invited = '201222222222@s.whatsapp.net';
  const other = '201333333333@s.whatsapp.net';
  const participants = [
    { id: admin, admin: 'admin' },
    { id: invited, admin: null },
    { id: other, admin: null }
  ];
  const sent = [];
  const sock = {
    sendMessage: async (jid, payload) => { sent.push({ jid, payload }); },
    groupMetadata: async () => ({ participants })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonMembershipCommand(sock, message(admin), '.دعوة عضو 201222222222');
  const data = getDB().groups[group].sonMembership;
  assert.equal(data.invites.length, 1);
  assert.equal(data.invites[0].targetJid, invited);

  await sonMembershipCommand(sock, message(other), '.قبول عضو');
  assert.equal(data.invites[0].status, 'pending');

  await sonMembershipCommand(sock, message(invited), '.قبول عضو');
  assert.equal(data.invites[0].status, 'accepted');
  assert.equal(data.members.find(item => item.jid === invited).status, 'active');
  assert.ok(sent.some(item => /تم قبول الدعوة/.test(item.payload.text)));
});

test('membership suspension, restoration, and expiry are tracked', async () => {
  const group = '120363000000000001@g.us';
  const admin = '201444444444@s.whatsapp.net';
  const member = '201555555555@s.whatsapp.net';
  const participants = [{ id: admin, admin: 'admin' }, { id: member, admin: null }];
  const sock = {
    sendMessage: async () => {},
    groupMetadata: async () => ({ participants })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonMembershipCommand(sock, message(admin), '.تعليق عضوية 201555555555 | 7 | مخالفة');
  let record = getDB().groups[group].sonMembership.members[0];
  assert.equal(record.status, 'suspended');
  assert.equal(record.reason, 'مخالفة');
  assert.ok(record.suspendedUntil > Date.now());

  await sonMembershipCommand(sock, message(admin), '.رفع إيقاف عضو 201555555555');
  record = getDB().groups[group].sonMembership.members[0];
  assert.equal(record.status, 'active');
  assert.equal(record.suspendedUntil, null);

  await sonMembershipCommand(sock, message(admin), '.تجديد عضوية 201555555555 | 30');
  record = getDB().groups[group].sonMembership.members[0];
  assert.ok(record.expiresAt > Date.now());
});

test('custom permissions and roles are granted, resolved, and revoked consistently', async () => {
  const group = '120363000000000002@g.us';
  const admin = '201666666666@s.whatsapp.net';
  const member = '201777777777@s.whatsapp.net';
  const participants = [{ id: admin, admin: 'admin' }, { id: member, admin: null }];
  const sock = {
    sendMessage: async () => {},
    groupMetadata: async () => ({ participants })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });

  await sonMembershipCommand(sock, message(admin), '.إنشاء دور محرر | نشر، تعديل');
  let db = getDB();
  const role = db.groups[group].sonMembership.roles[0];
  await sonMembershipCommand(sock, message(admin), '.إضافة عضو لدور 201777777777 | ' + role.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'نشر'), true);

  await sonMembershipCommand(sock, message(admin), '.إزالة عضو من دور 201777777777 | ' + role.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'نشر'), false);

  await sonMembershipCommand(sock, message(admin), '.منح صلاحية 201777777777 | إدارة المحتوى');
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'إدارة المحتوى'), true);

  await sonMembershipCommand(sock, message(admin), '.تعليق عضوية 201777777777 | 7 | اختبار الإيقاف');
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'إدارة المحتوى'), false);

  await sonMembershipCommand(sock, message(admin), '.رفع إيقاف عضو 201777777777');
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'إدارة المحتوى'), true);

  await sonMembershipCommand(sock, message(admin), '.سحب صلاحية 201777777777 | إدارة المحتوى');
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, 'إدارة المحتوى'), false);
});
