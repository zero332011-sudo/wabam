import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import dotenv from 'dotenv';
import { getDB, reloadDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';

export const SON_DIAGNOSTIC_COMMANDS = [
  '.معلومات النظام', '.إصدار البوت', '.وقت التشغيل', '.استهلاك الذاكرة', '.استهلاك المعالج',
  '.مساحة التخزين', '.حالة قاعدة البيانات', '.فحص قاعدة البيانات', '.حالة الاتصال', '.فحص الاتصال',
  '.حالة المهام المجدولة', '.قائمة المهام المجدولة', '.سجل النظام', '.تصدير سجل النظام',
  '.مستوى السجل', '.تغيير مستوى السجل', '.فحص التبعيات', '.حالة التبعيات',
  '.فحص الإعدادات', '.التحقق من الإعدادات', '.تقرير التشخيص', '.معرف الجلسة',
  '.حالة الجلسة', '.إعادة تحميل الإعدادات', '.فحص سلامة البيانات'
];

const clean = value => String(value || '').trim().slice(0, 300);
const DATA_ROOT = path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.');
const DB_FILE = path.resolve(process.env.DB_FILE || path.join(DATA_ROOT, 'database', 'data.json'));
const require = createRequire(import.meta.url);
const packageFile = path.resolve(process.cwd(), 'package.json');
const readPackage = () => JSON.parse(fs.readFileSync(packageFile, 'utf8'));
const uptime = seconds => {
  const value = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(value / 86400);
  const hours = Math.floor(value % 86400 / 3600);
  const minutes = Math.floor(value % 3600 / 60);
  return (days ? days + ' يوم ' : '') + hours + ' ساعة ' + minutes + ' دقيقة';
};
const size = bytes => {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  if (value < 1024 * 1024 * 1024) return (value / 1024 / 1024).toFixed(2) + ' MB';
  return (value / 1024 / 1024 / 1024).toFixed(2) + ' GB';
};
const logPath = () => {
  const configured = String(process.env.WABAM_LOG_FILE || process.env.LOG_FILE || '').trim();
  if (!configured) return null;
  const resolved = path.resolve(configured);
  return resolved;
};
const dependencyStatus = () => {
  let pkg = {};
  try { pkg = readPackage(); } catch {}
  const names = [...new Set(['baileys', '@whiskeysockets/baileys', '@ffmpeg-installer/ffmpeg', 'dotenv', ...Object.keys(pkg.dependencies || {})])];
  return names.map(name => {
    try { return { name, installed: true, path: require.resolve(name + '/package.json') }; }
    catch {
      try { return { name, installed: true, path: require.resolve(name) }; }
      catch { return { name, installed: false }; }
    }
  });
};
const configChecks = () => [
  { name: 'BOT_TOKEN', required: true, present: Boolean(process.env.BOT_TOKEN) },
  { name: 'OWNER_NUMBER', required: true, present: Boolean(process.env.OWNER_NUMBER || process.env.OWNER_JID) },
  { name: 'GEMINI_API_KEY', required: false, present: Boolean(process.env.GEMINI_API_KEY) },
  { name: 'YOUTUBE_API_KEY', required: false, present: Boolean(process.env.YOUTUBE_API_KEY) },
  { name: 'DATA_DIR', required: false, present: Boolean(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH) }
];

export async function sonDiagnosticCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_DIAGNOSTIC_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const admin = isDeveloper(sender) || isOwner(sender);
  if (!admin) {
    await send('⛔ أوامر التشخيص متاحة لمالك البوت والمطورين المعتمدين فقط.');
    return true;
  }

  if (command === '.معلومات النظام') {
    await send('🖥️ 『 معلومات النظام 』\nالنظام: ' + os.platform() + ' ' + os.release() +
      '\nالمعمارية: ' + os.arch() + '\nNode.js: ' + process.version +
      '\nالمعالجات: ' + os.cpus().length + '\nالذاكرة الكلية: ' + size(os.totalmem()) +
      '\nالذاكرة المتاحة: ' + size(os.freemem()));
    return true;
  }

  if (command === '.إصدار البوت') {
    let version = 'غير معروف';
    try { version = readPackage().version || version; } catch {}
    const commit = String(process.env.BUILD_COMMIT || process.env.GIT_COMMIT || '').slice(0, 12);
    await send('📦 إصدار SON BOT: ' + version + (commit ? '\nCommit: ' + commit : '') +
      '\nNode.js: ' + process.version);
    return true;
  }

  if (command === '.وقت التشغيل') {
    await send('⏱️ مدة تشغيل العملية: ' + uptime(process.uptime()) +
      '\nمدة تشغيل النظام: ' + uptime(os.uptime()));
    return true;
  }

  if (command === '.استهلاك الذاكرة') {
    const memory = process.memoryUsage();
    await send('🧠 『 استهلاك الذاكرة 』\nRSS: ' + size(memory.rss) +
      '\nHeap مستخدم: ' + size(memory.heapUsed) + '\nHeap إجمالي: ' + size(memory.heapTotal) +
      '\nExternal: ' + size(memory.external));
    return true;
  }

  if (command === '.استهلاك المعالج') {
    const load = os.loadavg();
    await send('⚙️ 『 حمل المعالج 』\nعدد الأنوية: ' + os.cpus().length +
      '\nمتوسط الحمل 1 دقيقة: ' + (load[0] ?? 0).toFixed(2) +
      '\n5 دقائق: ' + (load[1] ?? 0).toFixed(2) +
      '\n15 دقيقة: ' + (load[2] ?? 0).toFixed(2) +
      '\nملاحظة: هذه قراءة حمل النظام وليست نسبة CPU خاصة بعملية البوت.');
    return true;
  }

  if (command === '.مساحة التخزين') {
    try {
      const stat = fs.statfsSync(DATA_ROOT);
      const total = Number(stat.blocks) * Number(stat.bsize);
      const free = Number(stat.bavail) * Number(stat.bsize);
      await send('💾 مساحة وحدة التخزين\nالمسار: ' + DATA_ROOT +
        '\nالإجمالي: ' + size(total) + '\nالمتاح: ' + size(free) +
        '\nالمستخدم: ' + size(total - free));
    } catch (error) { await send('⚠️ تعذر قراءة مساحة التخزين: ' + (error.message || error)); }
    return true;
  }

  if (command === '.حالة قاعدة البيانات' || command === '.فحص قاعدة البيانات' || command === '.فحص سلامة البيانات') {
    try {
      const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const valid = raw && typeof raw === 'object' && !Array.isArray(raw) &&
        raw.users && typeof raw.users === 'object' && raw.groups && typeof raw.groups === 'object';
      const db = getDB();
      const detail = 'الحالة: ' + (valid ? 'سليمة' : 'بنية غير مكتملة') +
        '\nالإصدار: ' + (raw.schemaVersion || 'قديم') +
        '\nالمستخدمون: ' + Object.keys(db.users || {}).length +
        '\nالمجموعات: ' + Object.keys(db.groups || {}).length;
      if (command === '.حالة قاعدة البيانات') {
        await send('🗄️ ' + detail + '\nحجم الملف: ' + size(fs.statSync(DB_FILE).size));
      } else if (command === '.فحص قاعدة البيانات') {
        const checks = [
          ['users', raw.users && typeof raw.users === 'object'],
          ['groups', raw.groups && typeof raw.groups === 'object']
        ];
        await send('🔍 فحص قاعدة البيانات\n' + detail + '\n' +
          checks.map(([name, ok]) => (ok ? '✅ ' : '❌ ') + name).join('\n'));
      } else {
        const arrays = ['sonTeams','sonServices','sonServiceOrders','sonServicePackages','sonServiceSubscriptions','sonServiceInvoices','sonServiceRefunds','sonServiceCoupons','sonEvents','sonKnowledgeArticles','sonKnowledgeCategories','sonKnowledgeSuggestions','sonKnowledgeFaq','sonQualityReviews','sonQualityStandards','sonQualitySchedules','sonContacts','sonContactGroups','sonSavedMessages','sonMessageTemplates','sonOutgoingMessageLogs','sonTranslations','sonTranslationGlossary'];
        const malformed = arrays.filter(key => raw[key] !== undefined && !Array.isArray(raw[key]));
        let serializable = true;
        try { JSON.stringify(raw); } catch { serializable = false; }
        await send('🛡️ فحص سلامة البيانات\n' +
          (valid && serializable && !malformed.length ? '✅ بنية البيانات قابلة للقراءة والحفظ.' : '❌ تم رصد مشكلة في بنية البيانات.') +
          (malformed.length ? '\nحقول غير سليمة: ' + malformed.join('، ') : '\nلم يتم رصد حقول قوائم غير سليمة.'));
      }
    } catch (error) { await send('❌ فشل فحص قاعدة البيانات: ' + (error.message || error)); }
    return true;
  }

  if (command === '.حالة الاتصال') {
    const readyState = sock.ws?.readyState;
    const connected = Boolean(sock.user) && (readyState === undefined || readyState === 1);
    await send((connected ? '🟢' : '🔴') + ' اتصال واتساب: ' + (connected ? 'متصل حسب حالة المقبس' : 'غير متصل أو غير مكتمل') +
      '\nالحساب المسجل: ' + (sock.user?.id ? 'نعم' : 'لا') +
      '\nحالة WebSocket: ' + (readyState === undefined ? 'غير متاحة' : readyState));
    return true;
  }
  if (command === '.فحص الاتصال') {
    const checks = [
      ['الحساب', Boolean(sock.user?.id)],
      ['إرسال الرسائل', typeof sock.sendMessage === 'function'],
      ['أحداث الاتصال', Boolean(sock.ev && typeof sock.ev.on === 'function')],
      ['WebSocket', sock.ws?.readyState === undefined || sock.ws.readyState === 1]
    ];
    await send('🔎 فحص بنية الاتصال\n' + checks.map(([name, ok]) => (ok ? '✅ ' : '❌ ') + name).join('\n') +
      '\nهذا فحص محلي ولا يرسل رسالة إلى أي جهة.');
    return true;
  }

  if (command === '.حالة المهام المجدولة' || command === '.قائمة المهام المجدولة') {
    const db = getDB();
    const rows = [
      ...(db.sonQualitySchedules || []).filter(item => item.active).map(item => ({ id: item.id, name: item.title, next: item.nextAt, type: 'مراجعة جودة' })),
      ...(db.sonServiceSubscriptions || []).filter(item => item.status === 'renewal_pending').map(item => ({ id: item.id, name: item.packageName, next: item.renewalRequestedAt, type: 'تجديد باقة' })),
      ...(db.fileBackupSchedule?.intervalDays ? [{ id: db.fileBackupSchedule.lastId || 'backup', name: 'نسخ قاعدة البيانات', next: db.fileBackupSchedule.nextAt, type: 'نسخ احتياطي' }] : [])
    ];
    await send('🗓️ 『 ' + command.slice(1) + ' 』\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.type + ': ' + item.name +
        ' — ' + (item.next ? new Date(item.next).toLocaleString('ar-EG') : 'بانتظار المراجعة')).join('\n')
      : 'لا توجد مهام مجدولة نشطة.'));
    return true;
  }

  if (command === '.سجل النظام' || command === '.تصدير سجل النظام') {
    if (!admin) { await send('⛔ عرض سجل النظام متاح للمطور فقط.'); return true; }
    const file = logPath();
    if (!file || !fs.existsSync(file)) {
      await send('لا يوجد ملف سجل دائم مضبوط. أضف WABAM_LOG_FILE في إعدادات الاستضافة لتفعيل قراءة السجل وتصديره.');
      return true;
    }
    try {
      const content = fs.readFileSync(file, 'utf8');
      const tail = content.split(/\r?\n/).slice(command === '.سجل النظام' ? -40 : -500).join('\n');
      if (command === '.سجل النظام') await send('📜 آخر أسطر سجل النظام\n' + tail.slice(-8000));
      else await sock.sendMessage(jid, { document: Buffer.from(tail), mimetype: 'text/plain', fileName: 'son-system-log.txt' }, { quoted: message });
    } catch (error) { await send('⚠️ تعذر قراءة سجل النظام: ' + (error.message || error)); }
    return true;
  }

  if (command === '.مستوى السجل') {
    const db = getDB();
    await send('📊 مستوى السجل الحالي: ' + (process.env.LOG_LEVEL || db.systemLogLevel || 'info') +
      '\nالمستويات: debug / info / warn / error');
    return true;
  }

  if (command === '.تغيير مستوى السجل') {
    if (!admin) { await send('⛔ تغيير مستوى السجل للمطور فقط.'); return true; }
    const level = args.toLowerCase();
    if (!['debug', 'info', 'warn', 'error'].includes(level)) {
      await send('استخدم: .تغيير مستوى السجل debug أو info أو warn أو error');
      return true;
    }
    const db = getDB();
    db.systemLogLevel = level;
    process.env.LOG_LEVEL = level;
    saveDB(db);
    await send('تم حفظ مستوى السجل: ' + level + '. قد تتطلب بعض وحدات التسجيل إعادة تشغيل لتطبيقه بالكامل.');
    return true;
  }

  if (command === '.فحص التبعيات' || command === '.حالة التبعيات') {
    const rows = dependencyStatus();
    const missing = rows.filter(item => !item.installed);
    if (command === '.فحص التبعيات') {
      await send('📦 نتيجة فحص التبعيات\nالمثبتة: ' + (rows.length - missing.length) + '/' + rows.length +
        '\n' + (missing.length ? 'غير موجودة:\n' + missing.map(item => '• ' + item.name).join('\n') : 'لم يتم رصد اعتماد مفقود ضمن القائمة المحددة.'));
    } else {
      await send('📦 حالة التبعيات\n' + rows.map(item => (item.installed ? '✅ ' : '❌ ') + item.name).join('\n'));
    }
    return true;
  }

  if (command === '.فحص الإعدادات' || command === '.التحقق من الإعدادات') {
    const rows = configChecks();
    const missing = rows.filter(item => item.required && !item.present);
    if (command === '.فحص الإعدادات') {
      await send('⚙️ فحص الإعدادات\n' + rows.map(item =>
        (item.present ? '✅ ' : item.required ? '❌ ' : '▫️ ') + item.name + (item.required ? ' (مطلوب)' : ' (اختياري)')).join('\n') +
        '\nلا يتم عرض قيم المفاتيح أو كلمات المرور.');
    } else {
      await send(missing.length
        ? '❌ إعدادات مطلوبة ناقصة: ' + missing.map(item => item.name).join('، ')
        : '✅ تم اجتياز التحقق من وجود الإعدادات المطلوبة. لم يتم عرض أي قيمة سرية.');
    }
    return true;
  }

  if (command === '.تقرير التشخيص') {
    const memory = process.memoryUsage();
    const deps = dependencyStatus();
    const missing = deps.filter(item => !item.installed);
    const checks = configChecks();
    await send('🧪 『 تقرير التشخيص 』\nNode: ' + process.version +
      '\nالتشغيل: ' + uptime(process.uptime()) +
      '\nRSS: ' + size(memory.rss) +
      '\nالمعالج: ' + os.cpus().length + ' نواة' +
      '\nقاعدة البيانات: ' + (fs.existsSync(DB_FILE) ? 'موجودة' : 'غير موجودة') +
      '\nالتبعيات الناقصة: ' + missing.length +
      '\nالإعدادات المطلوبة الناقصة: ' + checks.filter(item => item.required && !item.present).length);
    return true;
  }

  if (command === '.معرف الجلسة') {
    const raw = String(sock.user?.id || process.env.INSTANCE_NUMBER || 'غير متاح');
    const digits = raw.replace(/\D/g, '');
    const masked = digits.length > 4 ? '••••' + digits.slice(-4) : raw;
    await send('🆔 معرّف الجلسة: ' + masked +
      '\nرقم النسخة: ' + (process.env.INSTANCE_NUMBER || 'غير محدد'));
    return true;
  }

  if (command === '.حالة الجلسة') {
    await send('🔐 حالة جلسة واتساب\nالحساب: ' + (sock.user?.id ? 'مسجل' : 'غير مسجل') +
      '\nحالة الاتصال: ' + (sock.ws?.readyState === 1 || sock.ws?.readyState === undefined ? 'متصل حسب المقبس' : 'غير متصل') +
      '\nملف الجلسة: لا يتم عرض مساره أو محتواه حفاظًا على الأمان.');
    return true;
  }

  if (command === '.إعادة تحميل الإعدادات') {
    if (!admin) { await send('⛔ إعادة تحميل الإعدادات للمطور فقط.'); return true; }
    const result = dotenv.config({ override: false });
    reloadDB();
    await send('🔄 تمت إعادة قراءة قاعدة البيانات وتحميل متغيرات .env غير الموجودة مسبقًا.' +
      (result.error ? '\nلم يتم العثور على ملف .env محلي؛ استمرت إعدادات الاستضافة الحالية.' :
        '\nتم تحميل ملف .env. الإعدادات التي تُقرأ مرة واحدة عند بدء الوحدة قد تتطلب إعادة تشغيل لتتحدث.'));
    return true;
  }

  return false;
}
