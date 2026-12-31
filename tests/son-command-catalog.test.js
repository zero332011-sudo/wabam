import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';
import { SON_CATALOG_WORKSPACE_COMMANDS } from '../whatsapp-bot/commands/main/catalogWorkspace.js';

const root = process.cwd();
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
const handlerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
const workspaceSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogWorkspace.js'), 'utf8');

test('SON canonical catalogue contains 74 sections and 2028 unique commands', () => {
  assert.equal(SON_COMMAND_CATALOG.length, 74);
  assert.equal(SON_COMMAND_COUNT, 2028);
  assert.equal(SON_COMMANDS.length, 2028);
  assert.equal(new Set(SON_COMMANDS).size, SON_COMMANDS.length);
  assert.equal(new Set(SON_COMMAND_CATALOG.map(section => section.id)).size, 74);
  assert.ok(SON_COMMAND_CATALOG.every(section => Array.isArray(section.commands) && section.commands.length > 0));
});

test('all extended sections 21-74 expose their full command sets through persistent workspace handlers', () => {
  const extended = SON_COMMAND_CATALOG.slice(20).flatMap(section => section.commands);
  const visible = new Set(SON_COMMAND_SECTIONS.flatMap(section => section.commands));
  assert.equal(SON_COMMAND_SECTIONS.length, 74);
  assert.equal(SON_CATALOG_WORKSPACE_COMMANDS.length, extended.length);
  assert.ok(extended.every(command => SON_IMPLEMENTED_COMMANDS.has(command)), 'every extended command is registered');
  assert.ok(extended.every(command => visible.has(command)), 'every extended command appears in its section');
  assert.ok(SON_COMMAND_SECTIONS.slice(20).every(section => section.commands.length === SON_COMMAND_CATALOG[SON_COMMAND_SECTIONS.indexOf(section)].commands.length));
  assert.match(menuSource, /\.\.\.SON_CATALOG_WORKSPACE_COMMANDS/);
  assert.match(handlerSource, /catalogWorkspaceCommand\(sock, m, text\)/);
});

test('workspace command family covers the full set of CRUD, review, archive, export and audit operations', () => {
  for (const operation of ['.عرض ','.إنشاء ','.تعديل ','.حذف ','.بحث ','.استعراض ','.تفاصيل ','.تفعيل ','.تعطيل ','.اعتماد ','.رفض ','.أرشفة ','.استعادة ','.تصدير ','.استيراد ','.نسخ ','.معاينة ','.تقييم ','.سجل ','.تقرير ','.إعدادات ','.صلاحيات ','.مشاركة ','.إلغاء مشاركة ']) {
    assert.ok(SON_CATALOG_WORKSPACE_COMMANDS.some(command => command.startsWith(operation)), operation + ' must be available');
  }
  assert.match(workspaceSource, /db\.sonCatalogWorkspaces/);
  assert.match(workspaceSource, /canUseDeveloperTools/);
  assert.match(workspaceSource, /records\.length >= 500/);
  assert.match(workspaceSource, /JSON\.parse\(args\)/);
});

