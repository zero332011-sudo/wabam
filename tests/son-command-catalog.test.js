import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS } from '../whatsapp-bot/commands/main/commandCatalog.js';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS, SON_RETIRED_LEGACY_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const menuSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
const handlerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
const extraToolsSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/extraTools.js'), 'utf8');
const developerSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/developer/sonDeveloperCommands.js'), 'utf8');


test('27 new text utilities are unique, visible, registered, and implemented', () => {
  const commands = [".استخراج التواريخ",".استخراج الألوان",".استخراج الاقتباسات",".تطبيع Unicode",".تحويل إلى عنوان",".تنسيق اقتباس",".تنسيق كود",".تحويل CSV إلى قائمة",".تحويل قائمة إلى CSV",".تنسيق JSON",".ضغط JSON",".فحص JSON",".استخراج مفاتيح JSON",".عدد بايتات النص",".بصمة النص",".توليد UUID",".توليد رمز عشوائي",".تحويل ثواني",".تحويل مدة إلى ثواني",".حساب الأيام بين تاريخين",".إضافة أيام لتاريخ",".اليوم من التاريخ",".حساب العمر",".حساب فرق الوقت",".تحويل تاريخ",".تنسيق قائمة نقطية",".تحويل نص إلى slug"];
  const section = SON_COMMAND_SECTIONS.find(item => item.id === 'section-29');
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/extraTools.js'), 'utf8');
  for (const command of commands) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(section.commands.includes(command), command + ' must be visible');
    assert.ok(source.includes(command), command + ' must have an implementation');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
  assert.equal(new Set(SON_COMMANDS).size, 2027);
});

test('SON canonical catalogue contains 74 sections and 2027 unique commands', () => {
  assert.equal(SON_COMMAND_CATALOG.length, 74);
  assert.equal(SON_COMMAND_COUNT, 2027);
  assert.equal(SON_COMMANDS.length, 2027);
  assert.equal(SON_COMMANDS.includes('.حالة الخدمات'), false, 'unrouted placeholder must not be counted');
  assert.equal(new Set(SON_COMMANDS).size, SON_COMMANDS.length);
  assert.equal(new Set(SON_COMMAND_CATALOG.map(section => section.id)).size, 74);
  assert.ok(SON_COMMAND_CATALOG.every(section => Array.isArray(section.commands) && section.commands.length > 0));
});


test('bank section exposes one balance command and one transaction history command', () => {
  const bank = SON_COMMAND_CATALOG.find(section => section.id === 'section-4');
  assert.ok(bank);
  for (const command of ['.بنك', '.سجل المعاملات']) assert.ok(bank.commands.includes(command));
  for (const duplicate of ['.محفظة', '.رصيدي', '.نقاطي المالية', '.كشف حساب', '.ثروتي', '.آخر تحويل', '.ميزانيتي', '.مصروفاتي', '.دخلي']) {
    assert.equal(SON_COMMANDS.includes(duplicate), false, duplicate + ' must not be listed as a duplicate');
  }
});


test('developer error log has one canonical command', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-19');
  assert.ok(section?.commands.includes('.سجل الأخطاء'));
  assert.equal(SON_COMMANDS.includes('.أخطاء'), false);
  const developer = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/developer/sonMissingCommands.js'), 'utf8');
  assert.ok(developer.includes("if(command==='.سجل الأخطاء')"));
  assert.equal(developer.includes("command==='.أخطاء'"), false);
});


test('profile section keeps one achievements list command', () => {
  const profile = SON_COMMAND_CATALOG.find(section => section.id === 'section-2');
  assert.ok(profile?.commands.includes('.إنجازاتي'));
  assert.equal(SON_COMMANDS.includes('.أوسمتي'), false);
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogCommands.js'), 'utf8');
  assert.ok(source.includes("if(cmd==='.إنجازاتي')"));
  assert.equal(source.includes("cmd==='.أوسمتي'"), false);
});


test('group, prayer, and developer sections keep one command per identical output', () => {
  const all = new Set(SON_COMMANDS);
  for (const duplicate of ['.ريكوستات', '.إحصائيات', '.نشاط المجموعة', '.تقرير العضو', '.صلاه', '.إمساكية', '.معلومات إسلامية', '.دعاء اليوم', '.تست']) {
    assert.equal(all.has(duplicate), false, duplicate + ' is a duplicate alias');
  }
  for (const canonical of ['.طلبات', '.عضو', '.تقرير المجموعة', '.مواقيت الصلاة', '.دعاء', '.مصدر ديني', '.حالة الاستضافة']) {
    assert.ok(all.has(canonical), canonical + ' is the canonical command');
  }
});


test('profile keeps one account summary and one account card command', () => {
  const profile = SON_COMMAND_CATALOG.find(section => section.id === 'section-2');
  assert.ok(profile?.commands.includes('.حسابي'));
  assert.ok(profile?.commands.includes('.بطاقتي'));
  assert.equal(SON_COMMANDS.includes('.معلوماتي'), false);
  assert.equal(SON_COMMANDS.includes('.تقييم حسابي'), false);
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogCommands.js'), 'utf8');
  assert.ok(source.includes("if(cmd==='.حسابي')"));
  assert.ok(source.includes("if(cmd==='.بطاقتي')"));
  assert.equal(source.includes("cmd==='.معلوماتي'"), false);
  assert.equal(source.includes("cmd==='.تقييم حسابي'"), false);
});


