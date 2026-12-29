import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { extendPairingCooldown, getPairingCooldownRemaining, pairingGuardPath, PAIRING_COOLDOWN_MS } from '../src/utils/pairing-attempt-guard.js';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-safety-'));
process.env.DB_FILE = path.join(tempRoot, 'test-database.json');
process.env.DEVELOPER_NUMBER = '01000000001';
process.env.DEVELOPER_ID = '100000000000001';
process.env.OWNER_NUMBER = '01000000002';
process.env.OWNER_JID = '';

const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { addWarning, isMuted, removeMute } = await import('../whatsapp-bot/commands/security/warnings.js');
const { isBotManager, hasRankPermission } = await import('../whatsapp-bot/utils/permissions.js');
const { worldTimeCommand } = await import('../whatsapp-bot/commands/prayer/worldTime.js');
const { groupFeaturesCommand } = await import('../whatsapp-bot/commands/group/groupFeatures.js');
const { communityGroupsAreDistinct, conflictsWithOtherCommunityRole } = await import('../whatsapp-bot/utils/communityGroups.js');
const { configureWhatsApp, resetAllWhatsAppSessions, resendPairingCode, startWhatsApp } = await import('../src/process-manager.js');

test('the same WhatsApp group cannot be configured as both community groups', () => {
  const db = { communityGroups: { primary: { id: 'primary@g.us' }, welcome: { id: 'primary@g.us' } } };
  assert.equal(communityGroupsAreDistinct(db), false);
  assert.equal(conflictsWithOtherCommunityRole(db, 'primary', 'primary@g.us'), true);
  db.communityGroups.welcome.id = 'welcome@g.us';
  assert.equal(communityGroupsAreDistinct(db), true);
  assert.equal(conflictsWithOtherCommunityRole(db, 'primary', 'primary@g.us'), false);
});

test('session reset removes authentication but preserves each account database', async () => {
  const dataDir = path.join(tempRoot, 'process-manager-data');
  const whatsappDir = path.join(dataDir, 'whatsapp');
  const numbers = ['201000000111', '201000000222'];
  fs.mkdirSync(whatsappDir, { recursive: true });
  const traversalSentinel = path.join(tempRoot, 'outside', 'auth_info_baileys', 'keep.txt');
  fs.mkdirSync(path.dirname(traversalSentinel), { recursive: true });
  fs.writeFileSync(traversalSentinel, 'must remain');
  fs.writeFileSync(path.join(whatsappDir, 'instances.json'), JSON.stringify({
    primaryNumber: numbers[0], instances: { ...Object.fromEntries(numbers.map(number => [number, {}])), '../../../outside': {} }
  }));
  for (const number of numbers) {
    const instanceDir = path.join(whatsappDir, 'instances', number);
    fs.mkdirSync(path.join(instanceDir, 'database'), { recursive: true });
    fs.mkdirSync(path.join(instanceDir, 'auth_info_baileys'), { recursive: true });
    fs.mkdirSync(path.join(instanceDir, 'auth_info_baileys.backup-before-baileys7'), { recursive: true });
    fs.writeFileSync(path.join(instanceDir, 'database', 'data.json'), JSON.stringify({ account: number }));
    fs.writeFileSync(path.join(instanceDir, 'auth_info_baileys', 'creds.json'), '{}');
    fs.writeFileSync(path.join(instanceDir, 'auth_info_baileys.backup-before-baileys7', 'creds.json'), '{}');
  }
  const config = { dataDir };
  configureWhatsApp(config);

  const count = await resetAllWhatsAppSessions(config);
  assert.equal(count, 2);
  for (const number of numbers) {
    const instanceDir = path.join(whatsappDir, 'instances', number);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(instanceDir, 'database', 'data.json'), 'utf8')), { account: number });
    assert.equal(fs.existsSync(path.join(instanceDir, 'auth_info_baileys')), false);
    assert.equal(fs.existsSync(path.join(instanceDir, 'auth_info_baileys.backup-before-baileys7')), false);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(whatsappDir, 'instances.json'), 'utf8')).instances, {});
  assert.equal(fs.readFileSync(traversalSentinel, 'utf8'), 'must remain');
});

