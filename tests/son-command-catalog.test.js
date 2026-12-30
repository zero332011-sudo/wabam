import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS, SON_RETIRED_LEGACY_COMMANDS } from '../whatsapp-bot/commands/main/general.js';
import { getText } from '../whatsapp-bot/utils/helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
const handlerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
const extraToolsSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/extraTools.js'), 'utf8');

test('SON BOT command center uses the canonical 602-command catalogue', () => {
  assert.equal(SON_COMMAND_CATALOG.length, 20);
  assert.equal(SON_COMMAND_COUNT, 602);
  assert.equal(SON_COMMANDS.length, 602);
  assert.equal(SON_COMMAND_CATALOG[0].commands.length, 74, 'the new text and numeric utilities are retained in section 1');
  const expectedSectionLengths = [45,25,25,25,17,25,27,27,25,25,23,45,37,26,25,23,24,34,25];
  for (const [index, section] of SON_COMMAND_CATALOG.slice(1).entries()) assert.equal(section.commands.length, expectedSectionLengths[index], section.title);
  assert.match(menuSource, /SON_COMMAND_CATALOG\.map/);
});

test('SON menus expose only commands connected to implemented handlers', () => {
  const visible = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  assert.equal(new Set(visible).size, SON_COMMAND_COUNT);
  assert.ok(SON_COMMANDS.every(command => visible.includes(command)), 'all 562 canonical commands must be visible');
  assert.ok(SON_COMMANDS.every(command => SON_IMPLEMENTED_COMMANDS.has(command)), 'all 562 canonical commands must be registered to handlers');
  assert.ok(visible.includes('.مسابقة'));
  assert.ok(visible.includes('.تحدي صديق'));
  assert.ok(visible.includes('.تنصيب'));
  assert.ok(visible.includes('.تحميل'));
  assert.ok(visible.includes('.بحث صور'));
  assert.ok(visible.includes('.ملصقات'));
  assert.ok(visible.includes('.ملصق متحرك'));
  for (const command of ['.عدد الكلمات','.حساب','.مقارنة نصين','.ملاحظاتي','.مهمة','.أولوية مهمة']) assert.ok(visible.includes(command), command + ' must be available in the command centre');
  for (const command of ['.يوغي','.خمن','.مبارزة','.سؤال','.اجابة','.مكتبة وسائط','.بحث وسائط','.وسائط','.انمي ن','.أخطاء','.تست','.بنج','.ram','.كود']) assert.ok(visible.includes(command), command + ' must be included in the unified menu');
});

test('new text and personal productivity commands have real handlers', () => {
  const commands = [
    '.عدد الكلمات','.عدد الحروف','.عدد الأسطر','.عكس النص','.تنظيف النص',
    '.إزالة التشكيل','.ترقيم الأسطر','.ترتيب الأسطر','.عكس ترتيب الأسطر',
    '.حذف الأسطر المكررة','.دمج الأسطر','.تقسيم النص','.تكرار النص',
    '.اختصار النص','.ترميز نص','.فك ترميز نص','.تحويل الأرقام','.حساب',
    '.نسبة','.مقارنة نصين','.ملاحظاتي','.ملاحظة','.حذف ملاحظة',
    '.تعديل ملاحظة','.بحث ملاحظة','.تثبيت ملاحظة','.إلغاء تثبيت ملاحظة',
    '.نسخ ملاحظة','.إحصائيات ملاحظاتي','.مسح ملاحظاتي','.تأكيد مسح ملاحظاتي',
    '.مهامي','.مهمة','.إنجاز مهمة','.حذف مهمة','.تعديل مهمة',
    '.أولوية مهمة','.مهام مكتملة','.بحث مهمة','.مسح المهام المكتملة',
    '.إحصائيات مهامي'
  ];
  for (const command of commands) {
    assert.ok(SON_COMMANDS.includes(command), command + ' must be listed');
    assert.ok(extraToolsSource.includes(command), command + ' must be routed to a handler');
  }
  assert.match(extraToolsSource, /sonTextUtility/);
  assert.match(extraToolsSource, /sonPersonalTools/);
  assert.match(extraToolsSource, /jid\.endsWith\('@g\.us'\)/, 'personal notes and tasks must stay private');
});