test('rank section keeps one XP view and one leaderboard command', () => {
  const ranks = SON_COMMAND_CATALOG.find(section => section.id === 'section-3');
  assert.ok(ranks?.commands.includes('.الخبرة'));
  assert.ok(ranks?.commands.includes('.لوحة الصدارة'));
  assert.equal(SON_COMMANDS.includes('.مستواي'), false);
  assert.equal(SON_COMMANDS.includes('.المتصدرين'), false);
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogCommands.js'), 'utf8');
  assert.ok(source.includes("if(cmd==='.الخبرة')"));
  assert.ok(source.includes("cmd==='.لوحة الصدارة'"));
  assert.equal(source.includes("'.مستواي'"), false);
  assert.equal(source.includes("'.المتصدرين'"), false);
});

test('jobs section keeps one canonical job-list command', () => {
  const jobs = SON_COMMAND_CATALOG.find(section => section.id === 'section-6');
  assert.ok(jobs?.commands.includes('.وظائف'));
  assert.equal(SON_COMMANDS.includes('.فرص العمل'), false);
  assert.equal(SON_COMMANDS.includes('.قائمة الوظائف'), false);
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/jobs.js'), 'utf8');
  assert.ok(source.includes("if (text === '.وظائف')"));
  assert.equal(source.includes("text === '.فرص العمل'"), false);
  assert.equal(source.includes("text === '.قائمة الوظائف'"), false);
});


test('farm section keeps one command for each identical overview and collection action', () => {
  const farmSection = SON_COMMAND_CATALOG.find(section => section.id === 'section-7');
  for (const command of ['.المزرعة', '.محصولي', '.جمع المنتجات']) assert.ok(farmSection?.commands.includes(command));
  for (const duplicate of ['.أرضي', '.مخزن المزرعة', '.حالة المحاصيل', '.منتجات الحيوانات']) assert.equal(SON_COMMANDS.includes(duplicate), false, duplicate);
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/farm.js'), 'utf8');
  assert.ok(source.includes("text === '.المزرعة'"));
  assert.ok(source.includes("text === '.محصولي'"));
  assert.ok(source.includes("text === '.جمع المنتجات'"));
});


test('store, projects, and ranks expose one canonical command per repeated action', () => {
  const store = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/store.js'), 'utf8');
  const projects = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/projects.js'), 'utf8');
  const ranks = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ranks/ranks.js'), 'utf8');
  assert.ok(store.includes("command === '.المتجر'"));
  assert.ok(store.includes("command==='.إحصائيات مشترياتي'"));
  assert.equal(store.includes("command==='.فاتورتي'"), false);
  for (const alias of ["command === '.متجر'", "command === '.مشتريات'", "command === '.املاكي'", "command === '.أملاكي'", "command === '.مخزني'", "command === '.تأكيد_شراء'", "command === '.الغاء_شراء'", "command.startsWith('.متجر_اضافة')"]) assert.equal(store.includes(alias), false, alias);
  assert.ok(projects.includes("text === '.المشاريع'"));
  assert.equal(projects.includes("text === '.مشاريع'"), false);
  assert.ok(ranks.includes("cmd === '.رتب'"));
  assert.equal(ranks.includes("cmd === '.الرتب'"), false);
  assert.equal(ranks.includes("cmd === '.لقبه'"), false);
  const general = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
  const mainMenu = general.slice(0, general.indexOf('const LEGACY_COMMAND_SECTIONS'));
  assert.equal(mainMenu.includes('.محفظه'), false, 'retired wallet alias must not appear in the menu');
});


test('existing security, stats, AI, prayer, and Quran handlers are enabled in their sections', () => {
  const groupSection = SON_COMMAND_SECTIONS.find(item => item.id === 'section-10');
  assert.ok(groupSection?.commands.includes('.طلبات'));
  assert.ok(fs.readFileSync(path.join(root, 'whatsapp-bot/commands/group/sonGroupManagementCommands.js'), 'utf8').includes("command==='.طلبات'"));
  const groups = [
    ['section-11', ['.منع التكرار تشغيل','.منع التكرار إيقاف','.منع الكلمات تشغيل','.منع الكلمات إيقاف','.قائمة الكلمات الممنوعة','.إضافة كلمة ممنوعة','.حذف كلمة ممنوعة','.قفل الدعوات','.فتح الدعوات','.قفل الملفات','.فتح الملفات','.وضع الطوارئ']],
    ['section-12', ['.بحث عضو','.معلومات المشرف','.سجل تغييرات المجموعة','.إحصائيات الرسائل']],
    ['section-16', ['.اختصار نص','.تدقيق لغوي','.توليد عنوان','.نقاط رئيسية','.جدول من نص','.تنسيق نص']],
    ['section-17', ['.أذكار بعد الصلاة','.تذكير الأذكار تشغيل','.تذكير الأذكار إيقاف']],
    ['section-18', ['.تفسير آية','.حديث اليوم']]
  ];
  for (const [id, commands] of groups) {
    const section = SON_COMMAND_SECTIONS.find(item => item.id === id);
    assert.ok(section, id + ' must exist');
    for (const command of commands) {
      assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
      assert.ok(section.commands.includes(command), command + ' must be visible');
    }
  }
  const security = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/security/sonGroupSecurityCommands.js'), 'utf8');
  const stats = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/stats/sonCommunityCommands.js'), 'utf8');
  const ai = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ai/ai.js'), 'utf8');
  const islamic = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/islamic/sonIslamicCommands.js'), 'utf8');
  const quran = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/islamic/islamic.js'), 'utf8');
  for (const command of groups[0][1]) assert.ok(security.includes(command), command + ' must have a security handler');
  for (const command of groups[1][1]) assert.ok(stats.includes(command), command + ' must have a stats handler');
  for (const command of groups[2][1]) assert.ok(ai.includes(command), command + ' must have an AI handler');
  for (const command of groups[3][1]) assert.ok(islamic.includes(command), command + ' must have an Islamic handler');
  assert.ok(islamic.includes('.حديث اليوم'));
  assert.ok(quran.includes('.تفسير آية'));
});