test('warnings and mutes are isolated to the group where they were created', () => {
  const db = getDB();
  db.users = {};
  db.groups = {};
  db.muted = {};
  saveDB(db);

  const member = '201555123456@s.whatsapp.net';
  addWarning('group-a@g.us', member);
  addWarning('group-a@g.us', member);
  addWarning('group-b@g.us', member);
  assert.equal(isMuted(member, 'group-a@g.us'), false);
  assert.equal(isMuted(member, 'group-b@g.us'), false);

  assert.equal(addWarning('group-a@g.us', member).muted, true);
  assert.equal(isMuted(member, 'group-a@g.us'), true);
  assert.equal(isMuted(member, 'group-b@g.us'), false);

  addWarning('group-b@g.us', member);
  assert.equal(isMuted(member, 'group-b@g.us'), false);
  assert.equal(addWarning('group-b@g.us', member).muted, true);
  assert.equal(isMuted(member, 'group-a@g.us'), true);
  assert.equal(isMuted(member, 'group-b@g.us'), true);

  removeMute(member, 'group-a@g.us');
  assert.equal(isMuted(member, 'group-a@g.us'), false);
  assert.equal(isMuted(member, 'group-b@g.us'), true);
});

test('a high XP rank does not grant bot-manager permissions', () => {
  const db = getDB();
  const member = '201555999999@s.whatsapp.net';
  db.users[member] = { jid: member, rank: 50 };
  saveDB(db);
  assert.equal(hasRankPermission(member), true);
  assert.equal(isBotManager(member), false);
});

test('an unrelated command passes through an active timezone picker', async () => {
  const db = getDB();
  const sender = '201555777777@s.whatsapp.net';
  const group = '12345@g.us';
  const key = sender + ':' + group;
  db.timezoneSessions = { [key]: { step: 'region', updatedAt: Date.now() } };
  saveDB(db);
  const sock = { sendMessage: async () => { throw new Error('unrelated command was consumed'); } };
  const message = { key: { remoteJid: group, participant: sender } };

  assert.equal(await worldTimeCommand(sock, message, '.اداره'), false);
  assert.ok(getDB().timezoneSessions[key]);
});

test('room ownership cannot be claimed by rejoining with a known peer ID only', async () => {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const dataDir = path.join(tempRoot, 'game-server-data');
  const serverPath = path.resolve('games-app/server.js');
  const child = spawn(process.execPath, [serverPath], {
    cwd: path.resolve('.'),
    env: { ...process.env, PORT: String(port), WABAM_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const baseUrl = 'http://127.0.0.1:' + port;

  try {
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      if (child.exitCode !== null) throw new Error('Game server exited early: ' + output);
      try {
        const response = await fetch(baseUrl + '/health');
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true, 'game server should become healthy');

    const createResponse = await fetch(baseUrl + '/api/rooms/create', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ peerId: 'owner-peer-123456', name: 'مالك الغرفة', game: 'chess' })
    });
    const created = await createResponse.json();
    assert.equal(createResponse.status, 201);

    const join = async token => fetch(baseUrl + '/api/rooms/' + created.room.code + '/join', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ peerId: 'owner-peer-123456', name: 'متطفل', ...(token ? { token } : {}) })
    });
    assert.equal((await join()).status, 403);

    const authorized = await join(created.memberToken);
    assert.equal(authorized.status, 200);
    const renewed = await authorized.json();
    assert.equal(renewed.memberToken, created.memberToken);
    assert.equal((await join(created.memberToken)).status, 200);
  } finally {
    if (child.exitCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGTERM');
      await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2_000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
});

