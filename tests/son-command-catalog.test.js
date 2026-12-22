import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS } from '../whatsapp-bot/commands/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS, SON_RETIRED_LEGACY_COMMANDS } from '../whatsapp-bot/commands/general.js';
import { getText } from '../whatsapp-bot/utils/helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/general.js'), 'utf8');
const handlerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');

test('SON BOT command center uses the canonical 500-command catalogue', () => {
  assert.equal(SON_COMMAND_CATALOG.length, 20);
  assert.equal(SON_COMMAND_COUNT, 500);
  assert.equal(SON_COMMANDS.length, 500);
  for (const section of SON_COMMAND_CATALOG) assert.equal(section.commands.length, 25, section.title);
  assert.match(menuSource, /SON_COMMAND_CATALOG\.map/);
});

test('SON menus expose only commands connected to implemented handlers', () => {
  const visible = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  assert.equal(new Set(visible).size, SON_COMMAND_COUNT);
  assert.ok(SON_COMMANDS.every(command => visible.includes(command)), 'all 500 canonical commands must be visible');
  assert.ok(SON_COMMANDS.every(command => SON_IMPLEMENTED_COMMANDS.has(command)), 'all 500 canonical commands must be registered to handlers');
  assert.ok(visible.includes('.مسابقة'));
  assert.ok(visible.includes('.تحدي صديق'));
  assert.ok(visible.includes('.تنصيب'));
  assert.ok(visible.includes('.تحميل'));
  assert.ok(visible.includes('.بحث صور'));
  assert.ok(visible.includes('.ملصقات'));
  assert.ok(visible.includes('.ملصق متحرك'));
});

test('implemented SON feature families remain connected to their existing handlers', () => {
  for (const [command, file, route] of [
    ['.وظائف', 'whatsapp-bot/system/jobs.js', 'jobsCommand'],
    ['.المزرعة', 'whatsapp-bot/system/farm.js', 'farmCommand'],
    ['.المتجر', 'whatsapp-bot/system/store.js', 'storeCommand'],
    ['.مسابقة', 'whatsapp-bot/system/competition.js', 'competitionCommand'],
    ['.بنك', 'whatsapp-bot/commands/general.js', 'generalCommand'],
    ['.رتب', 'whatsapp-bot/commands/ranks.js', 'rankCommand']
  ]) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(source.includes(command), command + ' must be recognized by ' + file);
    assert.ok(handlerSource.includes(route), route + ' must remain in command routing');
  }
});

test('private group commands retain their originating group and expire stale menu context', () => {
  assert.match(handlerSource, /SON_MENU_ORIGIN_TTL/);
  assert.match(handlerSource, /SON_MENU_ORIGIN_MAX/);
  assert.match(handlerSource, /function getSonMenuOrigin/);
  assert.match(handlerSource, /isGroupScopedSonCommand\(sonText\)/);
  assert.match(handlerSource, /return commandHandler\(sock, groupMessage, text\)/);
  assert.match(handlerSource, /privateReplySock/);
});

test('SON command menu keeps admin and developer-only controls hidden from regular users', () => {
  assert.match(menuSource, /adminOnly: index === 9 \|\| index === 10/);
  assert.match(menuSource, /developerOnly: index === 18/);
  assert.match(menuSource, /developerCommands: index === 19/);
  assert.ok(menuSource.includes('visibleCommands=sectionCommands.filter'));
  assert.doesNotMatch(menuSource, /أوامر متوافقة مع الإصدارات القديمة/);
  assert.ok(SON_RETIRED_LEGACY_COMMANDS.has('.محفظه'));
});