test('existing jobs, farm, and rank handlers are visible in their catalog sections', () => {
  const jobs = SON_COMMAND_SECTIONS.find(item => item.id === 'section-6');
  const farm = SON_COMMAND_SECTIONS.find(item => item.id === 'section-7');
  const ranks = SON_COMMAND_SECTIONS.find(item => item.id === 'section-3');
  for (const command of ['.إلغاء التقديم','.ساعات العمل','.إجازة','.طلب إجازة','.سجل الرواتب']) assert.ok(jobs?.commands.includes(command), command);
  for (const command of ['.علاج حيوان','.بيع حيوان','.مخزون الأعلاف','.شراء أعلاف']) assert.ok(farm?.commands.includes(command), command);
  for (const command of ['.منح لقب','.سحب لقب']) assert.ok(ranks?.commands.includes(command), command);
  const jobsSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/jobs.js'), 'utf8');
  const farmSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/farm.js'), 'utf8');
  const rankSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ranks/ranks.js'), 'utf8');
  for (const command of ['.إلغاء التقديم','.ساعات العمل','.إجازة','.طلب إجازة','.سجل الرواتب']) assert.ok(jobsSource.includes(command));
  for (const command of ['.علاج حيوان','.بيع حيوان','.مخزون الأعلاف','.شراء أعلاف']) assert.ok(farmSource.includes(command));
  assert.ok(rankSource.includes("trimmed.startsWith('.منح لقب')"));
  assert.ok(rankSource.includes("trimmed.startsWith('.سحب لقب')"));
});

test('SON interactive sections expose only commands registered to implementation handlers', () => {
  assert.equal(SON_COMMAND_SECTIONS.length, 74);
  const visible = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  assert.equal(new Set(visible).size, visible.length);
  assert.ok(visible.every(command => SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.ok(visible.includes('.تحميل'));
  assert.ok(visible.includes('.بحث صور'));
  assert.ok(visible.includes('.يوغي'));
  assert.ok(visible.includes('.تنصيب'));
  assert.ok(visible.includes('.ملاحظاتي'));
  assert.ok(SON_COMMAND_SECTIONS.some(section => section.id === 'section-74'));
  assert.match(menuSource, /if \(!section\.commands\.length\)/, 'empty sections must not send an empty interactive list');
  assert.match(menuSource, /const pendingCommands = catalogCommands\.filter/);
  assert.match(menuSource, /const availableElsewhere = catalogCommands\.filter/);
  assert.match(menuSource, /أوامر مسجلة لكنها غير مفعلة/);
  assert.match(menuSource, /أوامر مفعلة وموجودة في أقسام أخرى/);
  assert.match(menuSource, /pendingCommands\.map/);
  assert.match(menuSource, /if \(!commands\.length\)/, 'permission filtering must not send an empty list');
  assert.ok(menuSource.includes("id: '.نظام الازرار قسم نص'"), 'hybrid menu mode must be selectable');
  assert.match(menuSource, /menuMode === 'text' \|\| menuMode === 'buttons_text'/, 'hybrid mode must send section commands as text');
  assert.match(handlerSource, /catalogCommands = SON_COMMAND_CATALOG\.flatMap/);
  assert.match(handlerSource, /الأمر .* غير موجود/);
});

test('text and personal productivity utilities are registered and visible', () => {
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
  const visible = new Set(SON_COMMAND_SECTIONS.flatMap(section => section.commands));
  for (const command of commands) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(visible.has(command), command + ' must be visible in a section');
    assert.ok(extraToolsSource.includes(command), command + ' must have an implementation route');
  }
  assert.match(extraToolsSource, /sonTextUtility/);
  assert.match(extraToolsSource, /sonPersonalTools/);
  assert.match(extraToolsSource, /jid\.endsWith\('@g\.us'\)/, 'personal notes and tasks must stay private');
});

test('extended text and numeric utility commands remain registered to their implementation routes', () => {
  const commands = [
    '.استخراج الروابط','.استخراج الأرقام','.استخراج الإيميلات','.استخراج الهاشتاقات',
    '.استخراج المنشنات','.استخراج الإيموجي','.حذف الإيموجي','.عكس ترتيب الكلمات',
    '.ترتيب الكلمات','.حذف الكلمات المكررة','.عد الكلمات المكررة','.أطول كلمة',
    '.أقصر كلمة','.تحويل النص لأحرف كبيرة','.تحويل النص لأحرف صغيرة',
    '.تبديل حالة الأحرف','.حذف علامات الترقيم','.تنسيق قائمة','.حذف التكرار من قائمة',
    '.ترتيب أرقام','.جمع أرقام','.متوسط أرقام','.وسيط أرقام','.منوال أرقام',
    '.أكبر رقم','.أصغر رقم','.مدى الأرقام','.تحويل حرارة','.تحويل طول',
    '.تحويل وزن','.تحويل بيانات'
  ];
  for (const command of commands) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
    assert.ok(extraToolsSource.includes(command), command + ' must be routed');
  }
  assert.match(extraToolsSource, /sonExtendedTextUtility/);
  assert.match(extraToolsSource, /sonExtendedNumbers/);
});

