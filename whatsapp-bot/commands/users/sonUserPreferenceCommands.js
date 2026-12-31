import { getDB, getUser, saveDB } from '../../database/db.js';

export const SON_USER_PREFERENCE_COMMANDS = [
  '.إعداداتي', '.تفضيلاتي', '.تغيير الاسم الظاهر', '.تغيير المنطقة الزمنية',
  '.المنطقة الزمنية', '.تنسيق الوقت', '.تنسيق التاريخ', '.إعدادات الإشعارات',
  '.إشعارات تشغيل', '.إشعارات إيقاف', '.كتم الإشعارات', '.تفعيل الإشعارات',
  '.إعدادات الخصوصية', '.من يمكنه مراسلتي', '.السماح بالمنشن', '.منع المنشن',
  '.إعدادات اللغة', '.لغة الردود', '.حجم الخط', '.وضع مختصر', '.وضع مفصل',
  '.إعادة ضبط التفضيلات', '.نسخة إعداداتي', '.استعادة إعداداتي',
  '.سجل تغييرات إعداداتي'
];

const DEFAULTS = Object.freeze({
  displayName: '',
  timezone: process.env.TIMEZONE || 'Africa/Cairo',
  timeFormat: '24h',
  dateFormat: 'dmy',
  notificationsEnabled: true,
  notificationsMuted: false,
  whoCanMessageMe: 'everyone',
  allowMentions: true,
  replyLanguage: 'ar',
  fontSize: 'medium',
  responseMode: 'detailed'
});

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
const commandOf = text => [...SON_USER_PREFERENCE_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const normalizePrefs = value => ({ ...DEFAULTS, ...(value && typeof value === 'object' ? value : {}) });
const isTimezone = value => {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date()); return true; }
  catch { return false; }
};
const logChange = (user, field, oldValue, newValue) => {
  user.sonPreferencesLog ||= [];
  user.sonPreferencesLog.push({ field, oldValue, newValue, at: Date.now() });
  if (user.sonPreferencesLog.length > 100) user.sonPreferencesLog.splice(0, user.sonPreferencesLog.length - 100);
};

export function getSonUserPreferences(userJid) {
  const user = getUser(userJid);
  user.sonPreferences = normalizePrefs(user.sonPreferences);
  return user.sonPreferences;
}

export function shouldSendSonNotification(db, userJid) {
  const prefs = normalizePrefs(db.users?.[userJid]?.sonPreferences);
  return prefs.notificationsEnabled !== false && prefs.notificationsMuted !== true &&
    prefs.whoCanMessageMe !== 'nobody';
}

export function isSonMentionAllowed(db, userJid) {
  return normalizePrefs(db.users?.[userJid]?.sonPreferences).allowMentions !== false;
}