test('SON hub exposes three ordered command pages and keeps navigation interactive', () => {
  const hubStart = menuSource.indexOf('async function sendSonHub(');
  const sectionsStart = menuSource.indexOf('async function sendSonSections(', hubStart);
  const sectionStart = menuSource.indexOf('async function sendSonSection(', sectionsStart);
  const infoStart = menuSource.indexOf('async function sendSonInfo(', sectionStart);
  const hub = menuSource.slice(hubStart, sectionsStart);
  const sections = menuSource.slice(sectionsStart, sectionStart);
  const commands = menuSource.slice(sectionStart, infoStart);
  const pageOne = hub.indexOf("title:'🔮 الأوامر 1',rowId:'.قائمة أقسام 0'");
  const pageTwo = hub.indexOf("title:'🔮 الأوامر 2',rowId:'.قائمة أقسام 1'");
  const pageThree = hub.indexOf("title:'🔮 الأوامر 3',rowId:'.قائمة أقسام 2'");
  const developer = hub.indexOf("title:'👑 المطور'");
  const info = hub.indexOf("title:'🌙 المعلومات'");
  assert.ok(pageOne >= 0 && pageOne < pageTwo && pageTwo < pageThree && pageThree < developer && developer < info,
    'the three command pages must appear vertically before developer and information');
  assert.doesNotMatch(hub, /\.تنصيب|SON BOT • Install/);
  assert.match(sections, /rowId:'\.تنصيب'/);
  assert.match(sections, /rowId:'\.قسم '\+x\.id/);
  assert.match(sections, /rowId:'\.قائمة أقسام '\+\(current[+-]1\)/);
  assert.doesNotMatch(sections, /sendButtons\(/);
  assert.match(commands, /rowId:command === '\.تنصيب رقم' \? '\.تنصيب' : command/);
  assert.match(commands, /rowId:'\.قائمة أوامر '\+id/);
  assert.doesNotMatch(commands, /sendButtons\(/);
  assert.match(menuSource, /pageSize=7/);
  assert.match(menuSource, /trimmed === '\.قائمة أقسام' \|\| trimmed\.startsWith\('\.قائمة أقسام '/);
  assert.match(menuSource, /trimmed\.startsWith\('\.قسم '/);
  assert.match(menuSource, /trimmed\.startsWith\('\.قائمة أوامر '/);
});


test('SON interactive menu exposes all 500 unique command entries', () => {
  const visible = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  assert.equal(new Set(visible).size, 500);
  assert.ok(visible.includes('.تنصيب رقم'));
});

test('SON list selections are extracted and dispatched as their selected row IDs', () => {
  const rowId = '.soncommand:' + encodeURIComponent('.تقديم وظيفة');
  const message = {
    message: {
      listResponseMessage: {
        singleSelectReply: { selectedRowId: rowId }
      }
    }
  };
  assert.equal(getText(message), rowId);
  assert.match(handlerSource, /sonText\.startsWith\('\.soncommand:'\)/);
  assert.match(handlerSource, /const handled = await commandHandler/);
  assert.match(handlerSource, /لا يملك معالجًا متاحًا حاليًا/);
});

test('SON commands are handled immediately without an artificial three-second delay', () => {
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/messageHandler.js'), 'utf8');
  assert.doesNotMatch(source, /setTimeout\s*\(\s*resolve\s*,\s*3000\s*\)/);
  assert.match(source, /Commands are handled immediately/i);
});

test('developer menu button shows a developer information card, not command instructions', () => {
  const start = menuSource.indexOf("if (trimmed === '.sonmenu:developer')");
  const end = menuSource.indexOf("if (trimmed === '.sonmenu:info')", start);
  const developerCard = menuSource.slice(start, end);
  assert.match(developerCard, /معلومات المطور/);
  assert.match(developerCard, /DEVELOPER_NAME/);
  assert.doesNotMatch(developerCard, /\.اضافه مطور|\.جروبات|\.نشر نص الإعلان|أوامر المطور فقط/);
});


test('all previously missing developer and linked-number commands have real routing', () => {
  const missingSource = fs.readFileSync(path.join(root, 'whatsapp-bot/system/sonMissingCommands.js'), 'utf8');
  const processManager = fs.readFileSync(path.join(root, 'src/process-manager.js'), 'utf8');
  const whatsappIndex = fs.readFileSync(path.join(root, 'whatsapp-bot/index.js'), 'utf8');
  assert.match(handlerSource, /sonMissingCommand\(sock, m, text\)/);
  for (const command of ['.تحديث البوت','.إعادة تشغيل','.سجل الأخطاء','.تغير الصلاحيات','.تنظيف ملفات مؤقتة','.صوره رساله','.اضافه روابط','.امر','.رابط رساله','.ارقام البوت','.تفاصيل رقم','.تحديد الرقم الأساسي','.تحديد لقب الرقم','.حالة الرقم','.مجموعات الرقم','.صلاحيات الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم','.إعادة ربط الرقم','.سجل التنصيب','.معلومات التنصيب','.إلغاء التنصيب','.تأكيد التنصيب','.اختبار الرقم','.تحديث بيانات الرقم','.تعيين مجموعة الرقم','.تعيين استقبال الرقم','.مزامنة الأرقام','.تقرير الأرقام','.مساعدة التنصيب']) {
    assert.ok(missingSource.includes(command), command + ' must have a command handler');
  }
  for (const action of ['instances.list','instances.details','instances.history','instances.primary','instances.stop','instances.start','instances.detach','instances.resend','instances.set-group','instances.set-developer','instances.refresh','instances.refresh-all','host.deploy']) {
    assert.ok(processManager.includes(action), action + ' must be connected to the process manager');
  }
  assert.match(whatsappIndex, /sync-group-directory-now/);
  assert.match(missingSource, /captureSonDeveloperMedia/);
  assert.match(missingSource, /sendSonConfiguredImage/);
  assert.match(missingSource, /SON_COMMANDS\.includes\(rawCommand\)/);
  assert.match(missingSource, /requireOwner\(sender\).*إعداد صور رسائل البوت للمطور الأصلي فقط/s);
  assert.match(processManager, /dataPreserved: true/);
  assert.match(processManager, /instance\.enabled === false/);

});

test('legacy wallet spelling is retired while canonical commands remain available', () => {
  assert.ok(SON_RETIRED_LEGACY_COMMANDS.has('.محفظه'));
  assert.ok(SON_COMMAND_SECTIONS.some(section => section.commands.includes('.محفظة')));
});

test('retired legacy command names are no longer exposed as a compatibility section', () => {
  assert.ok(SON_RETIRED_LEGACY_COMMANDS instanceof Set);
  assert.doesNotMatch(menuSource, /id: 'legacy'/);
  assert.match(handlerSource, /isRetiredSonLegacyCommand\(sonText\)/);
  assert.match(handlerSource, /تم إيقافه/);
});


test('Dragon Ball theme is used by SON menus and removes the Z suffix', () => {
  assert.match(menuSource, /DRAGON BALL/);
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  assert.match(themeSource, /DRAGON_BALL_HEADER/);
  assert.match(themeSource, /DRAGON BALL/);
  assert.ok(menuSource.includes("trimmed === '.مظهر'"));
  assert.match(menuSource, /dragonBallNames/);
  assert.match(menuSource, /section-8/);
  assert.match(menuSource, /\.المهام/);
  assert.doesNotMatch(menuSource, /DRAGON BALL Z/);
});

test('Dragon Ball daily missions have command routing and persisted progress tracking', () => {
  const missionSource = fs.readFileSync(path.join(root, 'whatsapp-bot/system/dragonBallMissions.js'), 'utf8');
  const messageSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/messageHandler.js'), 'utf8');
  assert.match(handlerSource, /dragonBallMissionsCommand\(sock, m, text\)/);
  assert.match(missionSource, /\.المهام/);
  assert.match(missionSource, /\.استلام مهمة/);
  assert.match(missionSource, /state\.claimed\.includes/);
  assert.match(missionSource, /user\.wallet/);
  assert.match(messageSource, /recordDragonBallMissionProgress\(xpUser, 'message'\)/);
  assert.match(messageSource, /recordDragonBallMissionProgress\(xpUser, 'command'\)/);
  assert.match(messageSource, /recordDragonBallMissionProgress\(xpUser, 'game'\)/);
});


test('Dragon Ball theme is the fallback for all formatted bot replies', () => {
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  assert.match(themeSource, /DRAGON_BALL_HEADER/);
  assert.match(themeSource, /DRAGON_BALL_HEADER/);
  assert.match(themeSource, /DRAGON BALL/);
  assert.match(themeSource, /formatWhatsAppCommandContent/);
  assert.match(themeSource, /formatTelegramMessage/);
});


test('SON BOT appearance selector offers all eight anime themes and restricts changes to trusted authorities', () => {
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  const indexSource = fs.readFileSync(path.join(root, 'whatsapp-bot/index.js'), 'utf8');
  for (const id of ['dragon-ball','jujutsu-kaisen','demon-slayer','death-note','naruto','one-piece','solo-leveling','hunter-x-hunter']) assert.ok(themeSource.includes(id));
  assert.ok(themeSource.includes('saveBotMessageAppearance'));
  assert.ok(menuSource.includes("trimmed === '.مظهر'"));
  assert.ok(menuSource.includes('appearanceAuthorized = sender => isDeveloper(sender) || isOwner(sender)'));
  assert.ok(menuSource.includes('.sonappearance:'));
  assert.ok(handlerSource.includes("sonText.startsWith('.sonappearance:')"));
  assert.ok(indexSource.includes('readBotMessageTheme(sharedDataDir, process.env.INSTANCE_NUMBER)'));
  assert.ok(themeSource.includes("path.join(dataRoot, 'whatsapp', 'instances', number, 'bot-theme.json')"));
});
