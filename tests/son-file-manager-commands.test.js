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
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'son-file-manager-test-'));
process.env.DATA_DIR = tempDir;
process.env.DB_FILE = path.join(tempDir, 'data.json');
const { getDB, getUser } = await import('../whatsapp-bot/database/db.js');
const { SON_FILE_MANAGER_COMMANDS, sonFileManagerCommand, saveUserFileBuffer } =
  await import('../whatsapp-bot/commands/files/sonFileManagerCommands.js');

test.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

test('the first 15 section 34 file management commands are registered', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-34');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_FILE_MANAGER_COMMANDS.length, 15);
  for (const command of SON_FILE_MANAGER_COMMANDS) {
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
  assert.match(sent.at(-1).payload.text, /text: 1/);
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