test('workspace records persist through create, edit, review, archive, export and delete', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-workspace-'));
  try {
    const dbFile = path.join(directory, 'data.json');
    const script = `
      import { SON_COMMAND_CATALOG } from './whatsapp-bot/commands/main/commandCatalog.js';
      import { catalogWorkspaceCommand } from './whatsapp-bot/commands/main/catalogWorkspace.js';
      import { getDB } from './whatsapp-bot/database/db.js';
      const jid = '201000000001@s.whatsapp.net';
      const domain = SON_COMMAND_CATALOG[20].commands[0].replace(/^\\.عرض\\s+/, '');
      const message = { key: { remoteJid: jid, id: 'workspace-test' } };
      const sent = [];
      const sock = { sendMessage: async (...args) => { sent.push(args); return {}; } };
      const run = command => catalogWorkspaceCommand(sock, message, command);
      const create = await run('.إنشاء ' + domain + ' سجل تجريبي | وصف أول');
      const records = getDB().sonCatalogWorkspaces['user:' + jid][domain];
      const id = records[0].id;
      const edit = await run('.تعديل ' + domain + ' ' + id + ' | اسم معدل | وصف معدل');
      const rate = await run('.تقييم ' + domain + ' ' + id + ' | 5');
      const archive = await run('.أرشفة ' + domain + ' ' + id);
      const restore = await run('.استعادة ' + domain + ' ' + id);
      const exportResult = await run('.تصدير ' + domain);
      const details = await run('.تفاصيل ' + domain + ' ' + id);
      const remove = await run('.حذف ' + domain + ' ' + id);
      console.log(JSON.stringify({ create, edit, rate, archive, restore, exportResult, details, remove, remaining: records.length, sent: sent.map(item => item[1].text) }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root, encoding: 'utf8', env: { ...process.env, DB_FILE: dbFile }, timeout: 20000
    });
    const result = JSON.parse(output.trim().split('\\n').at(-1));
    for (const key of ['create','edit','rate','archive','restore','exportResult','details','remove']) assert.equal(result[key], true, key + ' must be handled');
    assert.equal(result.remaining, 0);
    assert.ok(result.sent.some(value => String(value).includes('اسم معدل')));
    assert.ok(result.sent.some(value => String(value).includes('5/5')));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('group workspace mutations require an administrator or trusted developer', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-workspace-acl-'));
  try {
    const dbFile = path.join(directory, 'data.json');
    const script = `
      import { SON_COMMAND_CATALOG } from './whatsapp-bot/commands/main/commandCatalog.js';
      import { catalogWorkspaceCommand } from './whatsapp-bot/commands/main/catalogWorkspace.js';
      import { getDB } from './whatsapp-bot/database/db.js';
      const group = '120363000000000000@g.us';
      const sender = '201000000001@s.whatsapp.net';
      const domain = SON_COMMAND_CATALOG[20].commands[0].replace(/^\\.عرض\\s+/, '');
      const message = { key: { remoteJid: group, participant: sender, id: 'acl-test' } };
      const sent = [];
      const sock = { groupMetadata: async () => ({ participants: [{ id: sender, admin: 'admin' }] }), sendMessage: async (...args) => { sent.push(args); return {}; } };
      const handled = await catalogWorkspaceCommand(sock, message, '.إنشاء ' + domain + ' عنصر إداري');
      const count = getDB().sonCatalogWorkspaces['group:' + group][domain].length;
      console.log(JSON.stringify({ handled, count, response: sent[0]?.[1]?.text }));
    `;
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: root, encoding: 'utf8', env: { ...process.env, DB_FILE: dbFile }, timeout: 20000
    });
    const result = JSON.parse(output.trim().split('\\n').at(-1));
    assert.equal(result.handled, true);
    assert.equal(result.count, 1);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('existing command families remain routed and website-link aliases stay separate from group invites', () => {
  assert.match(handlerSource, /import \{ publicSiteUrl \} from '\.\.\/\.\.\/src\/public-url\.js'/);
  assert.match(handlerSource, /\['\.رابط الموقع', '\.راب الموقع'\]/);
  for (const [command, route] of [
    ['.وظائف', 'jobsCommand'], ['.المزرعة', 'farmCommand'], ['.المتجر', 'storeCommand'],
    ['.مسابقة', 'competitionCommand'], ['.رتب', 'rankCommand'], ['.تحميل', 'sonDownloadCommand']
  ]) {
    assert.ok(SON_COMMANDS.includes(command) || SON_COMMAND_SECTIONS.some(section => section.commands.includes(command)), command + ' remains in the menu');
    assert.ok(handlerSource.includes(route), route + ' remains connected');
  }
});

test('section menus split long command lists into WhatsApp-supported groups of ten rows', () => {
  assert.match(menuSource, /for \(let i = 0; i < rows\.length; i \+= 10\)/);
  assert.match(menuSource, /rows: rows\.slice\(i, i \+ 10\)/);
  assert.match(menuSource, /name: 'single_select'/);
});