test('31 extended text and numeric utilities are catalogued and routed to real handlers', () => {
  const commands = [".استخراج الروابط",".استخراج الأرقام",".استخراج الإيميلات",".استخراج الهاشتاقات",".استخراج المنشنات",".استخراج الإيموجي",".حذف الإيموجي",".عكس ترتيب الكلمات",".ترتيب الكلمات",".حذف الكلمات المكررة",".عد الكلمات المكررة",".أطول كلمة",".أقصر كلمة",".تحويل النص لأحرف كبيرة",".تحويل النص لأحرف صغيرة",".تبديل حالة الأحرف",".حذف علامات الترقيم",".تنسيق قائمة",".حذف التكرار من قائمة",".ترتيب أرقام",".جمع أرقام",".متوسط أرقام",".وسيط أرقام",".منوال أرقام",".أكبر رقم",".أصغر رقم",".مدى الأرقام",".تحويل حرارة",".تحويل طول",".تحويل وزن",".تحويل بيانات"];
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/extraTools.js'), 'utf8');
  for (const command of commands) {
    assert.ok(SON_COMMANDS.includes(command), command + ' must be in the catalogue');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(source.includes(command), command + ' must have an implementation route');
  }
  assert.match(source, /sonExtendedTextUtility/);
  assert.match(source, /sonExtendedNumbers/);
});

test('implemented SON feature families remain connected to their existing handlers', () => {
  for (const [command, file, route] of [
    ['.وظائف', 'whatsapp-bot/commands/economy/jobs.js', 'jobsCommand'],
    ['.المزرعة', 'whatsapp-bot/commands/economy/farm.js', 'farmCommand'],
    ['.المتجر', 'whatsapp-bot/commands/economy/store.js', 'storeCommand'],
    ['.مسابقة', 'whatsapp-bot/commands/competitions/competition.js', 'competitionCommand'],
    ['.بنك', 'whatsapp-bot/commands/main/general.js', 'generalCommand'],
    ['.رتب', 'whatsapp-bot/commands/ranks/ranks.js', 'rankCommand']
  ]) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(source.includes(command), command + ' must be recognized by ' + file);
    assert.ok(handlerSource.includes(route), route + ' must remain in command routing');
  }
});

test('redundant catalogue entries are replaced by distinct commands with existing routes', () => {
  const expected = [
    '.توقيت','.وقتي','.زواج','.طلاق',
    '.تعديل بروفايل','.لقبه','.تأكيد حذف بياناتي',
    '.سجل ترقياتي','.المشاريع','.مشاريعي','.شراء مشروع','.اسم المشروع',
    '.الجاسوس','.احزر شخصية','.مبارزة','.انهاء'
  ];
  for (const command of expected) assert.ok(SON_COMMANDS.includes(command), command + ' must be in the canonical catalogue');
  for (const alias of ['.الاوامر','.رئيسيه','.مساعدة','.الساعة','.تقدم العمل','.خبرة العمل','.تقييم العمل','.موعد الراتب','.دورات','.رفض وظيفة','.طلبات التوظيف','.شهادة','.تغيير المدينة','.دعاء عشوائي','.دعاء اليوم','.أعلى متفاعل','.ترتيب النشاط']) assert.equal(SON_COMMANDS.includes(alias), false, alias + ' is kept as a handler alias, not a separate catalogue entry');
  for (const retired of [
    '.الخدمات','.القائمة','.رجوع','.تحديث القائمة',
    '.معلوماتي','.لقب','.تغيير لقبي','.تغيير صورتي','.المتصدرين',
    '.مشتريات','.منتجات','.سوق','.مخزني',
    '.لعب','.لعبة','.تخمين','.تدريب اللعبة'
  ]) assert.equal(SON_COMMANDS.includes(retired), false, retired + ' must no longer take a separate catalogue slot');
  const projects = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/projects.js'), 'utf8');
  const jobs = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/jobs.js'), 'utf8');
  const islamic = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/islamic/sonIslamicCommands.js'), 'utf8');
  const community = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/stats/sonCommunityCommands.js'), 'utf8');
  const games = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/games/games.js'), 'utf8');
  const time = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/prayer/worldTime.js'), 'utf8');
  const ranks = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ranks/ranks.js'), 'utf8');
  const catalog = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogCommands.js'), 'utf8');
  for (const command of ['.المشاريع','.مشاريعي','.شراء مشروع ','.اسم المشروع ']) assert.ok(projects.includes(command));
  for (const command of ['.الجاسوس','.احزر شخصية']) assert.ok(games.includes(command));
  assert.match(games, /cmd === 'مبارزة' \|\| cmd === 'مبارزه'/, 'the .مبارزة command must remain routed');
  assert.match(games, /cmd === 'انهاء'/, '.انهاء must remain routed through the normalized command token');
  for (const command of ['.توقيت','.وقتي','.الساعة']) assert.ok(time.includes(command));
  for (const alias of ['.تقدم العمل','.خبرة العمل','.تقييم العمل','.موعد الراتب','.دورات','.رفض وظيفة','.طلبات التوظيف','.شهادة']) assert.ok(jobs.includes(alias), alias + ' remains a working shortcut');
  for (const alias of ['.تغيير المدينة','.دعاء عشوائي']) assert.ok(islamic.includes(alias), alias + ' remains a working shortcut');
  for (const alias of ['.أعلى متفاعل','.ترتيب النشاط']) assert.ok(community.includes(alias), alias + ' remains a working shortcut');
  assert.match(ranks, /user\.rankHistory\.push/);
  assert.ok(catalog.includes('.سجل ترقياتي'));
});

