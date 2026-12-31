import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-team-commands-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_TEAM_COMMANDS, sonTeamCommand } = await import('../whatsapp-bot/commands/community/sonTeamCommands.js');
const { saveUserFileBuffer, sonFileManagerCommand } = await import('../whatsapp-bot/commands/files/sonFileManagerCommands.js');

const leader = '201777777771@s.whatsapp.net';
const member = '201777777772@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
function message(sender, mentions = []) {
  return { key: { remoteJid: sender }, message: { extendedTextMessage: { contextInfo: { mentionedJid: mentions } } } };
}
async function run(sender, command, mentions = []) {
  const m = message(sender, mentions);
  const handled = await sonTeamCommand(sock, m, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1);
}

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 35 commands are registered and routed to the team handler', async () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-35');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_TEAM_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_TEAM_COMMANDS.includes(command), command + ' must have a team implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
  const handler = fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js', import.meta.url), 'utf8');
  assert.match(handler, /sonTeamCommand\(sock, m, text\)/);
});

test('teams support creation, invitations, member lists, leadership, and leaving', async () => {
  await run(leader, '.إنشاء فريق فريق الاختبار');
  let team = getDB().sonTeams[0];
  assert.equal(team.name, 'فريق الاختبار');
  assert.equal(team.leader, leader);

  await run(leader, '.دعوة للفريق 201777777772');
  team = getDB().sonTeams[0];
  assert.ok(team.members.includes(member));
  assert.match(sent.at(-1).payload.text, /تمت إضافتك إلى فريق/);

  await run(member, '.فريقي');
  assert.match(sent.at(-1).payload.text, /فريق الاختبار/);
  await run(member, '.أعضاء فريقي');
  assert.match(sent.at(-1).payload.text, /201777777772/);
  await run(member, '.قائد الفريق');
  assert.match(sent.at(-1).payload.text, /201777777771/);

  await run(leader, '.تعديل فريق فريق SON');
  assert.equal(getDB().sonTeams[0].name, 'فريق SON');
  await run(leader, '.تعيين قائد فريق 201777777772');
  assert.equal(getDB().sonTeams[0].leader, member);
  await run(member, '.مغادرة الفريق');
  assert.equal(getDB().sonTeams[0].leader, leader);
  assert.equal(getDB().sonTeams[0].members.includes(member), false);
  await run(leader, '.حذف فريق');
  assert.equal(getDB().sonTeams.length, 0);
});

test('ordinary team members cannot change team leadership or leader-only settings', async () => {
  await run(leader, '.إنشاء فريق فريق الصلاحيات');
  await run(leader, '.دعوة للفريق 201777777772');
  const record = saveUserFileBuffer(getDB(), leader, Buffer.from('permission test'), { name: 'permission.txt', mimeType: 'text/plain' });
  await run(leader, '.ملفات الفريق ' + record.id);
  const commands = [
    '.تعديل فريق اسم غير مصرح',
    '.تعيين قائد فريق 201777777772',
    '.إعلان للفريق إعلان غير مصرح',
    '.ملفات الفريق إزالة|' + record.id,
    '.حذف فريق'
  ];
  for (const command of commands) {
    assert.match((await run(member, command)).payload.text, /متاح لقائد الفريق فقط/);
  }
  assert.equal(getDB().sonTeams[0].name, 'فريق الصلاحيات');
  assert.equal(getDB().sonTeams[0].leader, leader);
  assert.ok(getDB().sonTeams[0].files.some(file => file.id === record.id));
  assert.equal(getDB().sonTeams.length, 1);
  await run(leader, '.حذف فريق');
});

test('team tasks, meetings, announcements, and team file permissions persist', async () => {
  await run(leader, '.إنشاء فريق فريق المهام');
  await run(leader, '.دعوة للفريق 201777777772');
  const taskReply = await run(leader, '.مهمة للفريق تجهيز العرض');
  const taskId = taskReply.payload.text.match(/\[([A-Z]+-[A-Z0-9]+)\]/)?.[1];
  assert.ok(taskId);
  await run(leader, '.توزيع مهمة ' + taskId + '|201777777772');
  assert.equal(getDB().sonTeams[0].tasks[0].assignedTo, member);
  await run(member, '.تسليم مهمة فريق ' + taskId);
  assert.equal(getDB().sonTeams[0].tasks[0].status, 'done');
  await run(leader, '.مهام الفريق');
  assert.match(sent.at(-1).payload.text, /مكتملة/);
  await run(leader, '.تقييم الفريق');
  assert.match(sent.at(-1).payload.text, /إنجاز المهام: 100%/);
  await run(leader, '.تقرير الفريق');
  assert.match(sent.at(-1).payload.text, /تقرير الفريق/);

  const meetingReply = await run(leader, '.اجتماع جديد مراجعة العمل|2030-01-15 18:00');
  const meetingId = meetingReply.payload.text.match(/\[([A-Z]+-[A-Z0-9]+)\]/)?.[1];
  assert.ok(meetingId);
  await run(leader, '.محضر اجتماع ' + meetingId + '|تمت مراجعة المهام');
  await run(leader, '.قرارات الاجتماع ' + meetingId + '|اعتماد الخطة');
  await run(member, '.حضور الاجتماع ' + meetingId);
  assert.ok(getDB().sonTeams[0].meetings[0].present.includes(member));
  await run(member, '.غياب الاجتماع ' + meetingId);
  assert.equal(getDB().sonTeams[0].meetings[0].present.includes(member), false);
  assert.ok(getDB().sonTeams[0].meetings[0].absent.includes(member));
  await run(leader, '.مهمة للفريق إرسال المحضر|' + meetingId);
  await run(leader, '.مهام الاجتماع ' + meetingId);
  assert.match(sent.at(-1).payload.text, /إرسال المحضر/);
  await run(member, '.اجتماعاتي');
  assert.match(sent.at(-1).payload.text, /مراجعة العمل/);
  await run(member, '.جدول الفريق');
  assert.match(sent.at(-1).payload.text, /مراجعة العمل/);

  await run(leader, '.إعلان للفريق تذكير بموعد الاجتماع');
  assert.ok(sent.some(item => item.jid === member && /إعلان من فريق/.test(item.payload.text)));

  const record = saveUserFileBuffer(getDB(), leader, Buffer.from('team document'), {
    name: 'team.txt', mimeType: 'text/plain'
  });
  await run(leader, '.ملفات الفريق ' + record.id);
  const memberFile = await (async () => {
    const m = message(member);
    await sonFileManagerCommand(sock, m, '.تنزيل ملف ' + record.id);
    return sent.at(-1);
  })();
  assert.equal(memberFile.payload.document.toString(), 'team document');

  await run(leader, '.ملفات الفريق إزالة|' + record.id);
  const denied = await (async () => {
    const m = message(member);
    await sonFileManagerCommand(sock, m, '.تنزيل ملف ' + record.id);
    return sent.at(-1);
  })();
  assert.match(denied.payload.text, /غير موجود أو لا تملك صلاحية/);

  await run(leader, '.حذف فريق');
  assert.equal(getDB().sonTeams.length, 0);
});
