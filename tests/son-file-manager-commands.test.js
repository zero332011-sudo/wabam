import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-file-manager-test-'));
process.env.DATA_DIR = tempDir;
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, getUser, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_FILE_MANAGER_COMMANDS, sonFileManagerCommand, saveUserFileBuffer } =
  await import('../whatsapp-bot/commands/files/sonFileManagerCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('all section 34 file, backup, and sharing commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-34');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_FILE_MANAGER_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_FILE_MANAGER_COMMANDS.includes(command), command + ' must be handled by the file manager');
    assert.ok(section.commands.includes(command), command + ' must belong to section 34');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('file management commands are routed before legacy utility handling', () => {
  const handler = read('whatsapp-bot/handlers/commandHandler.js');
  assert.match(handler, /import \{ sonFileManagerCommand \} from '\.\.\/commands\/files\/sonFileManagerCommands\.js'/);
  assert.ok(handler.indexOf('sonFileManagerCommand(sock, m, text)') < handler.indexOf('extraTools(sock, m, text, sender)'));
});

test('files can be saved, listed, described, downloaded, sorted, and removed', async () => {
  const user = '201111111111@s.whatsapp.net';
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const message = { key: { remoteJid: user } };
  const run = text => sonFileManagerCommand(sock, message, text);

  await run('.رفع ملف دليل الاستخدام | https://example.com/guide.pdf');
  const link = getUser(user).sonFiles[0];
  assert.equal(link.sourceUrl, 'https://example.com/guide.pdf');
  await run('.تنزيل ملف ' + link.id);
  assert.match(sent.at(-1).payload.text, /https:\/\/example\.com\/guide\.pdf/);

  const document = saveUserFileBuffer(getDB(), user, Buffer.from('SON file contents'), {
    name: 'notes.txt', mimeType: 'text/plain', kind: 'file'
  });
  const attachment = saveUserFileBuffer(getDB(), user, Buffer.from('attachment'), {
    name: 'proof.pdf', mimeType: 'application/pdf', kind: 'attachment'
  });

  await run('.ملفاتي');
  assert.match(sent.at(-1).payload.text, /notes\.txt/);
  await run('.ملفات حديثة');
  assert.match(sent.at(-1).payload.text, /proof\.pdf/);
  await run('.عرض ملف ' + document.id);
  assert.match(sent.at(-1).payload.text, /notes\.txt/);
  await run('.تفاصيل ملف ' + document.id);
  assert.match(sent.at(-1).payload.text, /text\/plain/);
  await run('.حجم ملف ' + document.id);
  assert.match(sent.at(-1).payload.text, /B/);
  await run('.نوع ملف ' + document.id);
  assert.match(sent.at(-1).payload.text, /text\/plain/);

  await run('.تنزيل ملف ' + document.id);
  assert.equal(sent.at(-1).payload.fileName, 'notes.txt');
  assert.equal(sent.at(-1).payload.document.toString(), 'SON file contents');

  await run('.قائمة المرفقات');
  assert.match(sent.at(-1).payload.text, /proof\.pdf/);
  await run('.مساحة الملفات');
  assert.match(sent.at(-1).payload.text, /عدد الملفات: 3/);
  await run('.فرز الملفات');
  assert.match(sent.at(-1).payload.text, /text: 2/);
  await run('.ترتيب الملفات الحجم');
  assert.match(sent.at(-1).payload.text, /notes\.txt/);

  await run('.حذف مرفق ' + attachment.id);
  assert.equal(getUser(user).sonFiles.some(item => item.id === attachment.id), false);
  await run('.تنظيف المرفقات');
  assert.match(sent.at(-1).payload.text, /تم تنظيف 0/);
});

test('file manager rejects unsafe URLs, missing media, and access to another user private file', async () => {
  const owner = '201222222222@s.whatsapp.net';
  const other = '201333333333@s.whatsapp.net';
  const record = saveUserFileBuffer(getDB(), owner, Buffer.from('private'), {
    name: 'private.txt', mimeType: 'text/plain'
  });
  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push(payload); } };
  const message = { key: { remoteJid: other } };

  await sonFileManagerCommand(sock, message, '.تنزيل ملف ' + record.id);
  assert.match(sent.at(-1).text, /غير موجود أو لا تملك صلاحية/);
  await sonFileManagerCommand(sock, message, '.رفع ملف');
  assert.match(sent.at(-1).text, /أرفق ملفًا/);
  await sonFileManagerCommand(sock, message, '.رفع ملف رابط | javascript:alert(1)');
  assert.match(sent.at(-1).text, /الرابط يجب أن يبدأ/);
});