test('private group commands retain their originating group and expire stale menu context', () => {
  assert.match(handlerSource, /SON_MENU_ORIGIN_TTL/);
  assert.match(handlerSource, /SON_MENU_ORIGIN_MAX/);
  assert.match(handlerSource, /function getSonMenuOrigin/);
  assert.match(handlerSource, /isGroupScopedSonCommand\(sonText\)/);
  assert.match(handlerSource, /return commandHandler\(sock, groupMessage, text\)/);
  assert.ok(handlerSource.includes('sonLegacySectionMenuCommand(sock, m, sonText)'));
});

test('SON command menu keeps admin and developer-only controls hidden from regular users', () => {
  assert.match(menuSource, /adminOnly: index === 9 \|\| index === 10/);
  assert.match(menuSource, /developerOnly: index === 18/);
  assert.match(menuSource, /developerCommands: index === 19/);
  assert.ok(menuSource.includes('const visibleCommands = sectionCommands.filter'));
  assert.doesNotMatch(menuSource, /أوامر متوافقة مع الإصدارات القديمة/);
  assert.ok(SON_RETIRED_LEGACY_COMMANDS.has('.محفظه'));
});

test('SON main menu exposes the three primary actions in one WhatsApp interactive list', () => {
  assert.match(menuSource, /title: 'القائمة الرئيسية'/);
  assert.match(menuSource, /id: '\.اقسام', title: '📚 الأقسام'/);
  assert.match(menuSource, /id: '\.المطور', title: '👑 المطور'/);
  assert.match(menuSource, /id: '\.البوت', title: '🤖 البوت'/);
  assert.match(menuSource, /name: 'single_select'/);
  assert.match(menuSource, /const available = SON_COMMAND_SECTIONS\.filter/);
  assert.ok(menuSource.includes('SON_LEGACY_SECTION_ALIASES'));
  assert.ok(menuSource.includes("alias: '.رئيسيه', id: 'section-1'"));
  assert.ok(menuSource.includes("alias: '.اداره', id: 'section-10'"));
  assert.ok(menuSource.includes("alias: '.العاب', id: 'section-8'"));
  assert.ok(menuSource.includes('قائمة الأقسام'));
  assert.ok(menuSource.includes('الأوامر المتاحة'));
  assert.ok(handlerSource.includes('sonLegacySectionMenuCommand(sock, m, sonText)'));
  assert.ok(handlerSource.includes('await generalCommand(sock, m, sonText)'));
  assert.equal(handlerSource.includes("sonText.startsWith('.soncommand:')"), false);
});

