import os from 'node:os';
import { generateWAMessageFromContent, proto } from 'baileys';
import { SON_COMMAND_CATALOG } from './commandCatalog.js';
import { SON_FIRST_100 } from './first100.js';
import { SON_SECOND_100 } from './second100.js';
import { getDB, getUser, saveDB } from '../database/db.js';
import { getTargetJid } from '../utils/helpers.js';
import { ranks, config } from '../config/settings.js';
import { isDeveloper, hasRankPermission, isOwner } from '../utils/permissions.js';
import { showMedia, createVideoSticker, extractAudioFromVideo } from '../system/media.js';
import { sendGamesHtmlApp } from '../games/chess.js';
import { mediaSearchCommand } from '../system/mediaSearch.js';
import { getPrayerSchedule } from '../system/prayer.js';
import { sendProfile } from '../system/profile.js';
import { consumeInfoAccess } from '../system/infoAccess.js';
import { getUserTimeZone } from '../system/worldTime.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';
import { withSonMessageLinks, sonMessageLinkButtons, sendSonConfiguredImage } from '../system/sonMissingCommands.js';
import { BOT_APPEARANCES, readBotMessageTheme, saveBotMessageAppearance } from '../../src/bot-message-theme.js';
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
    '🌐 https://son.fadehost.app/anime.html'
  ] },
  { icon: '👤', title: 'ملفك الشخصي', lines: [
    '🏷️ .لقب', '✏️ .لقبي اللقب', '👤 .بروفايل', '🖼️ .تعديل بروفايل',
    'ℹ️ .معلومات', '🟢 .حاله', '🌍 .توقيت', '🕒 .وقتي'
  ] },
  { icon: '💰', title: 'البنك والمتجر', lines: [
    '🏦 .بنك', '💵 .محفظه', '💸 .تحويل 40 @شخص',
    '🛒 .متجر', '📦 .ممتلكاتي'
  ] },
  { icon: '📖', title: 'القرآن والصلاة', lines: [
    '📖 .قرآن', '📚 .تفسير 2:255', '🕌 .صلاه',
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
  '.اداره','.رابط','.تحديد الأساسي','.تحديد الاستقبال','.تحقق','.تنظيف',
  '.تعديل القوانين','.قوانين','.تعديل الوصف','.طرد','.رفع مشرف',
  '.تنزيل مشرف','.منشن','.معلومات','.ترحيب تشغيل','.ترحيب إيقاف',
  '.رابط الأساسي','.تغير الاسم','.إبقاء','.قبول','.قبول الكل','.لعبي',
  '.لقبي في المجموعة','.رسالة المجموعة','.إعدادات المجموعة'
];
const SON_SECURITY_COMMANDS = [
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
  '.تحميل','.يوتيوب','.فيديو','.صوت','.بحث يوتيوب','.بحث فيديو','.بحث صوت',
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
  '.ذكاء','.بحث','.بحث ويب','.اسأل','.شرح','.تلخيص','.ترجمة','.تصحيح',
  '.إعادة صياغة','.كتابة','.فكرة','.قصة','.شخصية','.اسماء','.مصادر',
  '.مقارنة','.حلل نص','.لخص رابط','.سؤال وجواب','.مساعد برمجة',
  '.شرح كود','.فحص كود','.اقتراح كود','.إيقاف الذكاء','.حالة الذكاء'
];
const SON_PRAYER_COMMANDS = [
  '.صلاه','.تذكير الصلاة تشغيل','.تذكير الصلاة إيقاف',
  '.مواقيت الصلاة','.تحديد البلد','.تحديد المدينة',
  '.الفجر','.الشروق','.الظهر','.العصر','.المغرب','.العشاء',
  '.الصلاة القادمة','.الوقت المتبقي للصلاة','.إعدادات الصلاة','.اتجاه القبلة',
  '.التاريخ الهجري','.رمضان','.إمساكية','.أذكار الصباح','.أذكار المساء','.أذكار النوم',
  '.دعاء'
];
const SON_QURAN_COMMANDS = [
  '.قرآن','.سورة','.تفسير قرآن','.حديث','.أحاديث','.أدعية',
  '.سور','.آية','.بحث قرآن','.جزء','.صفحة قرآن','.استماع قرآن',
  '.قارئ','.قراء','.بحث حديث','.شرح حديث','.تسبيح',
  '.عداد التسبيح','.إعادة التسبيح','.ورد يومي','.إنجاز الورد',
  '.سجل الورد','.معلومات إسلامية','.مصدر ديني'
];
const SON_DEVELOPER_COMMANDS = [
  '.نشر','.جروبات','.استخرج','.استخرجها','.مطور','.لوحة المطور',
  '.إحصائيات المطور','.إعدادات البوت','.حالة الاستضافة','.فحص البوت',
  '.فحص الأوامر','.قائمة المطورين','.إضافة مطور','.حذف مطور','.عرض',
  '.تحديث البوت','.إعادة تشغيل','.سجل الأخطاء','.أخطاء','.تست','.بنج','.ram','.تغير الصلاحيات','.ترقيه',
  '.تنظيف ملفات مؤقتة','.صوره رساله','.اضافه روابط','.امر','.رابط رساله','.كود'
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
const SON_GENERAL_UTILITY_COMMANDS = ['.توقيت','.وقتي','.زواج','.طلاق','.الموقع','.عدد الكلمات','.عدد الحروف','.عدد الأسطر','.عكس النص','.تنظيف النص','.إزالة التشكيل','.ترقيم الأسطر','.ترتيب الأسطر','.عكس ترتيب الأسطر','.حذف الأسطر المكررة','.دمج الأسطر','.تقسيم النص','.تكرار النص','.اختصار النص','.ترميز نص','.فك ترميز نص','.تحويل الأرقام','.حساب','.نسبة','.مقارنة نصين', ".استخراج الروابط", ".استخراج الأرقام", ".استخراج الإيميلات", ".استخراج الهاشتاقات", ".استخراج المنشنات", ".استخراج الإيموجي", ".حذف الإيموجي", ".عكس ترتيب الكلمات", ".ترتيب الكلمات", ".حذف الكلمات المكررة", ".عد الكلمات المكررة", ".أطول كلمة", ".أقصر كلمة", ".تحويل النص لأحرف كبيرة", ".تحويل النص لأحرف صغيرة", ".تبديل حالة الأحرف", ".حذف علامات الترقيم", ".تنسيق قائمة", ".حذف التكرار من قائمة", ".ترتيب أرقام", ".جمع أرقام", ".متوسط أرقام", ".وسيط أرقام", ".منوال أرقام", ".أكبر رقم", ".أصغر رقم", ".مدى الأرقام", ".تحويل حرارة", ".تحويل طول", ".تحويل وزن", ".تحويل بيانات"];
const SON_PROFILE_EXTRA_COMMANDS = ['.تعديل بروفايل','.لقبه','.تأكيد حذف بياناتي','.ملاحظاتي','.ملاحظة','.حذف ملاحظة','.تعديل ملاحظة','.بحث ملاحظة','.تثبيت ملاحظة','.إلغاء تثبيت ملاحظة','.نسخ ملاحظة','.إحصائيات ملاحظاتي','.مسح ملاحظاتي','.تأكيد مسح ملاحظاتي','.مهامي','.مهمة','.إنجاز مهمة','.حذف مهمة','.تعديل مهمة','.أولوية مهمة','.مهام مكتملة','.بحث مهمة','.مسح المهام المكتملة','.إحصائيات مهامي'];
const SON_RANK_EXTRA_COMMANDS = ['.سجل ترقياتي'];
const SON_PROJECT_COMMANDS = ['.المشاريع','.مشاريعي','.شراء مشروع','.اسم المشروع'];
const SON_GAME_EXTRA_COMMANDS = ['.الجاسوس','.احزر شخصية','.مبارزة','.يوغي','.خمن','.انهاء'];

const SON_STATS_COMMANDS = [
  '.الأعضاء','.عضو','.المشرفين','.المالك','.المطورين','.إحصائيات',
  '.نشاط المجموعة','.أكثر الأعضاء نشاطًا','.أقل الأعضاء نشاطًا','.نشاطي في المجموعة',
  '.تقرير المجموعة','.تقرير العضو','.تاريخ الانضمام','.الأعضاء الجدد',
  '.الأعضاء المغادرون','.عدد الرسائل',
  '.سجل الإدارة','.سجل الطرد','.سجل الكتم','.سجل الترحيب','.سجل الانضمام',
  '.إحصائيات البوت','.تصدير التقرير'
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
  ...SON_PAIRING_COMMANDS,
  ...SON_STATS_COMMANDS,
  ...SON_GENERAL_UTILITY_COMMANDS,
  ...SON_PROFILE_EXTRA_COMMANDS,
  ...SON_RANK_EXTRA_COMMANDS,
  ...SON_PROJECT_COMMANDS,
  ...SON_GAME_EXTRA_COMMANDS
]);
const SON_COMMAND_NAMES = new Set([...SON_COMMAND_CATALOG.flatMap(section => section.commands), ...SON_COMPETITION_COMMANDS, ...SON_GROUP_COMMANDS, ...SON_SECURITY_COMMANDS, ...SON_MEDIA_COMMANDS, ...SON_DOWNLOAD_COMMANDS, ...SON_ANIME_COMMANDS, ...SON_AI_COMMANDS, ...SON_PRAYER_COMMANDS, ...SON_QURAN_COMMANDS, ...SON_DEVELOPER_COMMANDS, ...SON_PAIRING_COMMANDS]);
const canonicalCommandNames = new Set(SON_COMMAND_CATALOG.flatMap(section => section.commands));
const canonicalCommandRoots = new Set([...canonicalCommandNames].map(command => command.split(/\s+/)[0]));
export const SON_RETIRED_LEGACY_COMMANDS = new Set(
  [...new Set(LEGACY_COMMAND_SECTIONS.filter(section => !section.adminOnly && !section.developerOnly).flatMap(section => section.commands))]
    .filter(command => !canonicalCommandNames.has(command) && !canonicalCommandRoots.has(command.split(/\s+/)[0]))
);
export function isRetiredSonLegacyCommand(value) {
  const command = String(value || '').trim().split(/\s+/).slice(0, 4).join(' ');
  return SON_RETIRED_LEGACY_COMMANDS.has(command);
}
export const SON_COMMAND_SECTIONS = SON_COMMAND_CATALOG.map((section,index) => ({
  ...section,
  title: SON_COMMAND_ICONS[index] + ' ' + section.title,
  commands: [...new Set([...section.commands.filter(command => SON_IMPLEMENTED_COMMANDS.has(command)), ...(index === 0 ? SON_GENERAL_UTILITY_COMMANDS : []), ...(index === 1 ? SON_PROFILE_EXTRA_COMMANDS : []), ...(index === 2 ? SON_RANK_EXTRA_COMMANDS : []), ...(index === 4 ? SON_PROJECT_COMMANDS : []), ...(section.id === 'section-8' ? SON_GAME_EXTRA_COMMANDS : []), ...(index === 8 ? SON_COMPETITION_COMMANDS.filter(command => section.commands.includes(command)) : []), ...(index === 9 ? SON_GROUP_COMMANDS : []), ...(index === 10 ? SON_SECURITY_COMMANDS : []), ...(index === 12 ? SON_DOWNLOAD_COMMANDS : []), ...(index === 13 ? SON_MEDIA_COMMANDS : []), ...(index === 14 ? SON_ANIME_COMMANDS : []), ...(index === 15 ? SON_AI_COMMANDS : []), ...(index === 16 ? SON_PRAYER_COMMANDS : []), ...(index === 17 ? SON_QURAN_COMMANDS : []), ...(index === 11 ? SON_STATS_COMMANDS : []), ...(index === 18 ? SON_DEVELOPER_COMMANDS : []), ...(index === 19 ? SON_PAIRING_COMMANDS : [])])].filter(command => command !== '.بكاسا'),
  adminOnly: index === 9 || index === 10,
  developerOnly: index === 18,
  ownerCommands: index === 18 ? ['.تحديث البوت','.تغير الصلاحيات','.صوره رساله'] : index === 19 ? ['.تحديد الرقم الأساسي','.تحديد لقب الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم','.تأكيد التنصيب','.إعادة ربط الرقم'] : [],
  developerCommands: index === 19 ? ['.ارقام البوت','.تفاصيل رقم','.تحديد الرقم الأساسي','.تحديد لقب الرقم','.حالة الرقم','.مجموعات الرقم','.صلاحيات الرقم','.تعديل صلاحيات الرقم','.إيقاف الرقم','.تشغيل الرقم','.فصل الرقم','.إعادة ربط الرقم','.سجل التنصيب','.معلومات التنصيب','.إلغاء التنصيب','.تأكيد التنصيب','.اختبار الرقم','.تحديث بيانات الرقم','.تعيين مجموعة الرقم','.تعيين استقبال الرقم','.مزامنة الأرقام','.تقرير الأرقام','.مساعدة التنصيب'] : []
})).filter(section => section.commands.length > 0);
const visibleSectionCommands = (section, access) => section.commands.filter(command => (!(section.developerCommands || []).includes(command) || access.isDeveloper) && (!(section.ownerCommands || []).includes(command) || access.isOwner));
const countHubCommands = (sections, access) => new Set(sections.flatMap(section => visibleSectionCommands(section, access))).size;

function sonHubHeader(botName,count) {
 const uptime=Math.floor(process.uptime()), h=String(Math.floor(uptime/3600)).padStart(2,'0'), m=String(Math.floor(uptime%3600/60)).padStart(2,'0'), s=String(uptime%60).padStart(2,'0');
 const appearance=currentBotAppearance();
 return [appearance.header,appearance.emblem+' '+appearance.name,'','📋 اختر الصفحة من الأزرار بالأسفل','🟢 الحالة: يعمل','📜 الأوامر المتاحة: '+count,'⏱️ التشغيل: '+h+':'+m+':'+s,'🌐 son.fadehost.app',appearance.footer].join('\n');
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
  const pairs=[[/يوغي|مبارزه/, '🃏'],[/شطرنج/,'♟️'],[/لعب|العاب|ألعاب/,'🎮'],[/انمي|أنمي/,'🎞️'],[/بحث|تخمين/,'🔎'],[/اداره|مشرف|حظر|ايقاف/,'🛡️'],[/صلاه|صلاة|قرآن|قران/,'📖'],[/بنك|مال|رصيد/,'💰'],[/صوره|ستيكر|وسائط/,'🖼️'],[/صوت|اغنيه/,'🎵'],[/مطور|اعداد|مظهر/,'⚙️'],[/معلومات|معلومات|لقبي/,'ℹ️'],[/جاسوس/,'🕵️'],[/رئيسيه/,'🏠'],[/رابط/,'🔗']];
  return pairs.find(([re])=>re.test(t))?.[1] || '🔹';
}
function sectionEmoji(title){return commandEmoji(title);}
async function sendSonMenuFlow(sock, jid, body, buttons, quoted, mentions = []) {
  const message = generateWAMessageFromContent(jid, {
    viewOnceMessage: { message: { interactiveMessage: proto.Message.InteractiveMessage.create({
      body: { text: body },
      ...(mentions.length ? { contextInfo: { mentionedJid: mentions } } : {}),
      nativeFlowMessage: { buttons }
    }) } }
  }, { userJid: sock.user?.id, quoted });
  await sock.relayMessage(jid, message.message, { messageId: message.key.id });
}
async function sendSonSections(sock,jid,access,quoted) {
  const available = SON_COMMAND_SECTIONS.filter(s => (!s.adminOnly || access.canAdmin) && (!s.developerOnly || access.isDeveloper || access.isOwner));
  const entries = available.map(s => ({ section: s, alias: SON_LEGACY_SECTION_ALIASES.find(a => a.id === s.id)?.alias }));
  const lines = [
    '📚 *قائمة الأقسام*', '━━━━━━━━━━━━',
    ...entries.map(({section}, i) => (i+1)+'. '+section.title+' — '+(["الرئيسية","ملفي","رتبتي","البنك","المتجر","الوظائف","المزرعة","قسم_الالعاب","المسابقات","قسم_الادارة","قسم_الحماية","الاحصائيات","تحميلات","وسائط","أنميات","ذكاء","مواقيت","ديني","مطور","قسم_التنصيب"][Number(section.id.split('-')[1])-1] ? '.'+["الرئيسية","ملفي","رتبتي","البنك","المتجر","الوظائف","المزرعة","قسم_الالعاب","المسابقات","قسم_الادارة","قسم_الحماية","الاحصائيات","تحميلات","وسائط","أنميات","ذكاء","مواقيت","ديني","مطور","قسم_التنصيب"][Number(section.id.split('-')[1])-1] : '.قسم '+section.id)),
    '', '↩️ الرئيسية: .اوامر'
  ];
  await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
}
async function sendSonSection(sock,jid,id,access,quoted,page=0) {
  const section = SON_COMMAND_SECTIONS.find(item => item.id === id);
  if (!section ||
      (section.adminOnly && !access.canAdmin) ||
      (section.developerOnly && !access.isDeveloper && !access.isOwner)) {
    await sock.sendMessage(jid, { text: '⛔ هذا القسم غير متاح لحسابك أو أن القسم غير موجود.' }, { quoted });
    return;
  }
  const sectionCommands = [
    ...section.commands,
    ...(id === 'section-8' && !section.commands.includes('.المهام') ? ['.المهام'] : []),

  ];
  const visibleCommands = sectionCommands.filter(command =>
    command !== '.مظهر' && !command.startsWith('.مظهر ') &&
    (!(section.developerCommands || []).includes(command) || access.isDeveloper) &&
    (!(section.ownerCommands || []).includes(command) || access.isOwner)
  );
  const commands = visibleCommands;
  const alias = SON_LEGACY_SECTION_ALIASES.find(item => item.id === id)?.alias;
  if (id === 'section-1') {
    const lines = [
      '*⪩ الـرئـيـسـيـة والـخـدمـات ⪨*',
      '── ⋅ ⋅ ── 🌒 ── ⋅ ⋅ ──',
      '',
      '• عدد الأوامر المدرجة: '+commands.length,
      '',
      ...commands.map((command, index) => commandEmoji(command)+' '+String(index+1).padStart(2,'0')+' │ '+command),
      '',
      '↩️ الأقسام: .اقسام',
      '🏠 القائمة: .اوامر'
    ];
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
    return;
  }
  const lines = [
    ...sonMenuClock(countHubCommands(SON_COMMAND_SECTIONS.filter(s => (!s.adminOnly || access.canAdmin) && (!s.developerOnly || access.isDeveloper || access.isOwner)), access)),
    sectionEmoji(section.title)+' *'+section.title+'*',
    '------------------------------',
    'الأوامر المتاحة — ' + commands.length,
    '',
    ...commands.map((command, index) => commandEmoji(command) + ' ' + String(index + 1) + '. ' + command)
  ];
  lines.push('', '↩️ قائمة الأقسام: .اقسام');
  if (alias) lines.push('📌 أمر القسم: ' + alias);
  
  lines.push('', currentBotAppearance().footer);
  const text = lines.join('\n');
  await sock.sendMessage(jid, { text }, { quoted });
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
  const available = SON_COMMAND_SECTIONS.filter(s => (!s.adminOnly || access.canAdmin) && (!s.developerOnly || access.isDeveloper || access.isOwner));
  const hour = Number(new Intl.DateTimeFormat('en-GB',{timeZone:config.timezone || 'Africa/Cairo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const up = Math.floor(process.uptime());
  const duration = [Math.floor(up/3600),Math.floor(up%3600/60),up%60].map(n=>String(n).padStart(2,'0')).join(':');
  const sender = quoted.key.participantPn || quoted.key.participant || quoted.key.remoteJid;
  const mention = '@'+String(sender).split('@')[0].split(':')[0];
  const textBody = [
    '.─ִ╾ׄ─ִ─ִ╾ ࣪🌒.─ִ╾ׄ─ִ─ִ╾ ࣪','',
    '*『🔮』 أهلاً بك يا '+mention+'*',
    '*『✨』 '+(hour<12?'صباح الخير ☀️':'مساء الخير 🌙')+'*','',
    '*⦗ 🏮 ⦘ ⦂ البريفكس ↜ ⟦ . ⟧*',
    '*⦗ 📜 ⦘ ⦂ عدد الأوامر ↜ ⟦ '+countHubCommands(available,access)+' ⟧*',
    '*⦗ 👑 ⦘ ⦂ المطور ↜ ⟦ SON ⟧*',
    '*⦗ ⏱️ ⦘ ⦂ مدة التشغيل ↜ ⟦ '+duration+' ⟧*','',
    '.─ִ╾ׄ─ִ─ִ╾ ࣪🌒.─ִ╾ׄ─ִ─ִ╾ ࣪',
    '📚 .اقسام',
    '🧰 .ادوات',
    '👑 .المطور',
    'ℹ️ .البوت'
  ].join('\n');
  console.log('[SON MENU] sending text', jid);
  const sent = await sock.sendMessage(jid, { text: textBody, mentions: [sender] }, { quoted });
  console.log('[SON MENU] text sent', jid, sent?.key?.id || 'no-id');
}

async function sendDeveloperAccounts(sock,jid,quoted) {
  const accounts = [
    ['واتساب','SON_WHATSAPP_URL'],
    ['فيسبوك','SON_FACEBOOK_URL'],
    ['إنستجرام','SON_INSTAGRAM_URL']
  ];
  const buttons = [];
  const lines = ['*『👑』 حسابات المطور — SON*','━━━━━━━━━━━━',''];
  for (const [label,key] of accounts) {
    let url = String(process.env[key] || '').trim();
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new Error('HTTPS required');
      buttons.push({name:'cta_url',buttonParamsJson:JSON.stringify({display_text:label,url,merchant_url:url})});
      lines.push('• '+label);
    } catch { lines.push('• '+label+' — غير مضاف'); }
  }
  lines.push('',currentBotAppearance().footer);
  buttons.push({name:'quick_reply',buttonParamsJson:JSON.stringify({display_text:'Menu',id:'.اوامر'})});
  await sendSonMenuFlow(sock,jid,lines.join('\n'),buttons,quoted);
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

