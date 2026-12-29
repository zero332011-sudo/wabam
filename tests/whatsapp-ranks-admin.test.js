import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-ranks-admin-'));
process.env.DB_FILE = path.join(tempRoot, 'database.json');
process.env.DATA_DIR = tempRoot;
process.env.MEDIA_CACHE_DIR = path.join(tempRoot, 'media-cache');
process.env.PROFILE_DIR = path.join(tempRoot, 'profiles');
process.env.DEVELOPER_NUMBER = '155500000001';
process.env.DEVELOPER_ID = '999999999999';
process.env.OWNER_NUMBER = '155500000002';
process.env.OWNER_JID = '';

const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { rankCommand } = await import('../whatsapp-bot/commands/ranks/ranks.js');
const { adminCommand } = await import('../whatsapp-bot/commands/group/admin.js');
const { ranks } = await import('../whatsapp-bot/config/settings.js');

function resetDatabase() {
  const db = getDB();
  db.users = {};
  db.developers = [];
  db.ownerJids = [];
  db.developerJids = [];
  db.mediaCache = {};
  saveDB(db);
  return getDB();
}

function message(group, sender, id, content = {}) {
  return {
    key: { remoteJid: group, participant: sender, id },
    message: content
  };
}

function rankRequest(sender, target, group = 'test-group@g.us', command = '.ترقيه 42') {
  return {
    key: { remoteJid: group, participant: sender, id: 'rank-command' },
    message: { extendedTextMessage: { text: command, contextInfo: { mentionedJid: [target] } } }
  };
}

test('.رتب lists all configured ranks and splits long output and mentions into safe pages', async () => {
  const db = resetDatabase();
  const group = 'rank-list-test@g.us';
  const participants = [];
  for (let index = 0; index < 125; index++) {
    const participant = `1555001${String(index).padStart(6, '0')}@s.whatsapp.net`;
    participants.push({ id: participant });
    db.users[participant] = { jid: participant, rank: 46, xp: 0 };
  }
  saveDB(db);
  const sent = [];
  const sock = {
    groupMetadata: async () => ({ participants }),
    sendMessage: async (_jid, payload) => sent.push(payload)
  };

  assert.equal(await rankCommand(sock, message(group, participants[0].id, 'list'), '.رتب'), true);
  assert.ok(sent.length > 1, 'large rank list should be paginated');
  for (const payload of sent) {
    assert.ok(payload.text.length <= 4096, 'text remains below WhatsApp message limit');
    assert.ok(payload.mentions.length <= 100, 'mentions remain bounded per message');
  }
  const allText = sent.map(item => item.text).join('\n');
  for (let rank = 1; rank <= 50; rank++) {
    assert.ok(allText.includes(ranks[rank]), `rank ${rank} appears in the listing`);
  }
  assert.equal(sent.flatMap(item => item.mentions).length, participants.length);
});

test('.رتب in a private chat lists all ranks but reveals only the sender’s own rank', async () => {
  const db = resetDatabase();
  const sender = '155500000006@s.whatsapp.net';
  const other = '155500000007@s.whatsapp.net';
  db.users[sender] = { jid: sender, rank: 3, xp: 21 };
  db.users[other] = { jid: other, rank: 49, xp: 999 };
  saveDB(db);
  const sent = [];
  const sock = { sendMessage: async (_jid, payload) => sent.push(payload) };

  await rankCommand(sock, message(sender, sender, 'private-ranks'), '.رتب');
  const output = sent.map(item => item.text).join('\n');
  for (let rank = 1; rank <= 50; rank++) assert.ok(output.includes(ranks[rank]), `rank ${rank} remains visible in private chat`);
  assert.ok(!output.includes('155500000007'), 'another user is never mentioned or identified in private chat');
  assert.deepEqual(sent.flatMap(item => item.mentions), [sender]);
});