test('SON text command sections expose all 602 unique command entries', () => {
  const visible = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  assert.equal(new Set(visible).size, 602);
  assert.ok(visible.includes('.تنصيب رقم'));
});

test('SON command navigation uses typed text commands rather than interactive list selections', () => {
  assert.ok(menuSource.includes("trimmed === '.قائمة أقسام'"));
  assert.ok(menuSource.includes("trimmed.startsWith('.قائمة أوامر ')"));
  assert.ok(menuSource.includes("trimmed === '.مظهر'"));
  assert.equal(menuSource.includes('sendList('), false);
  assert.equal(menuSource.includes('sendButtons('), false);
  assert.equal(handlerSource.includes("sonText.startsWith('.soncommand:' )"), false);
});

test('SON commands are handled immediately without an artificial three-second delay', () => {
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/messageHandler.js'), 'utf8');
  assert.doesNotMatch(source, /setTimeout\s*\(\s*resolve\s*,\s*3000\s*\)/);
  assert.match(source, /Commands are handled immediately/i);
});

test('developer information stays text-only without a menu button callback', () => {
  assert.ok(menuSource.includes("if (trimmed === '.المطور')"));
  assert.equal(menuSource.includes("trimmed === '.sonmenu:developer'"), false);
  assert.equal(menuSource.includes('sendButtons('), false);
});

test('all previously missing developer and linked-number commands have real routing', () => {
  const missingSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/developer/sonMissingCommands.js'), 'utf8');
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

test('unhandled command input receives a contextual response instead of silence', () => {
  assert.match(handlerSource, /catalogCommands = SON_COMMAND_CATALOG\.flatMap/);
  assert.match(handlerSource, /صيغة الاستخدام غير صحيحة أو غير متاحة هنا/);
  assert.match(handlerSource, /الأمر .* غير موجود/);
  assert.match(handlerSource, /اكتب \.اوامر أو \.اقسام/);
});


test('neutral SON theme is used by SON menus and old anime themes are gone', () => {
  assert.ok(menuSource.includes('currentBotAppearance'));
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  assert.match(themeSource, /son: \{ id: 'son', name: 'SON BOT'/);
  assert.ok(menuSource.includes("trimmed === '.مظهر'"));
  assert.ok(menuSource.includes('SON_LEGACY_SECTION_ALIASES'));
  assert.match(menuSource, /section-8/);
  assert.match(menuSource, /\.المهام/);
  assert.doesNotMatch(menuSource, /DRAGON BALL Z/);
});

test('Dragon Ball daily missions have command routing and persisted progress tracking', () => {
  const missionSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/games/dragonBallMissions.js'), 'utf8');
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


test('SON theme is the fallback for all formatted bot replies', () => {
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  assert.match(themeSource, /return \{ \.\.\.BOT_APPEARANCES\.son/);
  assert.match(themeSource, /formatWhatsAppCommandContent/);
  assert.match(themeSource, /formatTelegramMessage/);
});

test('SON BOT appearance selector restricts changes to trusted authorities', () => {
  const themeSource = fs.readFileSync(path.join(root, 'src/bot-message-theme.js'), 'utf8');
  const indexSource = fs.readFileSync(path.join(root, 'whatsapp-bot/index.js'), 'utf8');
  assert.ok(themeSource.includes('saveBotMessageAppearance'));
  assert.ok(menuSource.includes("trimmed === '.مظهر'"));
  assert.ok(menuSource.includes('appearanceAuthorized = sender => isDeveloper(sender) || isOwner(sender)'));
  assert.ok(menuSource.includes('اكتب: .مظهر '));
  assert.equal(handlerSource.includes("sonText.startsWith('.sonappearance:')"), false);
  assert.ok(indexSource.includes('readBotMessageTheme(sharedDataDir, process.env.INSTANCE_NUMBER)'));
  assert.ok(themeSource.includes("path.join(dataRoot, 'whatsapp', 'instances', number, 'bot-theme.json')"));
});
