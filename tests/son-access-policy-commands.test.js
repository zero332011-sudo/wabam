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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-access-policy-test-'));
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB } = await import('../whatsapp-bot/database/db.js');
const { SON_ACCESS_POLICY_COMMANDS, sonAccessPolicyCommand } =
  await import('../whatsapp-bot/commands/community/sonAccessPolicyCommands.js');
const { sonMembershipCommand, hasSonMembershipPermission } =
  await import('../whatsapp-bot/commands/community/sonMembershipCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('section 27 access policy commands are registered in the canonical catalogue', () => {
  const catalog = SON_COMMAND_CATALOG.find(section => section.id === 'section-27');
  assert.ok(catalog);
  assert.equal(catalog.commands.length, 50);
  assert.equal(SON_ACCESS_POLICY_COMMANDS.length, 25);
  for (const command of SON_ACCESS_POLICY_COMMANDS) {
    assert.ok(catalog.commands.includes(command), command + ' must belong to section 27');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('access policy commands are connected to the central dispatcher', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonAccessPolicyCommand \} from '\.\.\/commands\/community\/sonAccessPolicyCommands\.js'/);
  assert.match(handler, /sonAccessPolicyCommand\(sock, m, text\)/);
});

test('approval and activation control the real SON permission resolver', async () => {
  const group = '120363000000000010@g.us';
  const admin = '201111111111@s.whatsapp.net';
  const member = '201222222222@s.whatsapp.net';
  const participants = [{ id: admin, admin: 'admin' }, { id: member, admin: null }];
  const sock = {
    sendMessage: async () => {},
    groupMetadata: async () => ({ participants })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });
  const permission = 'نشر الإعلانات';

  await sonMembershipCommand(sock, message(admin), '.منح صلاحية 201222222222 | ' + permission);
  let db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), true);

  await sonAccessPolicyCommand(sock, message(member),
    '.إنشاء الوصول والصلاحيات سياسة النشر | ' + permission + ' | تنظم صلاحية نشر الإعلانات');
  let policy = getDB().groups[group].sonMembership.policies[0];
  assert.equal(policy.status, 'draft');
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), false);

  await sonAccessPolicyCommand(sock, message(admin), '.اعتماد الوصول والصلاحيات ' + policy.id);
  await sonAccessPolicyCommand(sock, message(admin), '.تفعيل الوصول والصلاحيات ' + policy.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), true);

  await sonAccessPolicyCommand(sock, message(admin), '.تعطيل الوصول والصلاحيات ' + policy.id);
  await sonAccessPolicyCommand(sock, message(admin), '.تعطيل الوصول والصلاحيات ' + policy.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), false);
  assert.equal(db.groups[group].sonMembership.policies[0].disabledFromStatus, 'active');

  await sonAccessPolicyCommand(sock, message(admin), '.تفعيل الوصول والصلاحيات ' + policy.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), true);

  await sonAccessPolicyCommand(sock, message(admin),
    '.نسخ الوصول والصلاحيات ' + policy.id + ' | سياسة نسخة | صلاحية النسخة | وصف النسخة');
  db = getDB();
  const copy = db.groups[group].sonMembership.policies.find(value => value.permission === 'صلاحية النسخة');
  assert.ok(copy);
  assert.equal(copy.status, 'draft');
  assert.equal(hasSonMembershipPermission(db, group, member, 'صلاحية النسخة'), false);

  await sonAccessPolicyCommand(sock, message(admin), '.أرشفة الوصول والصلاحيات ' + policy.id);
  db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), false);
});

test('deleting an access policy also removes its direct and role grants', async () => {
  const group = '120363000000000011@g.us';
  const admin = '201333333333@s.whatsapp.net';
  const member = '201444444444@s.whatsapp.net';
  const participants = [{ id: admin, admin: 'admin' }, { id: member, admin: null }];
  const sock = {
    sendMessage: async () => {},
    groupMetadata: async () => ({ participants })
  };
  const message = sender => ({ key: { remoteJid: group, participant: sender } });
  const permission = 'إدارة الملفات';

  await sonMembershipCommand(sock, message(admin), '.منح صلاحية 201444444444 | ' + permission);
  await sonMembershipCommand(sock, message(admin), '.إنشاء دور مدير ملفات | ' + permission);
  const role = getDB().groups[group].sonMembership.roles[0];
  await sonMembershipCommand(sock, message(admin), '.إضافة عضو لدور 201444444444 | ' + role.id);
  await sonAccessPolicyCommand(sock, message(admin),
    '.إنشاء الوصول والصلاحيات سياسة الملفات | ' + permission + ' | سياسة إدارة الملفات');
  const policy = getDB().groups[group].sonMembership.policies[0];

  await sonAccessPolicyCommand(sock, message(admin), '.حذف الوصول والصلاحيات ' + policy.id);
  const db = getDB();
  assert.equal(hasSonMembershipPermission(db, group, member, permission), false);
  assert.deepEqual(db.groups[group].sonMembership.directPermissions[member], []);
  assert.deepEqual(db.groups[group].sonMembership.roles[0].permissions, []);
});
