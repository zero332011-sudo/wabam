import os from 'node:os';
import { generateWAMessageFromContent } from 'baileys';

import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT, SON_COMMANDS } from './commandCatalog.js';
import { SON_TEAM_COMMANDS } from '../community/sonTeamCommands.js';
import { SON_ENTERTAINMENT_COMMANDS } from '../community/sonEntertainmentCommands.js';
import { SON_GROUP_MANAGEMENT_COMMANDS } from '../group/sonGroupManagementCommands.js';
import { SON_REPUTATION_COMMANDS } from '../community/sonReputationCommands.js';
import { SON_WORKSPACE_COMMANDS } from '../workspace/sonWorkspaceCommands.js';
import { SON_SERVICE_COMMANDS } from '../economy/sonServiceStoreCommands.js';
import { SON_EVENT_COMMANDS } from '../community/sonEventCommands.js';
import { SON_KNOWLEDGE_ADMIN_COMMANDS } from '../knowledge/sonKnowledgeAdminCommands.js';
import { SON_QUALITY_COMMANDS } from '../community/sonQualityCommands.js';
import { SON_COMMUNICATION_COMMANDS } from '../users/sonCommunicationCommands.js';
import { SON_DIAGNOSTIC_COMMANDS } from '../developer/sonDiagnosticCommands.js';
import { SON_TRANSLATION_COMMANDS } from '../knowledge/sonTranslationCommands.js';
import { SON_FIRST_100 } from './first100.js';
import { SON_SECOND_100 } from './second100.js';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { getTargetJid } from '../../utils/helpers.js';
import { ranks, config } from '../../config/settings.js';
import { isDeveloper, hasRankPermission, isOwner } from '../../utils/permissions.js';
import { showMedia, createVideoSticker, extractAudioFromVideo } from '../media/media.js';
import { sendGamesHtmlApp } from '../../games/chess.js';
import { mediaSearchCommand } from '../downloads/mediaSearch.js';
import { getPrayerSchedule } from '../prayer/prayer.js';
import { sendProfile } from '../profile/profile.js';
import { consumeInfoAccess } from '../install/infoAccess.js';
import { getUserTimeZone } from '../prayer/worldTime.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';
import { withSonMessageLinks, sonMessageLinkButtons, sendSonConfiguredImage } from '../developer/sonMissingCommands.js';
import { BOT_APPEARANCES, readBotMessageTheme, saveBotMessageAppearance } from '../../../src/bot-message-theme.js';
import { publicSiteUrl } from '../../../src/public-url.js';
import { readSonMenuMode, saveSonMenuMode } from '../../../src/son-menu-settings.js';
const currentBotAppearance = () => readBotMessageTheme(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER);
const appearanceAuthorized = sender => isDeveloper(sender) || isOwner(sender);
async function sendAppearanceMenu(sock, jid, sender, quoted) {
  if (!appearanceAuthorized(sender)) {
    await sock.sendMessage(jid, { text: '⛔ أمر .مظهر متاح للمطور أو لصاحب الرقم الذي تم ربطه كجهة صلاحية لهذا الرقم الفرعي فقط.' }, { quoted });
    return;
  }
  const active = currentBotAppearance();
  await sock.sendMessage(jid, {
    text: [active.header, '🛠️ 『 هوية البوت 』', 'المظهر المعتمد: SON BOT', 'تم توحيد رسائل هذا الرقم على هوية SON بدون مظاهر أنمي.', '', 'لإعادة تطبيق الهوية الموحدة اكتب: .مظهر son', active.footer].join('\n')
  }, { quoted });
}