test('pairing cooldown persists across restarts and is isolated by WhatsApp number', async () => {
  const dataRoot = path.join(tempRoot, 'pairing-guard-data');
  const now = 1_000_000;
  const firstNumber = pairingGuardPath(dataRoot, '201555123456');
  const secondNumber = pairingGuardPath(dataRoot, '201555654321');

  assert.equal(await getPairingCooldownRemaining(firstNumber, now), 0);
  const nextAllowedAt = await extendPairingCooldown(firstNumber, PAIRING_COOLDOWN_MS, now, 'test');
  assert.equal(nextAllowedAt, now + PAIRING_COOLDOWN_MS);
  assert.equal(await getPairingCooldownRemaining(firstNumber, now), PAIRING_COOLDOWN_MS);
  const helperUrl = new URL('../src/utils/pairing-attempt-guard.js', import.meta.url).href;
  const freshProcessRead = execFileSync(process.execPath, [
    '--input-type=module', '-e',
    `import { getPairingCooldownRemaining } from ${JSON.stringify(helperUrl)}; console.log(await getPairingCooldownRemaining(process.argv[1], Number(process.argv[2])));`,
    firstNumber, String(now)
  ], { encoding: 'utf8' });
  const freshProcessRemaining = freshProcessRead.replace(/\x1B\[[0-9;]*m/g, '').trim();
  assert.equal(Number(freshProcessRemaining), PAIRING_COOLDOWN_MS, `Fresh process output: ${JSON.stringify(freshProcessRead)}`);
  assert.equal(await getPairingCooldownRemaining(firstNumber, now + PAIRING_COOLDOWN_MS), 0);
  assert.equal(await getPairingCooldownRemaining(secondNumber, now), 0);

  await extendPairingCooldown(firstNumber, 60_000, now + 1_000, 'shorter-retry');
  assert.equal(await getPairingCooldownRemaining(firstNumber, now + 1_000), PAIRING_COOLDOWN_MS - 1_000);
  assert.throws(() => pairingGuardPath(dataRoot, '../../../outside'), /Invalid WhatsApp number/);
});

test('WhatsApp start and resend routes cannot bypass a saved pairing cooldown', async () => {
  const dataDir = path.join(tempRoot, 'pairing-manager-data');
  const whatsappDir = path.join(dataDir, 'whatsapp');
  const number = '201555111222';
  fs.mkdirSync(whatsappDir, { recursive: true });
  fs.writeFileSync(path.join(whatsappDir, 'instances.json'), JSON.stringify({
    primaryNumber: number,
    instances: { [number]: {} }
  }));
  const config = { dataDir };
  configureWhatsApp(config);
  await extendPairingCooldown(pairingGuardPath(whatsappDir, number), PAIRING_COOLDOWN_MS, Date.now(), 'manager-test');

  await assert.rejects(() => startWhatsApp(number, null, config), /طلب رمز الربط لهذا الرقم مؤقتًا/);
  await assert.rejects(() => resendPairingCode(number, config), /طلب رمز الربط لهذا الرقم مؤقتًا/);
  assert.equal(fs.existsSync(path.join(whatsappDir, 'instances', number)), false);
});

test('actual group admins can set distinct primary and reception groups', async () => {
  const db = getDB();
  db.communityGroups = {};
  db.developerJids = [];
  db.ownerJids = [];
  db.developers = [];
  saveDB(db);
  const admin = '201555111333@s.whatsapp.net';
  const messages = [];
  const sock = {
    groupMetadata: async jid => ({
      subject: jid === 'primary@g.us' ? 'Primary' : 'Reception',
      participants: [{ id: admin, admin: 'admin' }]
    }),
    groupInviteCode: async jid => 'invite-' + jid,
    sendMessage: async (...args) => messages.push(args)
  };
  const run = (jid, text) => groupFeaturesCommand(sock, {
    key: { remoteJid: jid, participant: admin }
  }, text);

  assert.equal(await run('primary@g.us', '.تحديد الأساسي'), true);
  assert.equal(await run('reception@g.us', '.تحديد الاستقبال'), true);
  assert.equal(getDB().communityGroups.primary.id, 'primary@g.us');
  assert.equal(getDB().communityGroups.welcome.id, 'reception@g.us');
  assert.equal(messages.length, 2);
});

test('ordinary members and private chats cannot set community groups', async () => {
  const db = getDB();
  db.communityGroups = {};
  db.developerJids = [];
  db.ownerJids = [];
  db.developers = [];
  saveDB(db);
  const admin = '201555111444@s.whatsapp.net';
  const member = '201555111555@s.whatsapp.net';
  const messages = [];
  let metadataCalls = 0;
  let inviteCalls = 0;
  const sock = {
    groupMetadata: async () => {
      metadataCalls++;
      return { participants: [
        { id: admin, admin: 'admin' },
        { id: member, admin: null }
      ] };
    },
    groupInviteCode: async () => { inviteCalls++; return 'must-not-be-called'; },
    sendMessage: async (...args) => messages.push(args)
  };

  assert.equal(await groupFeaturesCommand(sock, {
    key: { remoteJid: 'some-group@g.us', participant: member }
  }, '.تحديد الأساسي'), true);
  assert.match(messages[0][1].text, /مشرفي هذه المجموعة/);

  assert.equal(await groupFeaturesCommand(sock, {
    key: { remoteJid: member }
  }, '.تحديد الاستقبال'), true);
  assert.match(messages[1][1].text, /استخدم الأمر داخل الجروب/);
  assert.equal(metadataCalls, 1);
  assert.equal(inviteCalls, 0);
  assert.ok(Object.values(getDB().communityGroups || {}).every(value => !value), 'no community group may be saved');
});

test.after(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});