test('implemented SON feature families remain connected to their existing handlers', () => {
  for (const [command, file, route] of [
    ['.وظائف', 'whatsapp-bot/commands/economy/jobs.js', 'jobsCommand'],
    ['.المزرعة', 'whatsapp-bot/commands/economy/farm.js', 'farmCommand'],
    ['.المتجر', 'whatsapp-bot/commands/economy/store.js', 'storeCommand'],
    ['.مسابقة', 'whatsapp-bot/commands/competitions/competition.js', 'competitionCommand'],
    ['.بنك', 'whatsapp-bot/commands/economy/economy.js', 'economyCommand'],
    ['.رتب', 'whatsapp-bot/commands/ranks/ranks.js', 'rankCommand']
  ]) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(source.includes(command), command + ' must be recognized by ' + file);
    assert.ok(handlerSource.includes(route), route + ' must remain in command routing');
  }
});

test('legacy aliases are not counted as separate catalogue commands', () => {
  for (const alias of ['.الاوامر','.رئيسيه','.مساعدة','.الساعة','.تقدم العمل','.خبرة العمل','.موعد الراتب','.دورات','.طلبات التوظيف','.شهادة','.تغيير المدينة','.دعاء عشوائي','.أعلى متفاعل','.ترتيب النشاط']) {
    assert.equal(SON_COMMANDS.includes(alias), false, alias + ' remains a handler alias');
  }
  assert.equal(SON_COMMANDS.includes('.تقييم العمل'), false);
  assert.ok(SON_COMMANDS.includes('.أفضل الموظفين'));
  assert.ok(SON_COMMANDS.includes('.سجل مهام الموظف'));
  const jobsSection = SON_COMMAND_SECTIONS.find(section => section.id === 'section-6');
  assert.ok(jobsSection?.commands.includes('.أفضل الموظفين'));
  assert.ok(jobsSection?.commands.includes('.سجل مهام الموظف'));
  assert.ok(SON_COMMANDS.includes('.رفض وظيفة'));
  assert.ok(SON_COMMANDS.includes('.دعاء'));
  assert.ok(SON_RETIRED_LEGACY_COMMANDS instanceof Set);
  for (const alias of ['.محفظة', '.محفظه', '.رصيدي', '.كشف حساب', '.ميزانيتي', '.مصروفاتي', '.دخلي', '.نقاطي المالية']) {
    assert.ok(SON_RETIRED_LEGACY_COMMANDS.has(alias), alias + ' must be retired as a duplicate bank view');
    assert.equal(SON_COMMANDS.includes(alias), false, alias + ' must not be counted in the canonical catalogue');
  }
  assert.ok(SON_COMMAND_SECTIONS.some(section => section.commands.includes('.بنك')));
  const storeSection = SON_COMMAND_SECTIONS.find(section => section.id === 'section-5');
  assert.ok(storeSection?.commands.includes('.إحصائيات مشترياتي'));
  assert.equal(SON_COMMANDS.includes('.فاتورتي'), false);
  assert.ok(SON_COMMAND_SECTIONS.some(section => section.commands.includes('.سجل المعاملات')));
});