test('.ترقيه is scoped for group admins; privileged ranks and developer identities remain protected', async () => {
  const db = resetDatabase();
  const group = 'promotion-test@g.us';
  const admin = '155500000011@s.whatsapp.net';
  const regular = '155500000012@s.whatsapp.net';
  const target = '155500000013@s.whatsapp.net';
  const developer = '155500000014@s.whatsapp.net';
  db.users[admin] = { jid: admin, rank: 1 };
  db.users[regular] = { jid: regular, rank: 1 };
  db.users[target] = { jid: target, rank: 1 };
  db.users[developer] = { jid: developer, rank: 50 };
  db.developers = [developer];
  saveDB(db);
  const sent = [];
  const sock = {
    groupMetadata: async () => ({ participants: [
      { id: admin, admin: 'admin' }, { id: regular },
      { id: target }, { id: developer }
    ] }),
    sendMessage: async (_jid, payload) => sent.push(payload)
  };

  await rankCommand(sock, rankRequest(admin, target), '.ترقيه 42');
  assert.equal(getDB().users[target].rank, 42);

  await rankCommand(sock, rankRequest(regular, target), '.ترقيه 49');
  assert.equal(getDB().users[target].rank, 42, 'non-admin did not promote');

  await rankCommand(sock, rankRequest(admin, target, group, '.ترقيه 48'), '.ترقيه 48');
  assert.equal(getDB().users[target].rank, 42, 'group admins cannot grant ranks that carry wider permissions');

  await rankCommand(sock, rankRequest(admin, admin, group, '.ترقيه 42'), '.ترقيه 42');
  assert.equal(getDB().users[admin].rank, 1, 'a group admin cannot promote themself');

  await rankCommand(sock, rankRequest(admin, target, group, '.لقبه 49'), '.لقبه 49');
  assert.equal(getDB().users[target].rank, 42, 'ordinary group admin cannot bypass .لقبه permissions');

  await rankCommand(sock, rankRequest(developer, target, group, '.ترقيه 48'), '.ترقيه 48');
  assert.equal(getDB().users[target].rank, 48, 'developer can grant the protected rank');

  await rankCommand(sock, rankRequest(admin, developer), '.ترقيه 49');
  assert.equal(getDB().users[developer].rank, 50, 'developer rank cannot be changed');
  assert.ok(sent.some(item => item.text.includes('رتبة المطور ثابتة')));

  const directAdminMetadata = {
    groupMetadata: async () => ({ participants: [{ id: admin, admin: 'superadmin' }] }),
    sendMessage: async (_jid, payload) => sent.push(payload)
  };
  assert.equal(await rankCommand(directAdminMetadata, {
    key: { remoteJid: 'private@s.whatsapp.net', participant: regular, id: 'dm' },
    message: { extendedTextMessage: { text: '.ترقيه 48', contextInfo: { mentionedJid: [target] } } }
  }, '.ترقيه 48'), true);
  assert.equal(getDB().users[target].rank, 48, 'metadata for another group cannot grant direct-chat rights');
});