test('database backup commands create, list, schedule, restore, and delete backups for the owner', async () => {
  const owner = '201444444444@s.whatsapp.net';
  const db = getDB();
  db.ownerJids ||= [];
  if (!db.ownerJids.includes(owner)) db.ownerJids.push(owner);
  const ownerUser = getUser(owner);
  ownerUser.nickname = 'Backup Original';
  saveDB(db);

  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const message = { key: { remoteJid: owner } };
  const run = text => sonFileManagerCommand(sock, message, text);

  await run('.نسخة احتياطية');\n  assert.match(sent.at(-1).payload.text, /قائمة النسخ الاحتياطية/);\n  await run('.إنشاء نسخة احتياطية');
  const created = sent.at(-1).payload.text;
  assert.match(created, /تم إنشاء نسخة احتياطية/);
  const id = created.match(/B-[A-Z0-9-]+/i)?.[0];
  assert.ok(id);
  const backupFile = path.join(tempDir, 'son-files', 'backups', id + '.json');
  assert.ok(fs.existsSync(backupFile));

  await run('.قائمة النسخ الاحتياطية');
  assert.match(sent.at(-1).payload.text, new RegExp(id));

  await run('.موعد النسخ الاحتياطي 1');
  assert.match(sent.at(-1).payload.text, /كل 1 يوم/);
  assert.equal(getDB().fileBackupSchedule.intervalDays, 1);

  getDB().users[owner].nickname = 'Backup Changed';
  saveDB(getDB());
  await run('.استعادة نسخة احتياطية ' + id);
  assert.match(sent.at(-1).payload.text, /تمت استعادة قاعدة البيانات/);
  assert.equal(getDB().users[owner].nickname, 'Backup Original');

  await run('.حالة النسخ الاحتياطي');
  assert.match(sent.at(-1).payload.text, /عدد النسخ:/);

  await run('.حذف نسخة احتياطية ' + id);
  assert.match(sent.at(-1).payload.text, /تم حذف النسخة الاحتياطية/);
  assert.equal(fs.existsSync(backupFile), false);
});

test('database backups are owner-only and file sharing can be granted and revoked', async () => {
  const owner = '201555555555@s.whatsapp.net';
  const other = '201666666666@s.whatsapp.net';
  const db = getDB();
  db.ownerJids ||= [];
  if (!db.ownerJids.includes(owner)) db.ownerJids.push(owner);
  saveDB(db);

  const sent = [];
  const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); } };
  const run = async (jid, text) => sonFileManagerCommand(sock, { key: { remoteJid: jid } }, text);

  await run(other, '.إنشاء نسخة احتياطية');
  assert.match(sent.at(-1).payload.text, /مالك البوت فقط/);

  const record = saveUserFileBuffer(getDB(), owner, Buffer.from('shared SON file'), {
    name: 'shared.txt', mimeType: 'text/plain'
  });
  await run(owner, '.صلاحيات ملف ' + record.id + '|مشترك');
  assert.match(sent.at(-1).payload.text, /تفعيل مشاركة الملف/);

  await run(other, '.ملفات مشتركة');
  assert.match(sent.at(-1).payload.text, new RegExp(record.id));
  await run(other, '.تنزيل ملف ' + record.id);
  assert.equal(sent.at(-1).payload.document.toString(), 'shared SON file');

  await run(owner, '.إلغاء مشاركة ملف ' + record.id);
  assert.match(sent.at(-1).payload.text, /جعل الملف خاصًا/);
  await run(other, '.عرض ملف ' + record.id);
  assert.match(sent.at(-1).payload.text, /غير موجود أو لا تملك صلاحية/);
});