test('command audit batch 1 routes every missing catalog command in sections 1-7', () => {
  const rankSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ranks/ranks.js'), 'utf8');
  const jobsSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/jobs.js'), 'utf8');
  const farmSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/farm.js'), 'utf8');
  for (const command of ['.منح لقب', '.سحب لقب']) assert.ok(rankSource.includes(command), command + ' must be routed');
  for (const command of ['.إلغاء التقديم', '.ساعات العمل', '.إجازة', '.طلب إجازة', '.سجل الرواتب', '.أفضل الموظفين', '.سجل مهام الموظف', '.رفض وظيفة']) assert.ok(jobsSource.includes(command), command + ' must be routed');
  assert.equal(jobsSource.includes("text === '.قائمة الوظائف'"), false, 'duplicate job-list alias must be retired');
  for (const command of ['.علاج حيوان', '.بيع حيوان', '.مخزون الأعلاف', '.شراء أعلاف']) assert.ok(farmSource.includes(command), command + ' must be routed');
  for (const duplicate of ["text === '.أرضي'", "text === '.مخزن المزرعة'", "text === '.حالة المحاصيل'", "text === '.منتجات الحيوانات'"]) assert.equal(farmSource.includes(duplicate), false, duplicate + ' must be retired');
  assert.match(handlerSource, /jobsCommand\(sock, m, text\)/);
  assert.match(handlerSource, /farmCommand\(sock, m, text\)/);
  assert.match(handlerSource, /rankCommand\(sock, m, text/);
});

test('batch one aliases and farm feed accounting stay executable', () => {
  const rankSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ranks/ranks.js'), 'utf8');
  const jobsSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/jobs.js'), 'utf8');
  const farmSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/economy/farm.js'), 'utf8');
  assert.match(rankSource, /replace\(\/\\D\/g, ''\)/);
  assert.equal(jobsSource.includes("text === '.قائمة الوظائف'"), false);
  assert.match(farmSource, /animal\.healthCheckedAt = now/);
  assert.match(farmSource, /feedUsed: paidCost \? 0 : farm\.animals\.length/);
});

test('invite protection regex matches WhatsApp invite URLs and emergency mode overrides normal protection disable', () => {
  const filter = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/security/filter.js'), 'utf8');
  assert.ok(filter.includes('whatsapp') && filter.includes('invite'), 'invite host must remain in the link filter');
  assert.ok(filter.indexOf('if (group.emergencyMode') < filter.indexOf('if (group.protectionEnabled === false)'));
});

test('command audit batch 2 wires group security and community statistics commands', () => {
  const security = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/security/sonGroupSecurityCommands.js'), 'utf8');
  const filter = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/security/filter.js'), 'utf8');
  const community = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/stats/sonCommunityCommands.js'), 'utf8');
  for (const command of ['.منع التكرار تشغيل','.منع الكلمات تشغيل','.قائمة الكلمات الممنوعة','.إضافة كلمة ممنوعة','.حذف كلمة ممنوعة','.قفل الدعوات','.قفل الملفات','.وضع الطوارئ']) assert.ok(security.includes(command), command + ' must be routed');
  assert.match(filter, /group\.blockedWords/);
  assert.match(filter, /group\.repeatProtectionEnabled/);
  for (const command of ['.بحث عضو','.معلومات المشرف','.سجل تغييرات المجموعة','.إحصائيات الرسائل']) assert.ok(community.includes(command), command + ' must be routed');
});

test('command audit batch 3 routes AI text tools and Islamic reminders', () => {
  const ai = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/ai/ai.js'), 'utf8');
  const islamic = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/islamic/sonIslamicCommands.js'), 'utf8');
  const reminders = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/prayer/prayer.js'), 'utf8');
  const quran = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/islamic/islamic.js'), 'utf8');
  for (const command of ['.اختصار نص','.تدقيق لغوي','.توليد عنوان','.نقاط رئيسية','.جدول من نص','.تنسيق نص']) assert.ok(ai.includes(command), command + ' must be routed');
  for (const command of ['.مواقيت الصلاة','.أذكار بعد الصلاة','.تذكير الأذكار تشغيل','.تذكير الأذكار إيقاف','.حديث اليوم']) assert.ok(islamic.includes(command), command + ' must be routed');
  assert.match(reminders, /settings\.adhkarEnabled/);
  assert.match(quran, /trimmed === '\.تفسير آية'/);
});

test('sections 21–24 commands are routed to their dedicated handlers', () => {
  const catalog = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/commandCatalog.js'), 'utf8');
  const handler = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
  const modules = [
    ['community/sonEmpireCommands.js', 'sonEmpireCommand', '.الإمبراطورية'],
    ['study/sonStudyCommands.js', 'sonStudyCommand', '.مذاكرة'],
    ['documents/sonDocumentCommands.js', 'sonDocumentCommand', '.دفتر'],
    ['scheduler/sonScheduleCommands.js', 'sonScheduleCommand', '.جدولي']
  ];
  for (const [file, fn, sample] of modules) {
    const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands', file), 'utf8');
    assert.ok(source.includes(sample), sample + ' must be declared in its module');
    assert.ok(handler.includes(fn + '(sock, m, text)'), fn + ' must be called by the command handler');
  }
  for (const command of ['.تأسيس إمبراطورية','.اختبرني','.دفتر جديد','.تذكير متكرر']) assert.ok(catalog.includes(command), command + ' must remain catalogued');
});

test('legacy empire records are normalized before member and alliance views', () => {
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/community/sonEmpireCommands.js'), 'utf8');
  for (const field of ['members','sections','invitations','requests','alliances']) {
    assert.match(source, new RegExp('empire\\.' + field + ' = Array.isArray\\(empire\\.' + field));
  }
});

test('scheduled group broadcasts are restricted to group admins', () => {
  const source = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/scheduler/sonScheduleCommands.js'), 'utf8');
  assert.match(source, /if \(jid\.endsWith\('@g\.us'\)\)/);
  assert.match(source, /sock\.groupMetadata\(jid\)/);
  assert.match(source, /جدولة الرسائل داخل المجموعات متاحة للمشرفين فقط/);
});

test('install and info access codes are consumed under an exclusive shared-store lock', () => {
  const install = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/install/installAccess.js'), 'utf8');
  const info = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/install/infoAccess.js'), 'utf8');
  for (const source of [install, info]) {
    assert.match(source, /openSync\(lock, 'wx'\)/);
    assert.match(source, /renameSync\(temp, file\)/);
    assert.match(source, /fs\.unlinkSync\(lock\)/);
  }
  assert.match(install, /return withStoreLock\(\(\) =>/);
  assert.equal((info.match(/return withStoreLock\(\(\) =>/g) || []).length, 2);
});

test('section 20 install commands stay routed through the admin command module', () => {
  const missing = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/developer/sonMissingCommands.js'), 'utf8');
  const handler = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/commandHandler.js'), 'utf8');
  const messageHandler = fs.readFileSync(path.join(root, 'whatsapp-bot/handlers/messageHandler.js'), 'utf8');
  for (const command of ['.ارقام البوت','.تحديد الرقم الأساسي','.صلاحيات الرقم','.فصل الرقم','.مزامنة الأرقام','.مساعدة التنصيب']) assert.ok(missing.includes(command), command);
  assert.match(handler, /sonMissingCommand\(sock, m, text\)/);
  assert.match(messageHandler, /\['\.تنصيب', '\.تنصيب رقم'\]\.includes\(text\.trim\(\)\)/, 'public number-install commands must be handled by the dedicated pairing flow');
  assert.match(messageHandler, /pendingAuthorityVerifications\.set\(installSenderNumber/);
  assert.match(messageHandler, /type: 'install-secondary'/);
});

test('sections 25–28 keep every catalog command connected to its dedicated implementation', () => {
  const groups = [
    { id: 'section-25', files: ['whatsapp-bot/commands/group/sonPollCommands.js'], route: 'sonPollCommand' },
    { id: 'section-26', files: ['whatsapp-bot/commands/group/sonAnnouncementCommands.js','whatsapp-bot/commands/group/sonEditorialCommands.js'], routes: ['sonAnnouncementCommand','sonEditorialCommand'] },
    { id: 'section-27', files: ['whatsapp-bot/commands/community/sonMembershipCommands.js','whatsapp-bot/commands/community/sonAccessPolicyCommands.js'], routes: ['sonMembershipCommand','sonAccessPolicyCommand'] },
    { id: 'section-28', files: ['whatsapp-bot/commands/stats/sonReportCommands.js'], route: 'sonReportCommand' }
  ];
  for (const group of groups) {
    const section = SON_COMMAND_SECTIONS.find(item => item.id === group.id);
    assert.ok(section, group.id + ' must exist');
    const sources = group.files.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
    for (const command of section.commands) {
      assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
      assert.ok(sources.some(source => source.includes(command)), command + ' must be implemented in its feature module');
    }
    for (const route of group.routes || [group.route]) assert.ok(handlerSource.includes(route + '(sock, m, text)'), route + ' must remain routed');
  }
});

test('polls, announcements, membership and reports retain role-based group authorization', () => {
  const files = [
    'whatsapp-bot/commands/group/sonPollCommands.js',
    'whatsapp-bot/commands/group/sonAnnouncementCommands.js',
    'whatsapp-bot/commands/community/sonMembershipCommands.js',
    'whatsapp-bot/commands/community/sonAccessPolicyCommands.js',
    'whatsapp-bot/commands/stats/sonReportCommands.js'
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /groupMetadata|isGroupAdmin|isAdmin|isDeveloper/);
  }
});

test('sections 29–32 connect text, support, preferences and productivity commands to handlers', () => {
  const groups = [
    { id: 'section-29', files: ['whatsapp-bot/commands/main/sonTextCatalogCommands.js','whatsapp-bot/commands/main/extraTools.js'], routes: ['sonTextCatalogCommand'] },
    { id: 'section-30', files: ['whatsapp-bot/commands/support/sonHelpCenterCommands.js','whatsapp-bot/commands/support/sonSupportTicketCommands.js'], routes: ['sonHelpCenterCommand','sonSupportTicketCommand'] },
    { id: 'section-31', files: ['whatsapp-bot/commands/users/sonUserPreferenceCommands.js'], routes: ['sonUserPreferenceCommand'] },
    { id: 'section-32', files: ['whatsapp-bot/commands/users/sonProductivityCommands.js','whatsapp-bot/commands/users/sonDailyDashboardCommands.js'], routes: ['sonProductivityCommand','sonDailyDashboardCommand'] }
  ];
  for (const group of groups) {
    const section = SON_COMMAND_SECTIONS.find(item => item.id === group.id);
    assert.ok(section, group.id + ' must exist');
    const sources = group.files.map(file => fs.readFileSync(path.join(root, file), 'utf8'));
    for (const command of section.commands) {
      assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered');
      assert.ok(sources.some(source => source.includes(command)), command + ' must have a dedicated implementation');
    }
    for (const route of group.routes) assert.ok(handlerSource.includes(route + '(sock, m, text)'), route + ' must remain routed');
  }
});

test('personal notes, preferences and productivity data are scoped to the sender', () => {
  const files = [
    'whatsapp-bot/commands/users/sonUserPreferenceCommands.js',
    'whatsapp-bot/commands/users/sonProductivityCommands.js',
    'whatsapp-bot/commands/users/sonDailyDashboardCommands.js'
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.match(source, /getUser\(sender\)/);
  }
});

test('first-100 home alias opens the main section', () => {
  assert.match(handlerSource, /\['\.رئيسيه', 'section-1'\]/);
});

test('admin and developer-only controls stay restricted in the section model', () => {
  assert.match(menuSource, /adminOnly: index === 9 \|\| index === 10/);
  assert.match(menuSource, /developerOnly: index === 18/);
  assert.match(menuSource, /developerCommands: index === 19/);
  assert.match(menuSource, /visibleSectionCommands/);
  assert.ok(menuSource.includes('canAccessSection'));
  assert.ok(menuSource.includes('(!section.adminOnly || access.canAdmin)'));
  assert.ok(menuSource.includes('(!section.developerOnly || access.isDeveloper || access.isOwner)'));
  assert.match(menuSource, /buildSonSectionRows\(access\)/);
  assert.ok(menuSource.includes('SON_COMMAND_SECTIONS.flatMap((section,index) => canAccessSection'), 'all accessible sections must remain visible and keep their original labels');
  assert.doesNotMatch(menuSource, /أوامر متوافقة مع الإصدارات القديمة/);
});

test('main menu distinguishes active commands from the full catalog total', () => {
  assert.match(menuSource, /const count = countHubCommands\(SON_COMMAND_SECTIONS, access\)/);
  assert.match(menuSource, /الأوامر المتاحة حاليًا:/);
  assert.match(menuSource, /إجمالي الأوامر المسجلة:/);
  assert.match(menuSource, /SON_COMMAND_COUNT/);
});

test('.اوامر keeps sections as a list selector and developer/info as quick replies', () => {
  const hubStart = menuSource.indexOf('async function sendSonHub(');
  const hubEnd = menuSource.indexOf('async function sendDeveloperAccounts(', hubStart);
  const hubSource = menuSource.slice(hubStart, hubEnd);
  assert.match(hubSource, /const sections = buildSonSectionRows\(access\)/);
  assert.match(hubSource, /name: 'single_select'/);
  assert.match(hubSource, /title: '❨ 📚 جميع الأقسام ❩'/);
  assert.match(hubSource, /name: 'quick_reply'/);
  assert.match(hubSource, /display_text: '⚙️ المطور'/);
  assert.match(hubSource, /display_text: 'ℹ️ معلومات البوت'/);
  assert.match(hubSource, /id: '\.المطور'/);
  assert.match(hubSource, /id: '\.البوت'/);
  assert.match(hubSource, /nativeFlow: \{ buttons \}/);
  assert.match(hubSource, /footer: 'اختار من الأزرار تحت 🌖'/);
  assert.doesNotMatch(hubSource, /sendSonQuickReplies/);
});

test('section command views keep the original 333 layout without extra navigation bars', () => {
  assert.doesNotMatch(menuSource, /sendSonSectionNavigation/);
});

test('button settings accept Arabic command spelling variants and remain per linked bot number', () => {
  assert.match(menuSource, /normalizeButtonCommand/);
  for (const alias of ['.غير الازرار', '.غير ازرار', '.تغير الازرار', '.تغير ازرار', '.تغيير الازرار', '.تغيير ازرار']) {
    assert.ok(menuSource.includes(alias), alias + ' must open the button settings');
  }
  assert.ok(menuSource.includes('appearanceAuthorized(sender)'));
  assert.ok(menuSource.includes('saveSonMenuMode'));
  assert.ok(menuSource.includes('process.env.INSTANCE_NUMBER'));
});

test('SON section menus keep WhatsApp list rows within ten items per list section', () => {
  assert.match(menuSource, /for \(let i = 0; i < rows\.length; i \+= 10\)/);
  assert.match(menuSource, /rows: rows\.slice\(i, i \+ 10\)/);
  assert.match(menuSource, /name: 'single_select'/);
});

test('developer command audit counts only implemented commands inside the canonical catalogue', () => {
  assert.match(developerSource, /catalogCommands=\[\.\.\.new Set\(SON_COMMAND_CATALOG\.flatMap/);
  assert.match(developerSource, /const implemented=catalogCommands\.filter/);
  assert.match(developerSource, /const missing=catalogCommands\.filter/);
  assert.match(developerSource, /emptySections/);
  assert.match(developerSource, /completeSections/);
  assert.match(developerSource, /partialSections/);
  assert.match(developerSource, /الأقسام المنفذة جزئيًا/);
  assert.match(developerSource, /الأوامر الموصولة داخل الكتالوج/);
});

test('website link aliases are routed to the real public site URL, not a group invite', () => {
  assert.match(handlerSource, /import \{ publicSiteUrl \} from '\.\.\/\.\.\/src\/public-url\.js'/);
  assert.match(handlerSource, /\['\.رابط الموقع', '\.راب الموقع'\]/);
  assert.match(handlerSource, /publicSiteUrl\(\)/);
});

test('private group commands retain their originating group and expire stale menu context', () => {
  assert.match(handlerSource, /SON_MENU_ORIGIN_TTL/);
  assert.match(handlerSource, /SON_MENU_ORIGIN_MAX/);
  assert.match(handlerSource, /function getSonMenuOrigin/);
  assert.match(handlerSource, /isGroupScopedSonCommand\(sonText\)/);
  assert.match(handlerSource, /return commandHandler\(sock, groupMessage, text\)/);
  assert.ok(handlerSource.includes('sonLegacySectionMenuCommand(sock, m, sonText)'));
});


test('section 34 file and backup commands are implemented and routed', () => {
  const section = SON_COMMAND_SECTIONS.find(item => item.id === 'section-34');
  const fileCommands = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/files/sonFileManagerCommands.js'), 'utf8');
  const general = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/general.js'), 'utf8');
  assert.ok(section);
  for (const command of section.commands) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
    assert.ok(fileCommands.includes(command), command + ' must be handled by the file manager');
    assert.ok(general.includes(command), command + ' must be included in the visible command set');
  }
  for (const marker of [
    'createDatabaseBackup', 'listBackups()', 'saveDB(wrapper.database)',
    'backupTimerTick', 'isOwner(sender)', "own.shared = true", "own.shared = false"
  ]) assert.ok(fileCommands.includes(marker), marker + ' must exist in the implementation');
});


test('all 2027 canonical commands are implemented and appear exactly once in the menu', () => {
  const catalogCommands = SON_COMMAND_CATALOG.flatMap(section => section.commands);
  const visibleCommands = SON_COMMAND_SECTIONS.flatMap(section => section.commands);
  const catalogSet = new Set(catalogCommands);
  assert.equal(SON_COMMAND_COUNT, 2027);
  assert.equal(catalogCommands.length, 2027);
  assert.equal(catalogSet.size, 2027);
  assert.equal(visibleCommands.length, 2027);
  assert.equal(new Set(visibleCommands).size, 2027);
  assert.deepEqual(catalogCommands.filter(command => !SON_IMPLEMENTED_COMMANDS.has(command)), []);
  assert.deepEqual(catalogCommands.filter(command => !visibleCommands.includes(command)), []);
  assert.ok(visibleCommands.every(command => catalogSet.has(command)));
});

test('website configuration status is a distinct canonical command', () => {
  const catalogCommands = SON_COMMAND_CATALOG.flatMap(section => section.commands);
  const catalogSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/main/catalogCommands.js'), 'utf8');
  assert.ok(catalogCommands.includes('.حالة الموقع'));
  assert.match(catalogSource, /if\(cmd===\'\.حالة الموقع\'\)/);
  assert.match(catalogSource, /publicSiteUrl\(\)/);
});


test('YouTube access errors do not assume configured cookies are expired', () => {
  const mediaSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/downloads/mediaSearch.js'), 'utf8');
  assert.ok(mediaSource.includes("import { youtubeCookieArgs, youtubeCookieStatus } from './youtubeCookies.js';"));
  assert.ok(mediaSource.includes('cookieStatus.expired > 0'));
  assert.ok(mediaSource.includes('هذا لا يثبت انتهاءها'));
  assert.ok(!mediaSource.includes('غالبًا انتهت صلاحيتها'));
});

test('YouTube query commands use the dedicated video search and download flow before AI routing', () => {
  const downloadSource = fs.readFileSync(path.join(root, 'whatsapp-bot/commands/downloads/sonDownloadCommands.js'), 'utf8');
  assert.ok(downloadSource.includes("command==='.بحث يوتيوب' || (command==='.يوتيوب' && args"));
  assert.ok(downloadSource.includes('searchYouTubeVideos(args,20)'));
  assert.match(downloadSource, /items\.slice\(0,20\)\.map/);
  assert.ok(downloadSource.includes("lines.join('\\n\\n')"));
  assert.match(downloadSource, /await sock\.sendMessage\(jid,\{text:resultsMessage\}/);
  assert.doesNotMatch(downloadSource, /createYouTubeResultsSheet|for\(let offset=0;offset<lines\.length/);
  assert.ok(downloadSource.includes("command==='.يوتيوب' && isYouTubePageUrl(args)"));
  assert.ok(downloadSource.includes("command==='.يوتيوب' && !args"));
  assert.ok(!downloadSource.includes("'.يوتيوب':'YouTube'"));
  assert.ok(handlerSource.includes('Route media/download commands before the generic AI search handler'));
  assert.ok(handlerSource.includes('if (/^\\.(?:تحميل|يوتيوب'));
});

test('main SON menu uses a list selector for sections and quick replies for developer/info', () => {
  const hubStart = menuSource.indexOf('async function sendSonHub(');
  const hubEnd = menuSource.indexOf('async function sendDeveloperAccounts(', hubStart);
  assert.ok(hubStart >= 0 && hubEnd > hubStart, 'sendSonHub must exist');
  const hubSource = menuSource.slice(hubStart, hubEnd);
  assert.ok(hubSource.includes('const sections = buildSonSectionRows(access)'));
  assert.match(hubSource, /name: 'single_select'/);
  assert.match(hubSource, /title: '❨ 📚 جميع الأقسام ❩'/);
  assert.match(hubSource, /name: 'quick_reply'/);
  assert.match(hubSource, /display_text: '⚙️ المطور'/);
  assert.ok(hubSource.includes("id: '.المطور'"));
  assert.match(hubSource, /display_text: 'ℹ️ معلومات البوت'/);
  assert.ok(hubSource.includes("id: '.البوت'"));
  assert.doesNotMatch(hubSource, /sendSonQuickReplies/);
  assert.doesNotMatch(menuSource, /تجربة الكبسولة|generateWAMessageFromContent/);
});