export async function sonUserPreferenceCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  user.sonPreferences = normalizePrefs(user.sonPreferences);
  const prefs = user.sonPreferences;
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const set = async (field, value, label) => {
    const oldValue = prefs[field];
    prefs[field] = value;
    logChange(user, field, oldValue, value);
    await persist('✅ تم تحديث ' + label + '.');
  };
  const show = () => [
    '⚙️ 『 إعداداتي في SON 』',
    'الاسم الظاهر: ' + (prefs.displayName || 'الاسم الافتراضي'),
    'المنطقة الزمنية: ' + prefs.timezone,
    'تنسيق الوقت: ' + prefs.timeFormat,
    'تنسيق التاريخ: ' + prefs.dateFormat,
    'الإشعارات: ' + (prefs.notificationsEnabled ? 'مفعلة' : 'متوقفة') +
      (prefs.notificationsMuted ? ' — مكتومة' : ''),
    'من يمكنه مراسلتي عبر SON: ' + ({ everyone: 'الجميع', contacts: 'جهات الاتصال المحفوظة', nobody: 'لا أحد' }[prefs.whoCanMessageMe]),
    'السماح بالمنشن: ' + (prefs.allowMentions ? 'نعم' : 'لا'),
    'لغة الردود المفضلة: ' + (prefs.replyLanguage === 'en' ? 'English' : 'العربية'),
    'حجم الخط المفضل: ' + ({ small: 'صغير', medium: 'متوسط', large: 'كبير' }[prefs.fontSize]),
    'نمط الرد: ' + (prefs.responseMode === 'short' ? 'مختصر' : 'مفصل'),
    '',
    'ملاحظة: هذه تفضيلات داخل SON BOT، ولا تغيّر إعدادات الخصوصية أو حجم الخط في تطبيق واتساب نفسه.'
  ].join('\n');

  if (command === '.إعداداتي' || command === '.تفضيلاتي') {
    await send(show());
    return true;
  }

  if (command === '.تغيير الاسم الظاهر') {
    if (args.length < 2 || args.length > 32 || /[\r\n<>]/.test(args)) {
      await send('اكتب اسمًا ظاهرًا من 2 إلى 32 حرفًا.');
      return true;
    }
    await set('displayName', args, 'الاسم الظاهر');
    return true;
  }

  if (command === '.تغيير المنطقة الزمنية') {
    if (!isTimezone(args)) { await send('اكتب منطقة زمنية صحيحة بصيغة IANA مثل Africa/Cairo أو Europe/London.'); return true; }
    await set('timezone', args, 'المنطقة الزمنية');
    return true;
  }

  if (command === '.المنطقة الزمنية') {
    await send('🌍 المنطقة الزمنية الحالية: ' + prefs.timezone);
    return true;
  }

  if (command === '.تنسيق الوقت') {
    const value = ['12', '12h', '12 ساعة'].includes(args.toLowerCase()) ? '12h' :
      ['24', '24h', '24 ساعة'].includes(args.toLowerCase()) ? '24h' : '';
    if (!value) { await send('الصيغة: .تنسيق الوقت 12 أو .تنسيق الوقت 24'); return true; }
    await set('timeFormat', value, 'تنسيق الوقت');
    return true;
  }

  if (command === '.تنسيق التاريخ') {
    const value = ['يوم/شهر/سنة', 'dmy'].includes(args.toLowerCase()) ? 'dmy' :
      ['سنة-شهر-يوم', 'yyyy-mm-dd', 'iso'].includes(args.toLowerCase()) ? 'iso' :
      ['شهر/يوم/سنة', 'mdy'].includes(args.toLowerCase()) ? 'mdy' : '';
    if (!value) { await send('اختر: يوم/شهر/سنة أو شهر/يوم/سنة أو سنة-شهر-يوم.'); return true; }
    await set('dateFormat', value, 'تنسيق التاريخ');
    return true;
  }

  if (command === '.إعدادات الإشعارات') {
    await send('🔔 『 إعدادات الإشعارات 』\nالإشعارات: ' + (prefs.notificationsEnabled ? 'مفعلة' : 'متوقفة') +
      '\nالكتم: ' + (prefs.notificationsMuted ? 'مفعل' : 'غير مفعل'));
    return true;
  }

  if (command === '.إشعارات تشغيل' || command === '.إشعارات إيقاف') {
    await set('notificationsEnabled', command === '.إشعارات تشغيل', 'إعداد الإشعارات');
    return true;
  }

  if (command === '.كتم الإشعارات' || command === '.تفعيل الإشعارات') {
    await set('notificationsMuted', command === '.كتم الإشعارات', 'كتم الإشعارات');
    return true;
  }

  if (command === '.إعدادات الخصوصية') {
    await send('🔒 『 إعدادات الخصوصية داخل SON 』\nمن يمكنه مراسلتك عبر رسائل SON: ' +
      ({ everyone: 'الجميع', contacts: 'جهات الاتصال المحفوظة', nobody: 'لا أحد' }[prefs.whoCanMessageMe]) +
      '\nالسماح بذكر حسابك في رسائل المجموعات التي ينشئها SON: ' + (prefs.allowMentions ? 'نعم' : 'لا') +
      '\nهذه الخيارات لا تغيّر إعدادات واتساب الأصلية.');
    return true;
  }

  if (command === '.من يمكنه مراسلتي') {
    const value = ['الجميع', 'everyone'].includes(args.toLowerCase()) ? 'everyone' :
      ['جهات الاتصال', 'جهات الاتصال المحفوظة', 'contacts'].includes(args.toLowerCase()) ? 'contacts' :
      ['لا أحد', 'nobody'].includes(args.toLowerCase()) ? 'nobody' : '';
    if (!value) { await send('اختر: الجميع أو جهات الاتصال أو لا أحد.'); return true; }
    await set('whoCanMessageMe', value, 'تفضيل استقبال رسائل SON');
    return true;
  }

  if (command === '.السماح بالمنشن' || command === '.منع المنشن') {
    await set('allowMentions', command === '.السماح بالمنشن', 'تفضيل المنشن');
    return true;
  }

  if (command === '.إعدادات اللغة') {
    await send('🌐 لغة الردود المفضلة: ' + (prefs.replyLanguage === 'en' ? 'English' : 'العربية') +
      '\nلتغييرها استخدم .لغة الردود عربي أو .لغة الردود English.');
    return true;
  }

  if (command === '.لغة الردود') {
    const value = ['عربي', 'العربية', 'ar'].includes(args.toLowerCase()) ? 'ar' :
      ['english', 'انجليزي', 'الإنجليزية', 'en'].includes(args.toLowerCase()) ? 'en' : '';
    if (!value) { await send('اختر: عربي أو English.'); return true; }
    await set('replyLanguage', value, 'لغة الردود المفضلة');
    return true;
  }

  if (command === '.حجم الخط') {
    const value = ['صغير', 'small'].includes(args.toLowerCase()) ? 'small' :
      ['متوسط', 'medium'].includes(args.toLowerCase()) ? 'medium' :
      ['كبير', 'large'].includes(args.toLowerCase()) ? 'large' : '';
    if (!value) { await send('اختر حجمًا مفضلًا: صغير أو متوسط أو كبير.'); return true; }
    await set('fontSize', value, 'حجم الخط المفضل');
    return true;
  }

  if (command === '.وضع مختصر' || command === '.وضع مفصل') {
    await set('responseMode', command === '.وضع مختصر' ? 'short' : 'detailed', 'نمط الردود');
    return true;
  }

  if (command === '.إعادة ضبط التفضيلات') {
    const previous = { ...prefs };
    user.sonPreferences = { ...DEFAULTS };
    logChange(user, 'all', previous, 'reset');
    await persist('♻️ تمت إعادة ضبط تفضيلات SON إلى الإعدادات الافتراضية.');
    return true;
  }

  if (command === '.نسخة إعداداتي') {
    const backup = { version: 1, exportedAt: new Date().toISOString(), preferences: prefs };
    await sock.sendMessage(jid, {
      document: Buffer.from(JSON.stringify(backup, null, 2), 'utf8'),
      mimetype: 'application/json',
      fileName: 'son-preferences.json'
    }, { quoted: message });
    return true;
  }

  if (command === '.استعادة إعداداتي') {
    if (!args) { await send('الصيغة: .استعادة إعداداتي ثم الصق محتوى ملف son-preferences.json.'); return true; }
    let imported;
    try { imported = JSON.parse(args); } catch { await send('⚠️ ملف الإعدادات ليس JSON صالحًا.'); return true; }
    const values = imported?.preferences && typeof imported.preferences === 'object' ? imported.preferences : imported;
    if (!values || typeof values !== 'object' || Array.isArray(values)) {
      await send('⚠️ بنية ملف الإعدادات غير صحيحة.'); return true;
    }
    const restored = { ...DEFAULTS };
    if (typeof values.displayName === 'string' && values.displayName.length <= 32) restored.displayName = values.displayName;
    if (typeof values.timezone === 'string' && isTimezone(values.timezone)) restored.timezone = values.timezone;
    if (['12h', '24h'].includes(values.timeFormat)) restored.timeFormat = values.timeFormat;
    if (['dmy', 'mdy', 'iso'].includes(values.dateFormat)) restored.dateFormat = values.dateFormat;
    if (typeof values.notificationsEnabled === 'boolean') restored.notificationsEnabled = values.notificationsEnabled;
    if (typeof values.notificationsMuted === 'boolean') restored.notificationsMuted = values.notificationsMuted;
    if (['everyone', 'contacts', 'nobody'].includes(values.whoCanMessageMe)) restored.whoCanMessageMe = values.whoCanMessageMe;
    if (typeof values.allowMentions === 'boolean') restored.allowMentions = values.allowMentions;
    if (['ar', 'en'].includes(values.replyLanguage)) restored.replyLanguage = values.replyLanguage;
    if (['small', 'medium', 'large'].includes(values.fontSize)) restored.fontSize = values.fontSize;
    if (['short', 'detailed'].includes(values.responseMode)) restored.responseMode = values.responseMode;
    const previous = { ...prefs };
    user.sonPreferences = restored;
    logChange(user, 'all', previous, 'restore');
    await persist('✅ تمت استعادة التفضيلات الصالحة من النسخة الاحتياطية.');
    return true;
  }

  if (command === '.سجل تغييرات إعداداتي') {
    const rows = (user.sonPreferencesLog || []).slice(-30).reverse();
    await send('📜 『 سجل تغييرات إعداداتي 』\n' + (rows.length ? rows.map((row, index) =>
      (index + 1) + '. ' + row.field + ' — ' + new Date(row.at).toLocaleString('ar-EG')).join('\n') :
      'لا توجد تغييرات مسجلة.'));
    return true;
  }

  return false;
}