function formatPrayerTime(value) {
  const [h, m] = String(value).slice(0, 5).split(':').map(Number);
  const suffix = h >= 12 ? 'مساءً' : 'صباحًا';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

function cairoDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

const menuFrame = (title, subtitle, sections, botName = 'SON BOT') => {
  const appearance = currentBotAppearance();
  return [
    `✨ ${botName}`,
    '',
    `📌 ${title}`,
    subtitle ? `💬 ${subtitle}` : '',
    '━━━━━━━━━━━━',
    ...sections.flatMap((section, index) => [
      `${section.icon} ${section.title}`,
      ...section.lines.map(line => line.startsWith('• ') ? line : `  ${line}`),
      ...(index < sections.length - 1 ? [''] : [])
    ]),
    '',
  ].filter(Boolean).join('\n');
};

const commandHub = (botName, access = {}) => {
  const lines = ['🏠 .رئيسيه', '🔎 .بحث', '🎞️ .وسائط', '🎮 .الالعاب', '🖥️ .انمي', '🏦 .بنك', '📖 .قرآن'];
  if (access.canAdmin) lines.splice(1, 0, '🛡️ .اداره');
  if (access.isDeveloper) lines.push('⚙️ .المطور', '📦 .النسخ الاحتياطي');
  return menuFrame('القائمة الرئيسية', 'القوائم المتاحة حسب صلاحيتك', [
    { icon: '📋', title: 'أقسام SON BOT', lines }
  ], botName);
};

const mainMenu = botName => menuFrame('القائمة الرئيسية', 'أوامر الأعضاء والخدمات العامة', [
  { icon: '🎮', title: 'SON GAME', lines: [
    '🎮 .الالعاب', '⭐ .المهام', '🏆 .مسابقة [1-10]', '✍️ .اجابة اسم الإجابة',
    '💍 .زواج', '💔 .طلاق'
  ] },
  { icon: '🖥️', title: 'SON ANIME', lines: [
    '🖥️ .انمي', '📚 .حلقات اسم الأنمي|اسم القسم', '▶️ .حلقه اسم الأنمي|اسم القسم|رقم الحلقة',
    '❓ .سؤال', '✍️ .اجابة اسم الشخصية',
    '🌐 ' + publicSiteUrl('anime.html')
  ] },
  { icon: '👤', title: 'ملفك الشخصي', lines: [
    '🏷️ .لقب', '✏️ .لقبي اللقب', '👤 .بروفايل', '🖼️ .تعديل بروفايل',
    'ℹ️ .معلومات', '🟢 .حاله', '🌍 .توقيت', '🕒 .وقتي'
  ] },
  { icon: '💰', title: 'البنك والمتجر', lines: [
    '🏦 .بنك', '💸 .تحويل 40 @شخص',
    '🛒 .المتجر', '📦 .ممتلكاتي'
  ] },
  { icon: '📖', title: 'القرآن والصلاة', lines: [
    '📖 .قرآن', '📚 .تفسير 2:255',
    '📜 .سوره الفاتحة', '📿 .حديث', '🤲 .دعاء', '🤲 .دعاء عشوائي',
    '🔔 .تذكير الصلاة تشغيل | .تذكير الصلاة إيقاف'
  ] },
  { icon: '🎞️', title: 'الوسائط', lines: [
    '🖼️ .ملصق — بالرد على صورة أو وسيط', '🎧 .ملصق صوت — بالرد على مقطع صوتي', '🎧 .استخراج صوت — بالرد على فيديو',
    '🔎 .وسائط صورة كلمة البحث', '🎵 .صوت كلمة البحث', '🎬 .فيديو كلمة البحث'
  ] },
  { icon: '🤖', title: 'الذكاء الاصطناعي والبحث', lines: [
    '🤖 .ذكاء', '🌒 .استرا تشغيل | .استرا إيقاف', '🔎 .بحث سؤالك'
  ] },
  { icon: '📈', title: 'التفاعل والإنجازات', lines: [
    '⭐ .نقاطي', '🏆 .متصدرين', '🎖️ .انجازاتي', '👑 .رتب', '🎁 .مكافأة'
  ] },
  { icon: '📜', title: 'قوانين المجموعة', lines: ['📜 .قوانين'] }
], botName);

const gamesMenu = botName => menuFrame('الألعاب والتحديات', 'اختر اللعبة المناسبة وابدأ التحدي', [
  { icon: '🎮', title: 'الألعاب المتاحة', lines: [
    '⭐ .المهام', '♟️ .شطرنج', '🎲 .لودو', '🧩 .احزر شخصية', '🕵️ .الجاسوس', '⭕ .اكس اوه', '🃏 .يوغي', '🛑 .انهاء', '↩️ .انسحب'
  ] }
], botName);


const LEGACY_COMMAND_SECTIONS = [

 {id:'home',title:'🌀 الرئيسية والخدمات',commands:['.اوامر','.الاوامر','.رئيسيه','.مساعدة','.عن البوت','.حاله','.وقت','.تاريخ','.اصدار','.معلومات البوت','.الخدمات','.القائمة','.رجوع','.الغاء','.تحديث القائمة','.بلاغ','.اقتراح','.ملاحظات','.الدعم','.اللغة','.عربي','.انجليزي','.معلومات الحساب','.سياسة البوت','.نسخة الأوامر']},
 {id:'profile',title:'👤 الملف الشخصي',commands:['.بروفايل','.معلوماتي','.لقبي','.لقب','.تغيير لقبي','.رتبتي','.عمري','.بلدي','.مدينتي','.نبذة','.تعديل النبذة','.حذف النبذة','.صورتي','.تغيير صورتي','.حسابي','.تاريخ انضمامي','.نشاطي','.إنجازاتي','.أوسمتي','.بطاقتي','.تقييم حسابي','.خصوصيتي','.إخفاء ملفي','.إظهار ملفي','.حذف بياناتي']},
 {id:'ranks',title:'⭐ الرتب والخبرة',developerCommands:['.إضافة خبرة','.خصم خبرة','.تصفير خبرة'],commands:['.رتب','.الخبرة','.مستواي','.ترتيبي','.لوحة الصدارة','.المتصدرين','.نقاطي','.إضافة خبرة','.خصم خبرة','.تصفير خبرة','.مكافأة مستوى','.استلام مكافأة مستوى','.سجل الخبرة','.إنجازات الرتب','.ترقية رتبتي','.رتبة العضو','.مقارنة الرتب','.مكافآت الرتب','.تحدي خبرة','.مهام الخبرة','.إنجاز يومي','.استلام إنجاز','.سجل الإنجازات','.أوسمة الرتب','.إحصائيات الرتب']},
 {id:'economy',title:'💰 الاقتصاد والبنك',commands:['.محفظة','.بنك','.إيداع','.سحب','.تحويل','.رصيدي','.نقاطي المالية','.يومي','.أسبوعي','.شهري','.مكافآتي','.سجل المعاملات','.آخر تحويل','.أعلى رصيد','.ثروتي','.قرض','.طلب قرض','.سداد قرض','.قروضي','.فوائد البنك','.استلام الفوائد','.ميزانيتي','.مصروفاتي','.دخلي','.كشف حساب']},

 {id:'jobs',title:'💼 الوظائف والعمل',commands:['.وظائف','.فرص العمل','.وظيفة اسم الوظيفة','.تقديم وظيفة اسم الوظيفة','.وظيفتي','.تقدم العمل','.خبرة العمل','.تقييم العمل','.مهام العمل','.مهمة العمل','.تنفيذ المهمة','.راتبي','.موعد الراتب','.استلام الراتب','.ترقية وظيفية','.تدريب','.دورات','.ترك الوظيفة','.رفض وظيفة','.سجل العمل','.طلبات التوظيف','.شهادة']},
 {id:'farm',title:'🌴 المزرعة',commands:['.المزرعة','.أرضي','.مخزن المزرعة','.بذور','.شراء بذور اسم المحصول عدد','.زراعة اسم المحصول','.سقي','.محصولي','.حصاد','.بيع المحصول','.حيوانات','.شراء حيوان اسم الحيوان','.إطعام','.منتجات الحيوانات','.جمع المنتجات','.بيع منتجات الحيوانات','.تطوير المزرعة','.توسعة الأرض','.دخل المزرعة','.سجل المزرعة']},
 {id:'projects',title:'🏢 المشاريع التجارية',commands:['.المشاريع','.مشاريعي','.شراء مشروع اسم المشروع','.اسم المشروع اسم المشروع | الاسم الجديد','.تطوير مشروع اسم المشروع','.دخل المشاريع','.استلام دخل المشاريع']},
 {id:'store',title:'🛒 المتجر والمشتريات',commands:['.متجر','.ممتلكاتي','.شراء رقم السلعة','.متجر اضافة السعر | السلعة | الإيموجي','.تأكيد شراء','.الغاء شراء']},
 {id:'games',title:'🎮 الألعاب',commands:['.الألعاب','.غرف','.اكس اوه','.اكس','.كس','.بكاسا','.الجاسوس','.شطرنج','.لودو','.يوغي','.مبارزة','.احزر شخصية','.لهب','.خمن','.جمن','.نهاء','.انسحب','.مشارك']},
 {id:'competition',title:'🏆 المسابقات والتحديات',commands:['.مسابقة','.مسابقه','.اجابة','.انهاء_مسابقة']},
 {id:'economyLegacy',title:'💰 توافق أوامر الاقتصاد القديمة',commands:['.محفظه','.تحويل مبلغ @عضو']},
 {id:'ranksLegacy',title:'⭐ أوامر الرتب المتوافقة',commands:['.تعديل بروفايل','.لقبه','.ترقيه']},
 {id:'community',title:'📜 خدمات الأعضاء',commands:['.قوانين','.متصدرين','.انجازاتي','.مكافأة']},
 {id:'admin',title:'🛡️ إدارة المجموعة',adminOnly:true,commands:['.الباقه','.تحقق','.تحديد الأساسي','.تحديد الاستقبال','.تعديل القوانين','.ترحيب تشغيل','.رابط','.ممنوعات']}
];


const SON_COMMAND_ICONS = ['🌀','👤','⭐','💰','🛒','💼','🌴','🎮','🏆','👥','🛡️','📊','📥','🎵','🎌','🤖','🕌','📖','👑','📱'];
const SON_COMPETITION_COMMANDS = [
  '.المسابقات','.مسابقة','.اشتراك مسابقة','.انسحاب مسابقة','.نتائج المسابقات','.الفائزون',
  '.تحديات','.تحدي','.تحدي صديق','.قبول تحدي','.رفض تحدي','.تحدياتي','.إنهاء تحدي',
  '.نتيجة تحدي','.تحدي يومي','.تحدي أسبوعي','.تقدم التحدي','.مكافأة التحدي',
  '.ترتيب المسابقة','.جوائز المسابقة','.سجل المسابقات','.تحديات المجموعة',
  '.مشاركة النتيجة','.إحصائيات التحديات','.قوانين المسابقة','.سؤال','.اجابة'
];
const SON_GROUP_COMMANDS = [
  '.طلبات',
  '.اداره','.رابط','.تحديد الأساسي','.تحديد الاستقبال','.تحقق','.تنظيف',
  '.تعديل القوانين','.قوانين','.تعديل الوصف','.طرد','.رفع مشرف',
  '.تنزيل مشرف','.منشن','.معلومات','.ترحيب تشغيل','.ترحيب إيقاف',
  '.رابط الأساسي','.تغير الاسم','.إبقاء','.قبول','.قبول الكل','.لعبي',
  '.لقبي في المجموعة','.رسالة المجموعة','.إعدادات المجموعة'
];
const SON_SECURITY_COMMANDS = [
  '.منع التكرار تشغيل','.منع التكرار إيقاف','.منع الكلمات تشغيل','.منع الكلمات إيقاف','.قائمة الكلمات الممنوعة','.إضافة كلمة ممنوعة','.حذف كلمة ممنوعة','.قفل الدعوات','.فتح الدعوات','.قفل الملفات','.فتح الملفات','.وضع الطوارئ',

  '.كتم','.فك كتم','.كتم الجروب','.فك الجروب',
  '.حماية','.حماية تشغيل','.حماية إيقاف','.انذار','.انذارات','.مسح انذارات',
  '.سبب الانذار','.سجل المخالفات','.رابط حماية تشغيل','.رابط حماية إيقاف',
  '.سبام تشغيل','.سبام إيقاف','.قفل الروابط','.فتح الروابط',
  '.قفل الوسائط','.فتح الوسائط','.قفل الملصقات','.فتح الملصقات',
  '.قفل الأوامر','.فتح الأوامر','.تقرير الحماية'
];
const SON_MEDIA_COMMANDS = [
  '.ملصق','.ملصقات','.ملصق متحرك','.ملصق نص','.ملصق دائري','.ملصق مربع',
  '.إضافة ملصق','.حذف ملصق','.ملصقاتي','.حزمة ملصقات',
  '.إيموجي','.إيموجي صورة','.تحويل صورة','.ضغط صورة','.معلومات صورة',
  '.قص صورة','.تدوير صورة','.دمج صور','.إطار صورة','.كتابة صورة',
  '.صورة عشوائية','.صورة شخصية','.تحويل صوت','.معلومات صوت','.تنسيق وسائط',
  '.ملصق أبيض وأسود','.ملصق بني','.ملصق ساطع','.ملصق داكن',
  '.ملصق معكوس','.ملصق مرآة','.ملصق ضبابي','.ملصق حاد',
  '.ملصق بارد','.ملصق دافئ','.ملصق ناعم','.ملصق ألوان'
];
const SON_DOWNLOAD_COMMANDS = [
  '.مكتبة وسائط','.بحث وسائط','.وسائط',
  '.تحميل','.يوتيوب','.فيديو','.صوت','.اغنيه','.أغنية','.اغنية','.بحث اغنية','.بحث أغنية','.بحث يوتيوب','.بحث فيديو','.بحث صوت',
  '.تيك توك','.انستجرام','.فيسبوك','.تويتر','.اكس','.ساوند كلاود','.سبوتيفاي',
  '.صورة','.بحث صور','.ملف','.معلومات الرابط','.فحص الرابط','.جودة',
  '.جودة تلقائية','.حجم الملف','.إلغاء التحميل','.سجل التحميلات','.مصادر التحميل',
  '.صوت انمي','.صوت دراغون بول','.صوت ألعاب','.صوت كرتون',
  '.صوت مضحك','.صوت رعب','.صوت طبيعة','.صوت مطر',
  '.صوت بحر','.صوت ريح','.صوت حيوانات','.صوت تنبيه'
];

const SON_ANIME_COMMANDS = [
  '.انمي','.انمي ن','.بحث انمي','.معلومات انمي','.قائمة الانمي','.أقسام الانمي',
  '.حلقات','.مواسم','.أفلام الانمي','.اختيار حلقة','.جودات الحلقة',
  '.رابط الحلقة','.بحث شخصية','.معلومات شخصية','.أفضل انمي','.أنميات جديدة',
  '.أنمي عشوائي','.تقييم انمي','.تقييماتي','.مفضلة الانمي','.إضافة للمفضلة',
  '.حذف من المفضلة','.تقدم المشاهدة','.استكمال المشاهدة','.معلومات الحلقة','.طلب انمي'
];
const SON_AI_COMMANDS = [
  '.اختصار نص','.تدقيق لغوي','.توليد عنوان','.نقاط رئيسية','.جدول من نص','.تنسيق نص',

  '.ذكاء','.بحث','.بحث ويب','.اسأل','.شرح','.تلخيص','.ترجمة','.تصحيح',
  '.إعادة صياغة','.كتابة','.فكرة','.قصة','.شخصية','.اسماء','.مصادر',
  '.مقارنة','.حلل نص','.لخص رابط','.سؤال وجواب','.مساعد برمجة',
  '.شرح كود','.فحص كود','.اقتراح كود','.إيقاف الذكاء','.حالة الذكاء'
];
const SON_PRAYER_COMMANDS = [
  '.أذكار بعد الصلاة','.تذكير الأذكار تشغيل','.تذكير الأذكار إيقاف',

  '.تذكير الصلاة تشغيل','.تذكير الصلاة إيقاف',
  '.مواقيت الصلاة','.تحديد البلد','.تحديد المدينة',
  '.الفجر','.الشروق','.الظهر','.العصر','.المغرب','.العشاء',
  '.الصلاة القادمة','.الوقت المتبقي للصلاة','.إعدادات الصلاة','.اتجاه القبلة',
  '.التاريخ الهجري','.رمضان','.أذكار الصباح','.أذكار المساء','.أذكار النوم',
  '.دعاء'
];
const SON_QURAN_COMMANDS = [
  '.تفسير آية','.حديث اليوم',

  '.قرآن','.سورة','.تفسير قرآن','.حديث','.أحاديث','.أدعية',
  '.سور','.آية','.بحث قرآن','.جزء','.صفحة قرآن','.استماع قرآن',
  '.قارئ','.قراء','.بحث حديث','.شرح حديث','.تسبيح',
  '.عداد التسبيح','.إعادة التسبيح','.ورد يومي','.إنجاز الورد',
  '.سجل الورد','.مصدر ديني'
];
const SON_DEVELOPER_COMMANDS = [
  '.نشر','.جروبات','.استخرج','.استخرجها','.مطور','.لوحة المطور',
  '.إحصائيات المطور','.إعدادات البوت','.حالة الاستضافة','.فحص البوت',
  '.فحص الأوامر','.قائمة المطورين','.إضافة مطور','.حذف مطور','.عرض',
  '.تحديث البوت','.إعادة تشغيل','.سجل الأخطاء','.بنج','.ram','.تغير الصلاحيات','.ترقيه',
  '.تنظيف ملفات مؤقتة','.صوره رساله','.اضافه روابط','.امر','.رابط رساله','.كود','.تحديد الرسائل',
  '.كوكيز يوتيوب','.تعيين كوكيز يوتيوب','.حذف كوكيز يوتيوب'
];
const SON_EMPIRE_COMMANDS = [
  '.الإمبراطورية','.تأسيس إمبراطورية','.تعديل الإمبراطورية','.المجلس','.القادة','.الأقسام',
  '.انضمام قسم','.مغادرة قسم','.أعضاء القسم','.تجنيد','.قبول انضمام','.رفض انضمام',
  '.طرد من المجتمع','.تحالف','.إنهاء تحالف','.التحالفات','.إعلان إمبراطورية'
];
const SON_STUDY_COMMANDS = [
  '.مذاكرة','.خطة مذاكرة','.جدول مذاكرة','.جلسة مذاكرة','.بدء مذاكرة','.إنهاء مذاكرة',
  '.وقت مذاكرة','.مواد دراسية','.إضافة مادة','.حذف مادة','.قائمة المواد','.واجباتي',
  '.واجب جديد','.تسليم واجب','.موعد واجب','.اختباراتي','.اختبار جديد','.موعد اختبار',
  '.مراجعة درس','.بطاقات مراجعة','.بطاقة جديدة','.اختبرني','.سؤال دراسي','.حل مسألة','.تقدم الدراسة'
];
const SON_DOCUMENT_COMMANDS = [
  '.دفتر','.دفتر جديد','.دفاتري','.فتح دفتر','.إغلاق دفتر','.صفحة جديدة','.صفحاتي',
  '.إضافة صفحة','.حذف صفحة','.بحث في الدفتر','.تصدير دفتر','.استيراد دفتر','.مسودة جديدة',
  '.مسوداتي','.فتح مسودة','.حفظ مسودة','.حذف مسودة','.قائمة المجلدات','.مجلد جديد',
  '.نقل ملف','.نسخ ملف','.إعادة تسمية ملف','.وصف ملف','.وسوم الملف','.بحث ملف'
];
const SON_SCHEDULE_COMMANDS = [
  '.جدولي','.موعد جديد','.مواعيدي','.تعديل موعد','.حذف موعد','.تأكيد موعد','.إلغاء موعد',
  '.تذكير جديد','.تذكيراتي','.تعديل تذكير','.حذف تذكير','.تذكير متكرر','.إيقاف تذكير',
  '.استئناف تذكير','.مؤقت','.إيقاف المؤقت','.منبه','.منبهاتي','.تعديل منبه','.حذف منبه',
  '.جدولة رسالة','.رسائلي المجدولة','.تعديل رسالة مجدولة','.حذف رسالة مجدولة','.تقويم'
];
const SON_POLL_COMMANDS = [
  '.استطلاع','.استطلاع جديد','.تصويت','.تصويت جديد','.خيارات التصويت','.إضافة خيار تصويت',
  '.حذف خيار تصويت','.فتح التصويت','.إغلاق التصويت','.نتيجة التصويت','.تفاصيل التصويت',
  '.تصويتاتي','.استطلاعاتي','.إنهاء استطلاع','.تمديد استطلاع','.إلغاء استطلاع','.تصويت مجهول',
  '.تصويت علني','.منع تغيير التصويت','.السماح بتغيير التصويت','.عدد الأصوات','.نسبة التصويت',
  '.الفائز بالتصويت','.أرشفة التصويت','.حذف التصويت'
];
const SON_ANNOUNCEMENT_COMMANDS = [
  '.إعلان جديد','.جدولة إعلان','.إعلاناتي','.تعديل إعلان','.حذف إعلان','.نشر إعلان','.إيقاف إعلان',
  '.قوالب الإعلان','.قالب جديد','.رسالة جماعية','.رسالة للأعضاء الجدد','.رسالة للمشرفين',
  '.تنبيه جماعي','.تنبيه مجدول','.لوحة الإعلانات','.تثبيت إعلان','.إلغاء إعلان مثبت','.أرشيف الإعلانات',
  '.موضوع نقاش','.مواضيع النقاش','.فتح نقاش','.إغلاق نقاش','.تلخيص نقاش','.قواعد النقاش','.اقتراح موضوع'
];
const SON_EDITORIAL_COMMANDS = [
  '.عرض المحتوى التحريري','.إنشاء المحتوى التحريري','.تعديل المحتوى التحريري','.حذف المحتوى التحريري',
  '.بحث المحتوى التحريري','.استعراض المحتوى التحريري','.تفاصيل المحتوى التحريري','.تفعيل المحتوى التحريري',
  '.تعطيل المحتوى التحريري','.اعتماد المحتوى التحريري','.رفض المحتوى التحريري','.أرشفة المحتوى التحريري',
  '.استعادة المحتوى التحريري','.تصدير المحتوى التحريري','.استيراد المحتوى التحريري','.نسخ المحتوى التحريري',
  '.معاينة المحتوى التحريري','.تقييم المحتوى التحريري','.سجل المحتوى التحريري','.تقرير المحتوى التحريري',
  '.إعدادات المحتوى التحريري','.صلاحيات المحتوى التحريري','.مشاركة المحتوى التحريري',
  '.إلغاء مشاركة المحتوى التحريري','.تحديث المحتوى التحريري'
];
const SON_MEMBERSHIP_COMMANDS = [
  '.دعوة عضو','.دعواتي','.إلغاء دعوة','.قائمة الدعوات','.قبول عضو','.رفض عضو',
  '.تعليق عضوية','.استعادة عضوية','.حالة العضوية','.مدة العضوية','.تجديد عضوية',
  '.انتهاء العضوية','.قائمة الموقوفين','.رفع إيقاف عضو','.منح صلاحية','.سحب صلاحية',
  '.قائمة الصلاحيات','.صلاحياتي','.إنشاء دور','.تعديل دور','.حذف دور',
  '.أدوار المجموعة','.أعضاء الدور','.إضافة عضو لدور','.إزالة عضو من دور'
];
const SON_ACCESS_POLICY_COMMANDS = [
  '.عرض الوصول والصلاحيات','.إنشاء الوصول والصلاحيات','.تعديل الوصول والصلاحيات',
  '.حذف الوصول والصلاحيات','.بحث الوصول والصلاحيات','.استعراض الوصول والصلاحيات',
  '.تفاصيل الوصول والصلاحيات','.تفعيل الوصول والصلاحيات','.تعطيل الوصول والصلاحيات',
  '.اعتماد الوصول والصلاحيات','.رفض الوصول والصلاحيات','.أرشفة الوصول والصلاحيات',
  '.استعادة الوصول والصلاحيات','.تصدير الوصول والصلاحيات','.استيراد الوصول والصلاحيات',
  '.نسخ الوصول والصلاحيات','.معاينة الوصول والصلاحيات','.تقييم الوصول والصلاحيات',
  '.سجل الوصول والصلاحيات','.تقرير الوصول والصلاحيات','.إعدادات الوصول والصلاحيات',
  '.صلاحيات الوصول والصلاحيات','.مشاركة الوصول والصلاحيات',
  '.إلغاء مشاركة الوصول والصلاحيات','.تحديث الوصول والصلاحيات'
];
const SON_REPORT_COMMANDS = [
  '.تقرير يومي','.تقرير أسبوعي','.تقرير شهري','.تقرير مخصص','.إنشاء تقرير',
  '.تقاريري','.آخر تقرير','.حذف تقرير','.مقارنة التقارير','.ملخص النشاط',
  '.ملخص الإدارة','.ملخص الأعضاء','.ملخص الرسائل','.ملخص التنبيهات',
  '.إحصاء يومي','.إحصاء أسبوعي','.إحصاء شهري','.رسم الإحصائيات',
  '.تصدير الإحصائيات','.تصدير الأعضاء','.تصدير السجلات','.تنزيل التقرير',
  '.جدولة تقرير','.إيقاف التقرير الدوري','.سجل التقارير'
];
const SON_TEXT_CATALOG_COMMANDS = [
  '.عد الكلمات','.عد الحروف','.عد الأسطر','.إضافة التشكيل',
  '.تحويل إلى أحرف كبيرة','.تحويل إلى أحرف صغيرة','.دمج النصوص',
  '.استخراج البريد','.إخفاء بيانات النص','.تنسيق جدول',
  '.تحويل تاريخ نصي','.تحويل أرقام عربية','.تحويل أرقام إنجليزية',
  '.كشف اللغة','.قاموس'
];
const SON_SUPPORT_TICKET_COMMANDS = [
  '.فتح تذكرة','.تذاكري','.تذكرة جديدة','.تفاصيل تذكرة','.الرد على تذكرة',
  '.إغلاق تذكرة','.إعادة فتح تذكرة','.تصنيف تذكرة','.أولوية تذكرة',
  '.تعيين مسؤول تذكرة','.قائمة التذاكر','.تذاكر مفتوحة','.تذاكر مغلقة',
  '.تقييم الدعم','.سجل الدعم','.طلب مساعدة','.مركز المساعدة',
  '.الأسئلة الشائعة','.الإبلاغ عن مشكلة','.متابعة بلاغ','.حالة بلاغ',
  '.إضافة مرفق للتذكرة','.حذف مرفق التذكرة','.تصدير تذكرة','.حذف تذكرة'
];
const SON_HELP_CENTER_COMMANDS = [
  '.عرض مركز المساعدة','.إنشاء مركز المساعدة','.تعديل مركز المساعدة',
  '.حذف مركز المساعدة','.بحث مركز المساعدة','.استعراض مركز المساعدة',
  '.تفاصيل مركز المساعدة','.تفعيل مركز المساعدة','.تعطيل مركز المساعدة',
  '.اعتماد مركز المساعدة','.رفض مركز المساعدة','.أرشفة مركز المساعدة',
  '.استعادة مركز المساعدة','.تصدير مركز المساعدة','.استيراد مركز المساعدة',
  '.نسخ مركز المساعدة','.معاينة مركز المساعدة','.تقييم مركز المساعدة',
  '.سجل مركز المساعدة','.تقرير مركز المساعدة','.إعدادات مركز المساعدة',
  '.صلاحيات مركز المساعدة','.مشاركة مركز المساعدة',
  '.إلغاء مشاركة مركز المساعدة','.تحديث مركز المساعدة'
];
const SON_USER_PREFERENCE_COMMANDS = [
  '.إعداداتي','.تفضيلاتي','.تغيير الاسم الظاهر','.تغيير المنطقة الزمنية',
  '.المنطقة الزمنية','.تنسيق الوقت','.تنسيق التاريخ','.إعدادات الإشعارات',
  '.إشعارات تشغيل','.إشعارات إيقاف','.كتم الإشعارات','.تفعيل الإشعارات',
  '.إعدادات الخصوصية','.من يمكنه مراسلتي','.السماح بالمنشن','.منع المنشن',
  '.إعدادات اللغة','.لغة الردود','.حجم الخط','.وضع مختصر','.وضع مفصل',
  '.إعادة ضبط التفضيلات','.نسخة إعداداتي','.استعادة إعداداتي','.سجل تغييرات إعداداتي'
];
const SON_PRODUCTIVITY_COMMANDS = [
  '.قائمة اليوم','.خطة اليوم','.خطة الأسبوع','.أهدافي','.هدف جديد',
  '.تعديل هدف','.حذف هدف','.إنجاز هدف','.أهدافي المكتملة','.أهدافي المتأخرة',
  '.ترتيب الأولويات','.أولوية اليوم','.مراجعة اليوم','.مراجعة الأسبوع',
  '.سجل الإنتاجية','.مؤشر الإنجاز','.جلسة تركيز','.بدء التركيز',
  '.إنهاء التركيز','.استراحة','.جدول الاستراحات','.مهمة عاجلة',
  '.تأجيل مهمة','.تكرار مهمة','.أرشيف المهام'
];
const SON_DAILY_DASHBOARD_COMMANDS = [
  '.عرض لوحة المتابعة اليومية','.إنشاء لوحة المتابعة اليومية',
  '.تعديل لوحة المتابعة اليومية','.حذف لوحة المتابعة اليومية',
  '.بحث لوحة المتابعة اليومية','.استعراض لوحة المتابعة اليومية',
  '.تفاصيل لوحة المتابعة اليومية','.تفعيل لوحة المتابعة اليومية',
  '.تعطيل لوحة المتابعة اليومية','.اعتماد لوحة المتابعة اليومية'
];
const SON_KNOWLEDGE_COMMANDS = [
  '.موسوعة','.تعريف مصطلح','.شرح مصطلح','.مرادفات','.أضداد',
  '.أصل كلمة','.نطق كلمة','.مثال كلمة','.معلومة علمية',
  '.معلومة تاريخية','.حدث تاريخي','.شخصية تاريخية','.اختراع',
  '.مكتشف اختراع','.مصطلح علمي','.وحدة علمية','.قانون علمي',
  '.شرح قانون','.سؤال علمي','.اختبار معلومات','.مصادر موثوقة',
  '.تلخيص موضوع','.خريطة مفاهيم','.بطاقة معلومة','.معلومة عشوائية'
];
const SON_FILE_MANAGER_COMMANDS = [
  '.ملفاتي','.رفع ملف','.تنزيل ملف','.عرض ملف','.تفاصيل ملف',
  '.حجم ملف','.نوع ملف','.قائمة المرفقات','.حذف مرفق','.حفظ مرفق',
  '.نسخة احتياطية','.إنشاء نسخة احتياطية','.قائمة النسخ الاحتياطية','.استعادة نسخة احتياطية',
  '.حذف نسخة احتياطية','.موعد النسخ الاحتياطي','.حالة النسخ الاحتياطي',
  '.مساحة الملفات','.تنظيف المرفقات','.فرز الملفات','.ترتيب الملفات','.ملفات حديثة',
  '.ملفات مشتركة','.إلغاء مشاركة ملف','.صلاحيات ملف'
];
const SON_PAIRING_COMMANDS = [
  '.تنصيب','.تنصيب رقم','.ارقام البوت','.تفاصيل رقم','.تحديد الرقم الأساسي',
  '.تحديد لقب الرقم','.حالة الرقم','.مجموعات الرقم','.صلاحيات الرقم',
  '.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم',
  '.إعادة ربط الرقم','.سجل التنصيب','.معلومات التنصيب','.إلغاء التنصيب',
  '.تأكيد التنصيب','.اختبار الرقم','.تحديث بيانات الرقم',
  '.تعيين مجموعة الرقم','.تعيين استقبال الرقم','.مزامنة الأرقام',
  '.تقرير الأرقام','.مساعدة التنصيب'
];
const SON_GENERAL_UTILITY_COMMANDS = ['.اقسام','.البوت','.توقيت','.وقتي','.زواج','.طلاق','.الموقع','.عدد الكلمات','.عدد الحروف','.عدد الأسطر','.عكس النص','.تنظيف النص','.إزالة التشكيل','.ترقيم الأسطر','.ترتيب الأسطر','.عكس ترتيب الأسطر','.حذف الأسطر المكررة','.دمج الأسطر','.تقسيم النص','.تكرار النص','.اختصار النص','.ترميز نص','.فك ترميز نص','.تحويل الأرقام','.حساب','.نسبة','.مقارنة نصين', ".استخراج الروابط", ".استخراج الأرقام", ".استخراج الإيميلات", ".استخراج الهاشتاقات", ".استخراج المنشنات", ".استخراج الإيموجي", ".حذف الإيموجي", ".عكس ترتيب الكلمات", ".ترتيب الكلمات", ".حذف الكلمات المكررة", ".عد الكلمات المكررة", ".أطول كلمة", ".أقصر كلمة", ".تحويل النص لأحرف كبيرة", ".تحويل النص لأحرف صغيرة", ".تبديل حالة الأحرف", ".حذف علامات الترقيم", ".تنسيق قائمة", ".حذف التكرار من قائمة", ".ترتيب أرقام", ".جمع أرقام", ".متوسط أرقام", ".وسيط أرقام", ".منوال أرقام", ".أكبر رقم", ".أصغر رقم", ".مدى الأرقام", ".تحويل حرارة", ".تحويل طول", ".تحويل وزن", ".تحويل بيانات"];
const SON_PROFILE_EXTRA_COMMANDS = ['.تعديل بروفايل','.لقبه','.تأكيد حذف بياناتي','.ملاحظاتي','.ملاحظة','.حذف ملاحظة','.تعديل ملاحظة','.بحث ملاحظة','.تثبيت ملاحظة','.إلغاء تثبيت ملاحظة','.نسخ ملاحظة','.إحصائيات ملاحظاتي','.مسح ملاحظاتي','.تأكيد مسح ملاحظاتي','.مهامي','.مهمة','.إنجاز مهمة','.حذف مهمة','.تعديل مهمة','.أولوية مهمة','.مهام مكتملة','.بحث مهمة','.مسح المهام المكتملة','.إحصائيات مهامي'];
const SON_RANK_EXTRA_COMMANDS = ['.سجل ترقياتي','.منح لقب','.سحب لقب'];
const SON_PROJECT_COMMANDS = ['.المشاريع','.مشاريعي','.شراء مشروع','.اسم المشروع'];
const SON_STORE_COMMANDS = ['.إحصائيات مشترياتي'];
const SON_JOB_COMMANDS = ['.إلغاء التقديم','.ساعات العمل','.إجازة','.طلب إجازة','.سجل الرواتب','.أفضل الموظفين','.سجل مهام الموظف'];
const SON_FARM_COMMANDS = ['.علاج حيوان','.بيع حيوان','.مخزون الأعلاف','.شراء أعلاف'];
const SON_GAME_EXTRA_COMMANDS = ['.الجاسوس','.احزر شخصية','.مبارزة','.يوغي','.خمن','.انهاء'];

const SON_STATS_COMMANDS = [
  '.بحث عضو','.معلومات المشرف','.سجل تغييرات المجموعة','.إحصائيات الرسائل',

  '.الأعضاء','.عضو','.المشرفين','.المالك','.المطورين',
  '.أكثر الأعضاء نشاطًا','.أقل الأعضاء نشاطًا','.نشاطي في المجموعة',
  '.تقرير المجموعة','.تاريخ الانضمام','.الأعضاء الجدد',
  '.الأعضاء المغادرون','.عدد الرسائل',
  '.سجل الإدارة','.سجل الطرد','.سجل الكتم','.سجل الترحيب','.سجل الانضمام',
  '.إحصائيات البوت','.تصدير التقرير'
];
const SON_TEXT_EXTRA_COMMANDS = [
  ".استخراج التواريخ",
  ".استخراج الألوان",
  ".استخراج الاقتباسات",
  ".تطبيع Unicode",
  ".تحويل إلى عنوان",
  ".تنسيق اقتباس",
  ".تنسيق كود",
  ".تحويل CSV إلى قائمة",
  ".تحويل قائمة إلى CSV",
  ".تنسيق JSON",
  ".ضغط JSON",
  ".فحص JSON",
  ".استخراج مفاتيح JSON",
  ".عدد بايتات النص",
  ".بصمة النص",
  ".توليد UUID",
  ".توليد رمز عشوائي",
  ".تحويل ثواني",
  ".تحويل مدة إلى ثواني",
  ".حساب الأيام بين تاريخين",
  ".إضافة أيام لتاريخ",
  ".اليوم من التاريخ",
  ".حساب العمر",
  ".حساب فرق الوقت",
  ".تحويل تاريخ",
  ".تنسيق قائمة نقطية",
  ".تحويل نص إلى slug"
];
export const SON_IMPLEMENTED_COMMANDS = new Set([
  ...SON_FIRST_100,
  ...SON_SECOND_100,
  ...SON_COMPETITION_COMMANDS,
  ...SON_GROUP_COMMANDS,
  ...SON_SECURITY_COMMANDS,
  ...SON_MEDIA_COMMANDS,
  ...SON_DOWNLOAD_COMMANDS,
  ...SON_ANIME_COMMANDS,
  ...SON_AI_COMMANDS,
  ...SON_PRAYER_COMMANDS,
  ...SON_QURAN_COMMANDS,
  ...SON_DEVELOPER_COMMANDS,
  ...SON_EMPIRE_COMMANDS,
  ...SON_STUDY_COMMANDS,
  ...SON_DOCUMENT_COMMANDS,
  ...SON_SCHEDULE_COMMANDS,
  ...SON_POLL_COMMANDS,
  ...SON_ANNOUNCEMENT_COMMANDS,
  ...SON_EDITORIAL_COMMANDS,
  ...SON_MEMBERSHIP_COMMANDS,
  ...SON_ACCESS_POLICY_COMMANDS,
  ...SON_REPORT_COMMANDS,
  ...SON_TEXT_CATALOG_COMMANDS,
  ...SON_SUPPORT_TICKET_COMMANDS,
  ...SON_HELP_CENTER_COMMANDS,
  ...SON_USER_PREFERENCE_COMMANDS,
  ...SON_PRODUCTIVITY_COMMANDS,
  ...SON_DAILY_DASHBOARD_COMMANDS,
  ...SON_KNOWLEDGE_COMMANDS,
  ...SON_FILE_MANAGER_COMMANDS,
  ...SON_TEAM_COMMANDS,
  ...SON_ENTERTAINMENT_COMMANDS,
  ...SON_GROUP_MANAGEMENT_COMMANDS,
  ...SON_REPUTATION_COMMANDS,
  ...SON_WORKSPACE_COMMANDS,
  ...SON_SERVICE_COMMANDS,
  ...SON_EVENT_COMMANDS,
  ...SON_KNOWLEDGE_ADMIN_COMMANDS,
  ...SON_QUALITY_COMMANDS,
  ...SON_COMMUNICATION_COMMANDS,
  ...SON_DIAGNOSTIC_COMMANDS,
  ...SON_TRANSLATION_COMMANDS,
  ...SON_PAIRING_COMMANDS,
  ...SON_STATS_COMMANDS,
  ...SON_GENERAL_UTILITY_COMMANDS,
  ...SON_PROFILE_EXTRA_COMMANDS,
  ...SON_RANK_EXTRA_COMMANDS,
  ...SON_PROJECT_COMMANDS,
  ...SON_STORE_COMMANDS,
  ...SON_JOB_COMMANDS,
  ...SON_FARM_COMMANDS,
  ...SON_GAME_EXTRA_COMMANDS,
  ...SON_TEXT_EXTRA_COMMANDS,
  '.حالة الموقع',
  '.تقدم الرتبة',
  '.متوسط الرتب',
  '.أعلى رتبة'
]);
const SON_COMMAND_NAMES = new Set([...SON_COMMAND_CATALOG.flatMap(section => section.commands), ...SON_COMPETITION_COMMANDS, ...SON_GROUP_COMMANDS, ...SON_SECURITY_COMMANDS, ...SON_MEDIA_COMMANDS, ...SON_DOWNLOAD_COMMANDS, ...SON_ANIME_COMMANDS, ...SON_AI_COMMANDS, ...SON_PRAYER_COMMANDS, ...SON_QURAN_COMMANDS, ...SON_DEVELOPER_COMMANDS, ...SON_PAIRING_COMMANDS]);
const canonicalCommandNames = new Set(SON_COMMAND_CATALOG.flatMap(section => section.commands));
const canonicalCommandRoots = new Set([...canonicalCommandNames].map(command => command.split(/\s+/)[0]));
const SON_EXPLICITLY_RETIRED_FINANCIAL_ALIASES = new Set([
  '.محفظة', '.محفظه', '.رصيدي', '.كشف حساب',
  '.ميزانيتي', '.مصروفاتي', '.دخلي', '.نقاطي المالية', '.فاتورتي'
]);
export const SON_RETIRED_LEGACY_COMMANDS = new Set([
  ...[...new Set(LEGACY_COMMAND_SECTIONS.filter(section => !section.adminOnly && !section.developerOnly).flatMap(section => section.commands))]
    .filter(command => !canonicalCommandNames.has(command) && !canonicalCommandRoots.has(command.split(/\s+/)[0])),
  ...SON_EXPLICITLY_RETIRED_FINANCIAL_ALIASES
]);
export function isRetiredSonLegacyCommand(value) {
  const command = String(value || '').trim().split(/\s+/).slice(0, 4).join(' ');
  return SON_RETIRED_LEGACY_COMMANDS.has(command);
}
const rawSonCommandSections = SON_COMMAND_CATALOG.map((section,index) => ({
  ...section,
  title: (SON_COMMAND_ICONS[index] || sectionEmoji(section.title)) + ' ' + section.title,
  commands: [...new Set(section.commands.filter(command => SON_IMPLEMENTED_COMMANDS.has(command)))],
  adminOnly: index === 9 || index === 10,
  developerOnly: index === 18,
  ownerCommands: index === 18 ? ['.تحديث البوت','.تغير الصلاحيات','.صوره رساله'] : index === 19 ? ['.تحديد الرقم الأساسي','.تحديد لقب الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم','.تأكيد التنصيب','.إعادة ربط الرقم'] : [],
  developerCommands: index === 19 ? ['.ارقام البوت','.تفاصيل رقم','.تحديد الرقم الأساسي','.تحديد لقب الرقم','.حالة الرقم','.مجموعات الرقم','.صلاحيات الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم','.إعادة ربط الرقم','.سجل التنصيب','.معلومات التنصيب','.إلغاء التنصيب','.تأكيد التنصيب','.اختبار الرقم','.تحديث بيانات الرقم','.تعيين مجموعة الرقم','.تعيين استقبال الرقم','.مزامنة الأرقام','.تقرير الأرقام','.مساعدة التنصيب'] : []
}));
const seenVisibleSonCommands = new Set();
export const SON_COMMAND_SECTIONS = rawSonCommandSections.map(section => ({
  ...section,
  commands: section.commands.filter(command => {
    if (seenVisibleSonCommands.has(command)) return false;
    seenVisibleSonCommands.add(command);
    return true;
  })
}));
const canAccessSection = (section, access) =>
  (!section.adminOnly || access.canAdmin) &&
  (!section.developerOnly || access.isDeveloper || access.isOwner);
const visibleSectionCommands = (section, access) => {
  if (!canAccessSection(section, access)) return [];
  return section.commands.filter(command =>
    (!(section.developerCommands || []).includes(command) || access.isDeveloper) &&
    (!(section.ownerCommands || []).includes(command) || access.isOwner)
  );
};
const countHubCommands = (sections, access) => new Set(sections.flatMap(section => visibleSectionCommands(section, access))).size;

function sonHubHeader(botName,count) {
 const uptime=Math.floor(process.uptime()), h=String(Math.floor(uptime/3600)).padStart(2,'0'), m=String(Math.floor(uptime%3600/60)).padStart(2,'0'), s=String(uptime%60).padStart(2,'0');
 const appearance=currentBotAppearance();
 return [appearance.header,appearance.emblem+' '+appearance.name,'','📋 اختر الصفحة من الأزرار بالأسفل','🟢 الحالة: يعمل','📜 الأوامر المتاحة: '+count,'⏱️ التشغيل: '+h+':'+m+':'+s,'🌐 '+publicSiteUrl().replace(/^https?:\/\//,''),appearance.footer].join('\n');
}
const SON_LEGACY_SECTION_ALIASES = [
  { alias: '.رئيسيه', id: 'section-1', label: '🌍 الرئيسية والخدمات' },
  { alias: '.شخصي', id: 'section-2', label: '👤 الملف الشخصي' },
  { alias: '.الرتب', id: 'section-3', label: '⭐ الرتب والخبرة' },
  { alias: '.اقتصاد', id: 'section-4', label: '💰 الاقتصاد والبنك' },
  { alias: '.تسوق', id: 'section-5', label: '🛒 المتجر والمشتريات' },
  { alias: '.وظيفه', id: 'section-6', label: '💼 الوظائف والعمل' },
  { alias: '.المزرعه', id: 'section-7', label: '🌴 المزرعة' },
  { alias: '.العاب', id: 'section-8', label: '🎮 الألعاب' },
  { alias: '.مسابقات', id: 'section-9', label: '🏆 المسابقات والتحديات' },
  { alias: '.اداره', id: 'section-10', label: '🛡️ إدارة المجموعة' },
  { alias: '.حماية', id: 'section-11', label: '⚔️ الحماية والمخالفات' },
  { alias: '.أعضاء', id: 'section-12', label: '👥 الأعضاء والإحصائيات' },
  { alias: '.تحميلات', id: 'section-13', label: '📥 التحميلات' },
  { alias: '.وسائط', id: 'section-14', label: '🎨 الوسائط والملصقات' },
  { alias: '.أنميات', id: 'section-15', label: '🎌 الأنمي' },
  { alias: '.ذكاء', id: 'section-16', label: '🤖 الذكاء الاصطناعي والبحث' },
  { alias: '.مواقيت', id: 'section-17', label: '🕌 الصلاة والخدمات الدينية' },
  { alias: '.ديني', id: 'section-18', label: '📖 القرآن والحديث' },
  { alias: '.مطور', id: 'section-19', label: '👑 المطور وإعدادات البوت' },
  { alias: '.تنصيب', id: 'section-20', label: '📱 تنصيب الأرقام' }
];
const sonSectionByAlias = new Map(SON_LEGACY_SECTION_ALIASES.map(item => [item.alias, item.id]));

function sonMenuClock(count) {
  const now = new Date();
  const zone = config.timezone || 'Africa/Cairo';
  const time = new Intl.DateTimeFormat('ar-EG', {timeZone:zone, hour:'2-digit', minute:'2-digit', hour12:true}).format(now);
  const date = new Intl.DateTimeFormat('ar-EG', {timeZone:zone, weekday:'long', day:'numeric', month:'long', year:'numeric'}).format(now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', {timeZone:zone, hour:'2-digit', hourCycle:'h23'}).format(now));
  const greeting = hour < 12 ? 'صباح الخير ☀️' : hour < 18 ? 'مساء الخير 🌤️' : 'مساء الخير 🌙';
  const uptime = Math.floor(process.uptime());
  const duration = [Math.floor(uptime/3600), Math.floor(uptime%3600/60), uptime%60].map(n=>String(n).padStart(2,'0')).join(':');
  return ['╭━━━ 🌒 SON ━━━╮', '✨ '+greeting, '🕒 الوقت: '+time, '📅 التاريخ: '+date, '📜 عدد الأوامر: '+count, '👑 المطور: SON', '⏱️ مدة التشغيل: '+duration, '╰━━━━━━━━━━━━╯'];
}

function commandEmoji(value) {
  const t=String(value);
  const pairs=[[/يوغي|مبارزه/,'🃏'],[/شطرنج/,'♟️'],[/لعب|العاب|ألعاب/,'🎮'],[/انمي|أنمي/,'🎞️'],[/بحث|تخمين|معرفه|معرفة/,'🔎'],[/اداره|مشرف|حظر|ايقاف|صلاحيات|وصول/,'🛡️'],[/صلاه|صلاة|قرآن|قران/,'📖'],[/بنك|مال|رصيد|تجاره|متجر/,'💰'],[/صوره|ستيكر|وسائط|محتوى مرئي/,'🖼️'],[/صوت|اغنيه/,'🎵'],[/مطور|اعداد|مظهر|تقني|صيانة/,'⚙️'],[/معلومات|لقبي|دعم|مساعدة/,'ℹ️'],[/جاسوس/,'🕵️'],[/رئيسيه/,'🏠'],[/رابط|تواصل|رسائل/,'🔗'],[/نص|لغة|ترجمة/,'📝'],[/مسابق|فعاليات|ترفيه/,'🏆'],[/تعليم|مذاكرة|تعلم|دورات/,'🎓'],[/ملاحظات|مستندات|ملفات|نسخ احتياطي/,'📁'],[/تنظيم|جدولة|وقت|إنتاجية/,'🗓️'],[/تصويت|استطلاع|استبيان|نماذج/,'🗳️'],[/تقارير|إحصائيات|تحليلات/,'📊'],[/فرق|تعاون|اجتماعات/,'🤝'],[/حجوزات|اشتراكات/,'📅'],[/موارد|أصول|مخزون|منتجات/,'📦'],[/مخاطر|تدقيق|امتثال|سياسات|عقود/,'📋'],[/تنبيهات|تكاملات|إصدارات|بيانات/,'🔧']];
  return pairs.find(([re])=>re.test(t))?.[1] || '🔹';
}
function sectionEmoji(title){return commandEmoji(title);}
const SON_SECTION_DISPLAY_ALIASES = [".الرئيسية",".ملفي",".رتبتي",".البنك",".المتجر",".الوظائف",".المزرعة",".الالعاب",".المسابقات",".الادارة",".الحماية",".الاحصائيات",".تحميلات",".وسائط",".أنميات",".ذكاء",".مواقيت",".ديني",".مطور",".التنصيب",".الامبراطورية",".المذاكرة",".ملاحظاتي",".الجدولة",".التصويت",".المجتمع",".الصلاحيات",".التقارير",".النصوص",".الدعم",".تفضيلاتي",".الانتاجية",".البحث",".النسخ",".الفرق",".الخدمات_الرقمية",".الفعاليات",".الاسئلة_الشائعة",".الجودة",".التواصل",".التشخيص",".الترجمة",".التقييمات",".المظهر",".المهام",".الاستبيانات",".البطولات",".المرئيات",".القنوات",".المخزون",".الحجوزات",".الدورات",".الموارد_البشرية",".العقود",".الشكاوى",".السياسات",".الاجتماعات",".التنبيهات",".التكاملات",".التحليلات",".البيانات",".التدقيق",".المعرفة",".التخطيط",".المشاريع",".خدمة_العملاء",".المنتجات",".الجودة_التشغيلية",".الموارد",".التواصل_المؤسسي",".المخاطر",".الاصدارات",".الاصول",".الاشتراكات"];
const SON_SECTIONS_PER_PAGE = 10;

function buildSonSectionRows(access) {
  const entries = SON_COMMAND_SECTIONS.flatMap((section,index) => canAccessSection(section, access) ? [{
    section,
    alias: SON_SECTION_DISPLAY_ALIASES[index] || ('.قسم ' + section.id)
  }] : []);
  const sections = [];
  for (let i = 0; i < entries.length; i += SON_SECTIONS_PER_PAGE) {
    const chunk = entries.slice(i, i + SON_SECTIONS_PER_PAGE);
    sections.push({
      title: 'الأقسام ' + (i + 1) + ' - ' + (i + chunk.length),
      rows: chunk.map(({section,alias},index) => {
        const absoluteIndex = i + index + 1;
        const displayName = String(alias).replace(/_/g,' ');
        const title = String(absoluteIndex).padStart(2,'0') + ' | ' + sectionEmoji(section.title) + ' ' + displayName;
        return {
          id: '.قسم ' + section.id,
          title: Array.from(title).slice(0,24).join(''),
          description: ('فتح قسم ' + section.title + ' — ' + alias).slice(0,72)
        };
      })
    });
  }
  return sections;
}

async function sendSonSections(sock,jid,access,quoted) {
  const mode = readSonMenuMode(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER);
  const visibleSections = SON_COMMAND_SECTIONS.filter(section => canAccessSection(section, access));
  if (mode === 'text') {
    const lines = ['📚 قائمة أقسام SON BOT', '━━━━━━━━━━━━', 'عدد الأقسام المتاحة: ' + visibleSections.length, ''];
    for (const section of visibleSections) {
      const index = SON_COMMAND_SECTIONS.indexOf(section);
      const alias = SON_SECTION_DISPLAY_ALIASES[index] || ('.قسم ' + section.id);
      lines.push(String(index + 1).padStart(2, '0') + ' | ' + sectionEmoji(section.title) + ' ' + alias.replace(/_/g, ' '));
    }
    lines.push('', 'لفتح قسم: .قسم section-1', currentBotAppearance().footer);
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
    return;
  }
  const sections = buildSonSectionRows(access);
  const body = [
    '📚 *قائمة أقسام SON BOT*',
    '━━━━━━━━━━━━',
    'عدد الأقسام: ' + SON_COMMAND_SECTIONS.length,
    'اختار القسم اللي عايزه من القائمة تحت 👇'
  ].join('\n');
  await sock.sendMessage(jid, {
    interactive: {
      body,
      footer: currentBotAppearance().footer,
      nativeFlow: {
        buttons: [{
          name: 'single_select',
          buttonParamsJson: JSON.stringify({ title: '❨ 📚 جميع الأقسام ❩', sections })
        }]
      }
    }
  }, { quoted });
}

async function sendAllSonCommands(sock,jid,quoted) {
  const lines = [
    '*📚 جميع أوامر SON BOT*',
    '━━━━━━━━━━━━━━━━━━',
    '📅 إصدار الكتالوج: 2027',
    '📂 عدد الأقسام: ' + SON_COMMAND_CATALOG.length,
    '📜 عدد الأوامر: ' + SON_COMMAND_CATALOG.reduce((total, section) => total + (section.commands || []).length, 0),
    ''
  ];
  let commandNumber = 0;
  for (const [sectionIndex, section] of SON_COMMAND_CATALOG.entries()) {
    lines.push('『' + (sectionIndex + 1) + '』 ' + section.title);
    for (const command of (section.commands || [])) {
      commandNumber += 1;
      lines.push(String(commandNumber) + '. ' + command);
    }
    lines.push('');
  }
  lines.push('━━━━━━━━━━━━━━━━━━', '📚 الأقسام: .اقسام', currentBotAppearance().footer);
  const body = lines.join('\n');
  // Send the complete catalog in exactly one WhatsApp text message.
  await sock.sendMessage(jid, { text: body }, { quoted });
}
async function sendSonSection(sock,jid,id,access,quoted) {
  const section = SON_COMMAND_SECTIONS.find(item => item.id === id);
  if (!section ||
      (section.adminOnly && !access.canAdmin) ||
      (section.developerOnly && !access.isDeveloper && !access.isOwner)) {
    await sock.sendMessage(jid, { text: '⛔ هذا القسم غير متاح لحسابك أو أن القسم غير موجود.' }, { quoted });
    return;
  }

const catalogCommands = SON_COMMAND_CATALOG.find(item => item.id === id)?.commands || [];
  if (!section.commands.length) {
    const pendingCommands = catalogCommands.filter(command => !SON_IMPLEMENTED_COMMANDS.has(command));
    const availableElsewhere = catalogCommands.filter(command =>
      SON_IMPLEMENTED_COMMANDS.has(command) &&
      SON_COMMAND_SECTIONS.some(other => other.id !== id && other.commands.includes(command))
    );
    const lines = [
      '📂 ' + sectionEmoji(section.title) + ' ' + section.title,
      '━━━━━━━━━━━━',
      'هذا القسم مسجل في الكتالوج، لكن لا توجد له أوامر مفعّلة مباشرة حتى الآن.'
    ];
    if (pendingCommands.length) {
      lines.push('', '⚠️ أوامر مسجلة لكنها غير مفعلة:', ...pendingCommands.map((command,index) => (index + 1) + '. ' + command));
    }
    if (availableElsewhere.length) {
      lines.push('', 'ℹ️ أوامر مفعلة وموجودة في أقسام أخرى:', ...availableElsewhere.map((command,index) => (index + 1) + '. ' + command));
    }
    lines.push('', 'لن أعرض أوامر غير مفعّلة كأنها تعمل.', currentBotAppearance().footer);
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
    return;
  }
  const sectionCommands = [
    ...section.commands,
    ...(id === 'section-8' && !section.commands.includes('.المهام') ? ['.المهام'] : []),
    ...(id === 'section-1' ? ['.ادوات'] : [])
  ];
  const commands = sectionCommands.filter(command =>
    command !== '.مظهر' && !command.startsWith('.مظهر ') &&
    (!(section.developerCommands || []).includes(command) || access.isDeveloper) &&
    (!(section.ownerCommands || []).includes(command) || access.isOwner)
  );
  if (!commands.length) {
    await sock.sendMessage(jid, { text: '⛔ لا توجد أوامر متاحة لحسابك داخل هذا القسم بسبب صلاحيات الوصول.' }, { quoted });
    return;
  }

  const menuMode = readSonMenuMode(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER);
  if (menuMode === 'text' || menuMode === 'buttons_text') {
    const lines = ['📂 ' + sectionEmoji(section.title) + ' ' + section.title, '━━━━━━━━━━━━', 'عدد الأوامر: ' + commands.length, ''];
    commands.forEach((command, index) => lines.push(String(index + 1).padStart(2, '0') + ' | ' + command));
    lines.push('', '⌨️ اكتب الأمر مباشرة لتنفيذه.', currentBotAppearance().footer);
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
    return;
  }

  // Send every command for this section in one interactive list message.
  // WhatsApp supports up to 10 rows per list section, so group rows without pagination.
  const rows = commands.map((command, index) => {
    const label = '〔' + String(index + 1).padStart(2, '0') + '〕 ' + command;
    return {
      id: command,
      title: Array.from(label).slice(0, 24).join(''),
      description: ('اضغط لاختيار الأمر: ' + command).slice(0, 72)
    };
  });
  const listSections = [];
  for (let i = 0; i < rows.length; i += 10) {
    listSections.push({
      title: listSections.length === 0 ? String(section.title || 'أوامر القسم').slice(0, 24) : 'تكملة الأوامر',
      rows: rows.slice(i, i + 10)
    });
  }

  const body = [
    '📂 ' + sectionEmoji(section.title) + ' ' + section.title,
    '━━━━━━━━━━━━',
    'عدد الأوامر: ' + commands.length,
    '',
    'اختار الأمر من القائمة 👇'
  ].join('\n');

  await sock.sendMessage(jid, {
    interactive: {
      body,
      footer: currentBotAppearance().footer,
      nativeFlow: {
        buttons: [{
          name: 'single_select',
          buttonParamsJson: JSON.stringify({
            title: '❨ 📋 أوامر القسم ❩',
            sections: listSections
          })
        }]
      }
    }
  }, { quoted });
}

export async function sonLegacySectionMenuCommand(sock,m,text) {
  const alias = String(text || '').trim().split(/\s+/)[0];
  const id = sonSectionByAlias.get(alias);
  if (!id) return false;
  const jid = m.key.remoteJid;
  const sender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
  const originMessage = m._sonOriginMessage || null;
  const access = {
    canAdmin: originMessage
      ? await canUseDeveloperTools(sock, originMessage, sender)
      : (jid.endsWith('@g.us') && await canUseDeveloperTools(sock, m, sender)),
    isDeveloper: isDeveloper(sender),
    isOwner: isOwner(sender)
  };
  await sendSonSection(sock,jid,id,access,m);
  return true;
}

async function sendSonHub(sock,jid,botName,quoted,access) {
  const menuMode = readSonMenuMode(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER);
  if (menuMode === 'text') {
    await sendSonSections(sock, jid, access, quoted);
    return;
  }
  const count = countHubCommands(SON_COMMAND_SECTIONS, access);
  const now = new Date();
  const zone = config.timezone || 'Africa/Cairo';
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  const time = new Intl.DateTimeFormat('ar-EG', { timeZone: zone, hour: '2-digit', minute: '2-digit', hour12: true }).format(now);
  const date = new Intl.DateTimeFormat('ar-EG', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  const up = Math.floor(process.uptime());
  const duration = [Math.floor(up / 3600), Math.floor(up % 3600 / 60), up % 60].map(n => String(n).padStart(2, '0')).join(':');
  const body = [
    'SON BOT',
    '╭━━━  SON  ━━━╮',
    '✨ ' + (hour < 12 ? 'صباح الخير ☀️' : 'مساء الخير 🌙'),
    '🕒 الوقت: ' + time,
    '📅 التاريخ: ' + date,
    '📜 الأوامر المتاحة حاليًا: ' + count,
    '📚 إجمالي الأوامر المسجلة: ' + SON_COMMAND_COUNT,
    '⏱️ مدة التشغيل: ' + duration,
  ].join('\n');

  // النص والأزرار في رسالة تفاعلية واحدة حتى تظهر الأزرار أسفلها مباشرة.
  const buttons = [{
    name: 'single_select',
    buttonParamsJson: JSON.stringify({
      title: '☯ 『📜』 ━─𝙼𝙴𝙽𝚄─━ 『📜』 ☯',
      sections: buildSonSectionRows(access)
    })
  }];

  if (access.isDeveloper || access.isOwner) {
    buttons.push({
      name: 'quick_reply',
      buttonParamsJson: JSON.stringify({
        display_text: '☯ 『🔮』 ━─𝙳𝙴𝚅─━ 『🔮』 ☯',
        id: '.المطور'
      })
    });
  }

  buttons.push({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({
      display_text: '☯ 『🌖』 ━─𝙸𝚗𝚏𝚘─━ 『🌖』 ☯',
      id: '.البوت'
    })
  });

  await sock.sendMessage(jid, {
    interactive: {
      body,
      footer: 'اختار من الأزرار تحت 🌖',
      nativeFlow: { buttons }
    }
  }, { quoted });
}

async function sendDeveloperAccounts(sock,jid,quoted) {
  const accounts = [
    ['واتساب','SON_WHATSAPP_URL'],
    ['فيسبوك','SON_FACEBOOK_URL'],
    ['إنستجرام','SON_INSTAGRAM_URL']
  ];
  const lines = ['*『👑』 حسابات المطور — SON*','━━━━━━━━━━━━',''];
  for (const [label,key] of accounts) {
    const url = String(process.env[key] || '').trim();
    try {
      const parsed = new URL(url);
      if (!['https:','http:'].includes(parsed.protocol)) throw new Error('Invalid URL');
      lines.push('• '+label+': '+url);
    } catch { lines.push('• '+label+' — غير مضاف'); }
  }
  lines.push('', 'اكتب .اوامر للعودة للقائمة.', '', currentBotAppearance().footer);
  await sock.sendMessage(jid,{text:lines.join('\n')},{quoted});
}

async function sendSonInfo(sock,jid,quoted) {
  let telegramUrl=String(process.env.TELEGRAM_BOT_URL||'').trim();
  if(!telegramUrl||telegramUrl.includes('your_bot_username')) {
    const token=String(process.env.BOT_TOKEN||'').trim();
    if(token) {
      try {
        const response=await fetch('https://api.telegram.org/bot'+token+'/getMe');
        const payload=await response.json();
        const username=String(payload?.result?.username||'').replace(/^@/,'');
        if(response.ok&&payload?.ok&&username) telegramUrl='https://t.me/'+username;
      } catch {}
    }
  }
  const mb = n => (n/1024/1024).toFixed(1)+'MB';
  const gb = n => (n/1024/1024/1024).toFixed(1)+'GB';
  const readCgroup = async paths => {
    const {readFile}=await import('node:fs/promises');
    for (const path of paths) {
      try { const value=(await readFile(path,'utf8')).trim(); if (/^\d+$/.test(value)) return BigInt(value); } catch {}
    }
    return null;
  };
  const memoryLimit=await readCgroup(['/sys/fs/cgroup/memory.max','/sys/fs/cgroup/memory/memory.limit_in_bytes']);
  const memoryCurrent=await readCgroup(['/sys/fs/cgroup/memory.current','/sys/fs/cgroup/memory/memory.usage_in_bytes']);
  const memoryInfo=memoryLimit && memoryLimit < 1152921504606846976n
    ? (memoryCurrent !== null ? mb(Number(memoryCurrent))+' / ' : '')+mb(Number(memoryLimit))
    : 'غير متاح';
  const readCpuLimit = async () => {
    try {
      const raw = (await (await import('node:fs/promises')).readFile('/sys/fs/cgroup/cpu.max','utf8')).trim().split(/\s+/);
      if (raw.length >= 2 && raw[0] !== 'max') {
        const quota = Number(raw[0]), period = Number(raw[1]);
        if (quota > 0 && period > 0) return quota / period;
      }
    } catch {}
    try {
      const fsPromises = await import('node:fs/promises');
      const [quotaRaw, periodRaw] = await Promise.all([
        fsPromises.readFile('/sys/fs/cgroup/cpu/cpu.cfs_quota_us','utf8'),
        fsPromises.readFile('/sys/fs/cgroup/cpu/cpu.cfs_period_us','utf8')
      ]);
      const quota = Number(quotaRaw.trim()), period = Number(periodRaw.trim());
      if (quota > 0 && period > 0) return quota / period;
    } catch {}
    return null;
  };
  const cpuLimit = await readCpuLimit();
  let diskInfo='نظام الملفات: غير متاح';
  try {
    const {statfs}=await import('node:fs/promises');
    const fs=await statfs(process.cwd());
    const total=Number(fs.blocks)*Number(fs.bsize);
    const used=(Number(fs.blocks)-Number(fs.bfree))*Number(fs.bsize);
    const available=Number(fs.bavail)*Number(fs.bsize);
    if(total>0) diskInfo='نظام الملفات المشترك (ليس حصة التطبيق): '+gb(used)+' مستخدم / '+gb(total)+' إجمالي، '+gb(available)+' متاح';
  } catch {}
  const mem=process.memoryUsage();
  const cpus=os.cpus();
  const up=Math.floor(process.uptime());
  const duration=[Math.floor(up/3600),Math.floor(up%3600/60),up%60].map(n=>String(n).padStart(2,'0')).join(':');
  let groups='غير متاح';
  try {
    const entries=Object.entries(await sock.groupFetchAllParticipating());
    groups=entries.length ? entries.map(([id,meta])=>'• '+(meta?.subject || id)).join('\n') : 'لا توجد مجموعات';
  } catch {}
  const lines=[
    '*⪩ مـعـلـومـات الـبـوت ⪨*',
    '── ⋅ ⋅ ── 🌒 ── ⋅ ⋅ ──','',
    '*🤖 البوت*',
    '• الاسم: SON BOT',
    '• مدة التشغيل: '+duration,
    '• البيئة: '+(process.env.HOSTNAME?'Hosting':'Local'),'',
    '*💻 النظام*',
    '• النظام: '+os.platform()+' '+os.arch(),
    '• Node.js: '+process.version,
    '• معرّف العملية: '+process.pid,
    '• المعالج: '+(cpus[0]?.model||'غير متاح'),
    '• المعالجات المنطقية الظاهرة: '+cpus.length,
    '• حد المعالج للحاوية: '+(cpuLimit ? cpuLimit.toFixed(2)+' vCPU' : 'غير متاح'),
    '• متوسط الحمل (دقيقة): '+os.loadavg()[0].toFixed(2),'',
    '*🧠 الذاكرة والتخزين*',
    '• ذاكرة عملية البوت (RSS): '+mb(mem.rss),
    '• ذاكرة JavaScript: '+mb(mem.heapUsed)+' / '+mb(mem.heapTotal),
    '• ذاكرة الحاوية (مستخدم / حد): '+memoryInfo,
    '• حصة تخزين التطبيق: غير متاحة من النظام',
    '• '+diskInfo,'',
    '*📊 النشاط*',
    '*👥 مجموعات هذا الرقم*',
    groups,
    ...(telegramUrl && !telegramUrl.includes('your_bot_username')?['','*📲 تيليجرام*',telegramUrl]:[]),
    '','── ⋅ ⋅ ── 🌒 ── ⋅ ⋅ ──'
  ];
  await sock.sendMessage(jid,{text:lines.join('\n')},{quoted});
}

export async function generalCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];
  const db = getDB();
  const savedBotName = String(db.botName || '').trim();
  const botName = 'SON BOT';

  // اختبار Native Flow Quick Reply مستوحى من كود MessageBuilder؛ الضغط يرسل الأمر مباشرة.
  if (trimmed === '.تجربة الكبسولة') {
    try {
      const capsuleButtons = [
        { display_text: '📚 الأقسام', id: '.اقسام' },
        { display_text: 'ℹ️ معلومات البوت', id: '.البوت' }
      ];
      if (isDeveloper(sender) || isOwner(sender)) {
        capsuleButtons.push({ display_text: '⚙️ المطور', id: '.المطور' });
      }
      const nativeButtons = capsuleButtons.map(button => ({
        name: 'quick_reply',
        buttonParamsJson: JSON.stringify(button)
      }));
      const testMessage = generateWAMessageFromContent(jid, {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage: {
              header: { title: 'SON BOT', hasMediaAttachment: false },
              body: { text: '🧪 اختبار أزرار Quick Reply الكبسولية — SON BOT\\nاضغط أي زر لتنفيذ الأمر مباشرة.\\nالقائمة الأساسية لم تتغير.' },
              footer: { text: currentBotAppearance().footer },
              nativeFlowMessage: {
                buttons: nativeButtons,
                messageParamsJson: '{}',
                messageVersion: 1
              }
            }
          }
        }
      }, { userJid: sock.user?.id, quoted: m });
      const additionalNodes = [
        {
          tag: 'biz',
          attrs: {},
          content: [{
            tag: 'interactive',
            attrs: { type: 'native_flow', v: '1' },
            content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
          }]
        }
      ];
      if (!jid.endsWith('@g.us')) additionalNodes.unshift({ tag: 'bot', attrs: { biz_bot: '1' } });
      await sock.relayMessage(jid, testMessage.message, {
        messageId: testMessage.key.id,
        additionalNodes
      });
    } catch (error) {
      console.warn('SON capsule quick-reply experiment failed:', error?.stack || error?.message || error);
      await sock.sendMessage(jid, {
        text: '❌ تعذر إرسال أزرار Quick Reply التجريبية. القائمة الأساسية لم تتغير. راجع سجل البوت لمعرفة السبب.'
      }, { quoted: m });
    }
    return true;
  }

  const originMessage = m._sonOriginMessage || null;
  const hubAccess = async () => {
    const isDev = isDeveloper(sender), owner = isOwner(sender);
    let canAdmin = isDev || owner;
    if (!canAdmin && (originMessage || jid.endsWith('@g.us'))) {
      let timer;
      try {
        canAdmin = await Promise.race([
          canUseDeveloperTools(sock, originMessage || m, sender),
          new Promise(resolve => { timer = setTimeout(() => resolve(false), 2500); })
        ]);
      } catch (error) { console.warn('SON menu permissions:', error?.message); }
      finally { clearTimeout(timer); }
    }
    return { canAdmin, isDeveloper: isDev, isOwner: owner };
  };
  const normalizeButtonCommand = value => String(value || '').normalize('NFKC')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ًٌٍَُِّْـٰ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normalizedButtonText = normalizeButtonCommand(trimmed);
  const buttonCommandAliases = [
    '.نظام الازرار', '.غير الازرار', '.غير ازرار',
    '.تغير الازرار', '.تغير ازرار', '.تغيير الازرار', '.تغيير ازرار'
  ];
  const matchedButtonCommand = buttonCommandAliases.find(alias =>
    normalizedButtonText === alias || normalizedButtonText.startsWith(alias + ' ')
  );
  if (matchedButtonCommand) {
    if (!appearanceAuthorized(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تغيير الأزرار متاح لصاحب الرقم المرتبط أو المطوّر فقط.' }, { quoted: m });
      return true;
    }
    const choice = normalizedButtonText.slice(matchedButtonCommand.length).trim();
    if (!choice) {
      await sock.sendMessage(jid, {
        interactive: {
          body: '⚙️ اختر طريقة عرض الأقسام والأوامر لهذا الرقم المرتبط:',
          footer: currentBotAppearance().footer,
          nativeFlow: { buttons: [{
            name: 'single_select',
            buttonParamsJson: JSON.stringify({
              title: '❨ ⚙️ تغيير الأزرار ❩',
              sections: [{ title: 'طرق العرض', rows: [
                { id: '.نظام الازرار قائمة', title: 'قوائم تفاعلية', description: 'الأقسام والأوامر داخل أزرار القوائم الحالية' },
                { id: '.نظام الازرار قسم نص', title: 'زر القسم + أوامره نص', description: 'تختار القسم من زر، ثم تصلك أوامره في رسالة نصية' },
                { id: '.نظام الازرار نص', title: 'رسائل نصية', description: 'الأقسام والأوامر رسائل عادية بدون أزرار' }
              ] }]
            })
          }] }
        }
      }, { quoted: m });
      return true;
    }
    const aliases = new Map([
      ['قائمة', 'buttons'], ['ازرار', 'buttons'], ['قوائم', 'buttons'], ['buttons', 'buttons'],
      ['قسم نص', 'buttons_text'], ['زر القسم نص', 'buttons_text'], ['قائمة نص', 'buttons_text'], ['buttons_text', 'buttons_text'],
      ['نص', 'text'], ['رسائل', 'text'], ['رسائل نصية', 'text'], ['بدون', 'text'], ['بدون ازرار', 'text'], ['text', 'text']
    ]);
    const selectedMode = aliases.get(choice);
    if (!selectedMode) {
      await sock.sendMessage(jid, { text: '⚠️ الاختيار غير صحيح. اكتب .غير الازرار لعرض الاختيارات.' }, { quoted: m });
      return true;
    }
    try {
      saveSonMenuMode(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER, selectedMode);
      const labels = {
        buttons: 'قوائم تفاعلية (الأقسام والأوامر بأزرار)',
        buttons_text: 'زر لاختيار القسم ثم رسالة نصية بأوامر القسم',
        text: 'رسائل نصية (بدون أزرار)'
      };
      await sock.sendMessage(jid, { text: '✅ تم حفظ نظام العرض لهذا الرقم المرتبط فقط: ' + labels[selectedMode] + '\nاكتب .اوامر لعرض القائمة بالنظام الجديد.' }, { quoted: m });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ الإعداد: ' + String(error?.message || error) }, { quoted: m });
    }
    return true;
  }
  if (trimmed === '.مظهر') { await sendAppearanceMenu(sock,jid,sender,m); return true; }
  if (trimmed.startsWith('.مظهر ')) {
    if (!appearanceAuthorized(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تغيير المظهر متاح للمطور أو لصاحب صلاحية الرقم الفرعي فقط.' }, { quoted: m });
      return true;
    }
    const appearanceId = trimmed.slice('.مظهر '.length).trim();
    try {
      const selected = saveBotMessageAppearance(process.env.SHARED_DATA_DIR || process.env.DATA_DIR || '.', process.env.INSTANCE_NUMBER, appearanceId);
      await sock.sendMessage(jid, { text: selected.header + '\n✅ تم تغيير مظهر هذا الرقم إلى ' + selected.name + '.' }, { quoted: m });
    } catch (error) {
      await sock.sendMessage(jid, { text: '❌ تعذر حفظ المظهر: ' + String(error?.message || error) }, { quoted: m });
    }
    return true;
  }
  if (['.اوامر', '.الأوامر', '.الاوامر', '.القائمة', '.رجوع', '.تحديث القائمة', '.ازرار', '.أزرار'].includes(trimmed)) {
    console.log('[SON MENU] .اوامر received:', jid);
    try {
      await sendSonHub(sock,jid,botName,m,await hubAccess());
      console.log('[SON MENU] interactive menu relayed successfully');
    } catch (error) {
      console.error('[SON MENU] interactive menu failed:', error?.stack || error);
      try {
        await sock.sendMessage(jid, {
          text: '⚠️ أمر .اوامر وصل، لكن تعذر إرسال القائمة التفاعلية. تم تسجيل الخطأ في كونسول البوت.'
        }, { quoted: m });
      } catch (fallbackError) {
        console.error('[SON MENU] fallback text failed:', fallbackError?.stack || fallbackError);
      }
    }
    return true;
  }
  if (trimmed === '.كل الاوامر' || trimmed === '.كل الأوامر') {
    await sendAllSonCommands(sock,jid,m);
    return true;
  }
  if (trimmed === '.اقسام' || trimmed === '.أقسام' || trimmed === '.قائمة أقسام' || trimmed.startsWith('.قائمة أقسام ')) {
    await sendSonSections(sock,jid,await hubAccess(),m);
    return true;
  }
  if (trimmed.startsWith('.قسم ')) {
    await sendSonSection(sock,jid,trimmed.slice('.قسم '.length).trim(),await hubAccess(),m,0);
    return true;
  }
  if (trimmed.startsWith('.قائمة أوامر ')) {
    const parts = trimmed.split(/\s+/);
    const id = parts[2];
    const page = parts[3] === undefined ? 0 : Number(parts[3]);
    if (!id || !Number.isInteger(page) || page < 0) {
      await sock.sendMessage(jid,{text:'⚠️ صيغة التنقل غير صحيحة.'},{quoted:m});
      return true;
    }
    await sendSonSection(sock,jid,id,await hubAccess(),m,page);
    return true;
  }
  if (trimmed === '.المطور' || trimmed === '.قائمة المطورين' || trimmed === '.المطورر') {
    if (!isDeveloper(sender) && !isOwner(sender)) { await sock.sendMessage(jid,{text:'⛔ زر المطور متاح للمطور والمالك فقط.'},{quoted:m}); return true; }
    await sendDeveloperAccounts(sock,jid,m); return true;
  }
  if (trimmed === '.مجموعات') {
    if (!isDeveloper(sender) && !isOwner(sender)) {
      await sock.sendMessage(jid,{text:'⛔ الأمر متاح للمالك والمطور فقط.'},{quoted:m});
      return true;
    }
    try {
      const entries=Object.entries(await sock.groupFetchAllParticipating());
      const rows=[];
      for (const [id,meta] of entries) {
        let link='الرابط غير متاح';
        try { const code=await sock.groupInviteCode(id); if(code) link='https://chat.whatsapp.com/'+code; } catch {}
        rows.push('• '+(meta?.subject || id)+'\n  '+link);
      }
      await sock.sendMessage(jid,{text:['*👥 مجموعات هذا الرقم*','',...(rows.length?rows:['لا توجد مجموعات'])].join('\n')},{quoted:m});
    } catch {
      await sock.sendMessage(jid,{text:'تعذر جلب المجموعات حاليًا.'},{quoted:m});
    }
    return true;
  }
  if (trimmed === '.البوت' || trimmed === '.معلومات البوت') { await sendSonInfo(sock,jid,m); return true; }


  if (trimmed === '.تغير الصلاحيات' || trimmed.startsWith('.تغير الصلاحيات ')) {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: 'استخدم الأمر داخل الجروب الخاص برقم البوت.' }, { quoted: m });
      return true;
    }
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ تغيير صلاحيات الرتب متاح للمطور أو مشرف الجروب فقط.' }, { quoted: m });
      return true;
    }
    const value = Number(trimmed.slice('.تغير الصلاحيات'.length).trim());
    if (!Number.isInteger(value) || value < 1 || value > 50) {
      const current = Math.min(50, Math.max(1, Number(db.commandPermissionMinRank) || 43));
      await sock.sendMessage(jid, { text: '🔐 الحد الأدنى الحالي للرتبة: ' + current + '\nلتغييره اكتب: .تغير الصلاحيات 10\nاختر رقمًا من 1 إلى 50. كل رتبة من الرقم المحدد فما فوق تحصل على صلاحيات الأوامر التي تعتمد على الرتبة.' }, { quoted: m });
      return true;
    }
    db.commandPermissionMinRank = value;
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تحديث صلاحيات هذا الرقم. أقل رتبة مسموح لها الآن هي رتبة ' + value + ' وما فوق.' }, { quoted: m });
    return true;
  }

  if (trimmed === '.اداره' || trimmed === '.إدارة') {
    await sendSonSection(sock,jid,'section-10',await hubAccess(),m,0);
    return true;
  }

  if (trimmed === '.المطور') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ لوحة المطور للمالك والمطورين المعتمدين فقط.' }, { quoted: m });
      return true;
    }
    await sock.sendMessage(jid, { text: menuFrame('لوحة المطور', 'أوامر المطور فقط', [
      { icon: '👑', title: 'إدارة المطور', lines: [
        '📱 .المطورر — عرض حسابات المطور (واتساب وفيسبوك وإنستجرام)',
        '👨‍💻 .اضافه مطور @عضو — إضافة مطور مع تأكيد (للمطور المعتمد فقط)',
        '📞 .تغير الرقم الرقم | رسالة — تغيير رقم التواصل ورسالة المطور',
        '👥 .جروبات — عرض جروبات رقم البوت الحالي وروابطها',
        '🖼️ .عرض — عرض الوسائط وفق صلاحيات المطور',
        '🕌 .تفعيل الصلاة | .ايقاف الصلاة — إعداد تنبيهات الصلاة',
        '🛒 .متجر اضافة السعر | السلعة | الإيموجي',
        '🖥️ .اضافه انمي | .اضافه قسم | .اضافه حلقه',
        '🗑️ .حذف قسم | .حذف انمي',
        '✏️ .تغير الاسم الاسم — تغيير اسم هذه النسخة (الاسم القديم .اسم البوت ما زال يعمل)',
        '🧹 .تنظيف — تنظيف ملفات الاستضافة في الخاص فقط',
        '📢 .نشر نص الإعلان — اختيار جروب النشر المصرح به',
        '✏️ .تعديل بيانات الاسم | السن — تعديل بيانات المطور (الأمر القديم ما زال يعمل)',
        '🤖 .ذكاء تشغيل | .ذكاء إيقاف — إعداد خدمة الذكاء الاصطناعي',
        '🌒 .استرا تشغيل | .استرا إيقاف — اختصار متوافق لنفس إعداد SON AI',
        '📊 .تقرير | .تقرير 7 | .تقرير شهر — تقرير نشاط المجموعات (للمطور فقط)',
        '✏️ .تحديد الرسائل — تعديل نص رد أمر وحفظه',
        '📂 .كود — فهرس ملفات المشروع وإرسال ملف محدد (للمطور الأصلي فقط)',
      ] },
      { icon: '📜', title: 'القوانين والمحتوى', lines: [
        '🚫 .اضافه كلمه كلمة | .حذف كلمه كلمة',
        '😀 .اضافه ايموجي 😀 | .حذف ايموجي 😀'
      ] }
    ], botName) });
    return true;
  }

  if (trimmed === '.مواقيت الصلاة') {
    try {
      const location = getUserTimeZone(getUser(sender));
      const schedule = await getPrayerSchedule(location.prayerCity, location.country);
      const t = schedule.timings;
      await sock.sendMessage(jid, {
        text: [
          '🌅 مواقيت الصلاة — ' + location.city,
          '📅 التاريخ: ' + schedule.date,
          '🌄 الفجر: ' + formatPrayerTime(t.Fajr),
          '☀️ الظهر: ' + formatPrayerTime(t.Dhuhr),
          '🌤️ العصر: ' + formatPrayerTime(t.Asr),
          '🌇 المغرب: ' + formatPrayerTime(t.Maghrib),
          '🌙 العشاء: ' + formatPrayerTime(t.Isha)
        ].join('\n')
      });
    } catch {
      await sock.sendMessage(jid, { text: '❌ تعذر جلب مواقيت الصلاة الآن. حاول مرة أخرى لاحقًا.' });
    }
    return true;
  }

  if (cmd === '.حاله') {
    await sendProfile(sock, m, getTargetJid(m) || (jid.endsWith('@g.us') ? m.key.participant || sender : sender));
    await sock.sendMessage(jid, { text: '🟢 SON BOT يعمل\n⏱️ مدة التشغيل: ' + Math.floor(process.uptime()) + ' ثانية' }, { quoted: m });
    return true;
  }
  if (await mediaSearchCommand(sock, m, text)) return true;

  if (cmd === '.عرض') {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ أمر عرض الوسائط للمطورين فقط.' });
      return true;
    }
    return showMedia(sock, m);
  }

  if (cmd === '.استخراج_صوت' || cmd === '.صوت_الفيديو' || trimmed.startsWith('.استخراج صوت')) {
    return extractAudioFromVideo(sock, m);
  }

  if (cmd === '.ملصق' || trimmed.startsWith('.اضافه ملصق')) {
    return createVideoSticker(sock, m, trimmed);
  }



  if (cmd === '.احصائيات') {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '📊 الإحصائيات متاحة داخل المجموعات فقط.' });
      return true;
    }
    const stats = db.messageStats?.[jid] || { total: 0, members: {}, daily: {} };
    const today = stats.daily?.[cairoDateKey()] || { total: 0, members: {} };
    const top = Object.entries(stats.members || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    const lines = top.length ? top.map(([id, count], index) => `${['🥇','🥈','🥉'][index]} @${id.split('@')[0]} — ${count} رسالة`).join('\n') : 'لا توجد بيانات نشاط اليوم بعد.';
    const date = new Date().toLocaleDateString('ar-EG', { timeZone: config.timezone });
    await sock.sendMessage(jid, { text: `📊 إحصائيات النشاط\n📅 التاريخ: ${date}\n💬 إجمالي رسائل المجموعة: ${stats.total || 0}\n📨 رسائل اليوم: ${today.total || 0}\n🏆 أكثر 3 أعضاء إرسالًا للرسائل إجمالًا:\n${lines}`, mentions: top.map(([id]) => id) });
    return true;
  }

  if (cmd === '.معلومات') {
    if (jid.endsWith('@g.us')) {
      const target = getTargetJid(m);
      if (!target) {
        await sock.sendMessage(jid, { text: '👤 استخدم .معلومات بالرد على رسالة العضو أو مع منشن له.' }, { quoted: m });
        return true;
      }
      await sendProfile(sock, m, target);
      return true;
    }

    if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) {
      await sock.sendMessage(jid, { text: '📩 استخدم أمر .معلومات في الخاص مع رقم الهاتف المطلوب.' }, { quoted: m });
      return true;
    }

    const rawInput = trimmed.slice('.معلومات'.length).trim();
    const westernInput = rawInput.replace(/[٠-٩۰-۹]/g, digit => {
      const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
      return String(arabic >= 0 ? arabic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
    });
    const isPhoneJid = /@(s\.whatsapp\.net|c\.us)$/i.test(westernInput);
    const isLid = /@lid$/i.test(westernInput);
    let number = westernInput
      .replace(/^(?:https?:\/\/)?(?:www\.)?wa\.me\//i, '')
      .replace(/@(s\.whatsapp\.net|c\.us)$/i, '')
      .replace(/[\s().-]/g, '')
      .replace(/[^+\d]/g, '');
    number = number.replace(/^\+/, '');
    if (number.startsWith('00')) number = number.slice(2);
    else if (number.startsWith('0')) number = '20' + number.slice(1);
    else if (number.length === 10 && number.startsWith('1')) number = '20' + number;

    if (isLid || !/^\d{8,15}$/.test(number) || (!rawInput && !isPhoneJid)) {
      await sock.sendMessage(jid, {
        text: '⚠️ اكتب رقم الهاتف بصيغة دولية أو محلية مصرية، أو أرسل رابط wa.me.\nأمثلة:\n.معلومات +2010xxxxxxxx\n.معلومات 010xxxxxxxx\n.معلومات 0044xxxxxxxxxx'
      }, { quoted: m });
      return true;
    }

    if (!isDeveloper(sender) && !consumeInfoAccess(sender)) {
      await sock.sendMessage(jid, { text: '🔒 أمر المعلومات في الخاص يحتاج كود استخدام لمرة واحدة.\n👨‍💻 تواصل مع المطور للحصول على كود خاص بك.' }, { quoted: m });
      return true;
    }

    if (typeof sock.onWhatsApp !== 'function') {
      await sock.sendMessage(jid, { text: '❌ فحص أرقام واتساب غير متاح حاليًا.' }, { quoted: m });
      return true;
    }

    try {
      const matches = await sock.onWhatsApp(number);
      const account = Array.isArray(matches) ? matches.find(item => item?.exists && item?.jid) : null;
      if (!account) {
        await sock.sendMessage(jid, { text: '❌ الرقم +' + number + ' لا يظهر كحساب واتساب متاح.' }, { quoted: m });
        return true;
      }

      const target = account.jid;
      const targetNumber = String(target).split('@')[0].split(':')[0].replace(/\D/g, '') || number;
      let resolvedWhatsAppId = account.lid || '';
      if (!resolvedWhatsAppId) {
        try { resolvedWhatsAppId = await sock.signalRepository?.lidMapping?.getLIDForPN?.(target) || ''; } catch {}
      }

      const users = Object.entries(db.users || {});
      const savedEntry = users.find(([key]) =>
        key.split('@')[0].split(':')[0].replace(/\D/g, '') === targetNumber
      ) || users.find(([key]) => key === resolvedWhatsAppId);
      const savedUser = savedEntry?.[1];
      const developer = isDeveloper(target) || isDeveloper(resolvedWhatsAppId);

      let picture = null;
      for (const candidate of [...new Set([target, resolvedWhatsAppId].filter(Boolean))]) {
        try {
          picture = await sock.profilePictureUrl(candidate, 'image');
          if (picture) break;
        } catch {}
      }

      const lines = [
        '🔎 ═══ معلومات واتساب ═══',
        '📱 الرقم: +' + targetNumber,
        '🟢 حساب واتساب: موجود',
        '🖼️ صورة الحساب: ' + (picture ? 'متاحة' : 'غير متاحة بسبب إعدادات الخصوصية أو عدم توفرها'),
        '🆔 معرف واتساب: ' + (savedUser?.whatsappId || resolvedWhatsAppId || 'غير متاح'),
        '👑 الصفة: ' + (developer ? 'المطور 👑' : 'عضو')
      ];
      if (account.name) lines.push('👤 الاسم الظاهر: ' + String(account.name).slice(0, 80));
      if (savedUser) {
        lines.push(
          '━━━━━━━━━━━━━━',
          '🌀 بطاقة SON BOT',
          '🏷️ اللقب: ' + (savedUser.nickname || 'عضو'),
          '👑 الرتبة: ' + (developer ? 'المطور 👑' : (ranks[Number(savedUser.rank)] || 'غير محددة')),
          '⭐ نقاط الخبرة: ' + Number(savedUser.xp || 0)
        );
      } else {
        lines.push('ℹ️ لا توجد بطاقة عضوية محفوظة لهذا الرقم في SON BOT.');
      }

      const response = lines.join('\n');
      if (picture) await sock.sendMessage(jid, { image: { url: picture }, caption: response }, { quoted: m });
      else await sock.sendMessage(jid, { text: response }, { quoted: m });
    } catch (error) {
      console.error('Private number information:', error?.stack || error?.message || error);
      await sock.sendMessage(jid, { text: '❌ تعذر جلب معلومات الرقم الآن. تأكد من الرقم وحاول لاحقًا.' }, { quoted: m });
    }
    return true;
  }
  if ((cmd === '.تفعيل' || cmd === '.ايقاف') && trimmed.includes('الصلاة')) {
    if (!(await canUseDeveloperTools(sock, m, sender))) {
      await sock.sendMessage(jid, { text: '⛔ للمطورين فقط.' });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '🕌 الأمر داخل المجموعة فقط.' });
      return true;
    }
    const group = getDB();
    group.groups[jid] ||= {};
    group.groups[jid].prayerEnabled = cmd === '.تفعيل';
    saveDB(group);
    await sock.sendMessage(jid, { text: cmd === '.تفعيل' ? '🕌 تم تفعيل تنبيهات الصلاة للمجموعة.' : '🔕 تم إيقاف تنبيهات الصلاة.' });
    return true;
  }
  return false;
}