test('.بروفايل shows the current profile without an upload and safely stores/displays uploaded photos', async () => {
  const db = resetDatabase();
  const sender = '155500000021@s.whatsapp.net';
  db.users[sender] = { jid: sender, nickname: 'اختبار', rank: 7, xp: 12, xpMessageCount: 120, wallet: 4, bank: 20, hearts: 2, warnings: 0 };
  await fs.mkdir(process.env.MEDIA_CACHE_DIR, { recursive: true });
  const source = path.join(process.env.MEDIA_CACHE_DIR, 'sample.png');
  const imageBytes = Buffer.from('synthetic-test-image-not-real-user-data');
  await fs.writeFile(source, imageBytes);
  db.mediaCache['profile-test@g.us:upload-1'] = { filePath: source, kind: 'image' };
  saveDB(db);
  const sent = [];
  const sock = { sendMessage: async (_jid, payload) => sent.push(payload) };

  await rankCommand(sock, message('profile-test@g.us', sender, 'view-1'), '.بروفايل');
  assert.ok(sent[0].text.includes('الاسم: اختبار'));
  assert.doesNotMatch(sent[0].text, /المحفظة|البنك|القلوب|التحذيرات|12 XP/, 'group profile excludes private economy and activity data');
  assert.equal(sent[0].image, undefined, 'no saved photo returns profile text rather than photo-upload prompt');
  assert.ok(!sent[0].text.includes('أرسل الأمر .بروفايل'));

  await rankCommand(sock, message(sender, sender, 'private-profile'), '.بروفايل');
  assert.match(sent.at(-1).text, /المحفظة: 4 ج \| 🏦 البنك: 20 ج/);
  assert.match(sent.at(-1).text, /القلوب: 2 \| ⚠️ التحذيرات: 0/);

  const upload = message('profile-test@g.us', sender, 'upload-1', { imageMessage: { caption: '.بروفايل' } });
  await rankCommand(sock, upload, '.بروفايل');
  const storedPath = getDB().users[sender].profilePhotoPath;
  assert.ok(storedPath.startsWith(path.resolve(process.env.PROFILE_DIR) + path.sep));
  assert.deepEqual(await fs.readFile(storedPath), imageBytes);
  assert.deepEqual(sent.at(-1).image, imageBytes);
  assert.ok(sent.at(-1).caption.includes('تم تحديث صورة ملفك الشخصي'));

  await rankCommand(sock, message('profile-test@g.us', sender, 'view-2'), '.بروفايل');
  assert.deepEqual(sent.at(-1).image, imageBytes, 'saved photo is shown on later profile requests');

  const outside = path.join(tempRoot, 'outside.png');
  await fs.writeFile(outside, Buffer.from('outside'));
  const afterSafeProfile = getDB();
  afterSafeProfile.users[sender].profilePhotoPath = outside;
  saveDB(afterSafeProfile);
  await rankCommand(sock, message('profile-test@g.us', sender, 'view-3'), '.بروفايل');
  assert.equal(sent.at(-1).image, undefined, 'an outside photo path is never read or sent');
  assert.ok(sent.at(-1).text.includes('الملف الشخصي'));
});

test('.اضافه مطور stores only the selected user JID and a real paired phone identity', async () => {
  const db = resetDatabase();
  const developer = '155500000031@s.whatsapp.net';
  db.developers = [developer];
  saveDB(db);
  const phone = '155500000032@s.whatsapp.net';
  const lid = '987654321@lid';
  const unrelated = '155500000033@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (_jid, payload) => sent.push(payload) };
  const reply = {
    key: { remoteJid: 'admin-test@g.us', participant: developer, id: 'admin-add' },
    message: { extendedTextMessage: { text: '.اضافه مطور', contextInfo: {
      participant: phone, participantPn: phone, participantAlt: lid
    } } }
  };

  assert.equal(await adminCommand(sock, reply, '.اضافه مطور'), true);
  assert.ok(!getDB().developers.includes(phone), 'developer identity is not saved before confirmation');
  assert.ok(sent.some(payload => /تأكيد إضافة مطور/.test(payload.text || '')), 'a confirmation prompt is shown');
  const confirm = {
    key: { remoteJid: 'admin-test@g.us', participant: developer, id: 'admin-add-confirm' },
    message: { conversation: 'developer:add:confirm' }
  };
  assert.equal(await adminCommand(sock, confirm, 'developer:add:confirm'), true);
  const saved = getDB().developers;
  assert.ok(saved.includes(phone));
  assert.ok(saved.includes(lid));
  assert.ok(!saved.includes(unrelated));
  assert.ok(!saved.includes('987654321@s.whatsapp.net'), 'LID digits are not fabricated into a phone JID');
  assert.equal(getDB().users[phone].rank, 50);
  assert.ok(sent.at(-1).text.includes('155500000032'));

  const before = [...saved];
  const nonDeveloper = '155500000034@s.whatsapp.net';
  const denied = {
    key: { remoteJid: 'admin-test@g.us', participant: nonDeveloper, id: 'unauthorized' },
    message: { extendedTextMessage: { text: '.اضافه مطور', contextInfo: { mentionedJid: [unrelated] } } }
  };
  await adminCommand(sock, denied, '.اضافه مطور');
  assert.deepEqual(getDB().developers, before, 'unauthorized sender gains no developer identity');
  assert.ok(!getDB().developers.includes(unrelated));
});
