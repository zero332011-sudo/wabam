import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { isOwner } from '../../utils/permissions.js';

export const SON_FILE_MANAGER_COMMANDS = [
  '.ملفاتي', '.رفع ملف', '.تنزيل ملف', '.عرض ملف', '.تفاصيل ملف',
  '.حجم ملف', '.نوع ملف', '.قائمة المرفقات', '.حذف مرفق', '.حفظ مرفق',
  '.نسخة احتياطية', '.إنشاء نسخة احتياطية', '.قائمة النسخ الاحتياطية', '.استعادة نسخة احتياطية',
  '.حذف نسخة احتياطية', '.موعد النسخ الاحتياطي', '.حالة النسخ الاحتياطي',
  '.مساحة الملفات', '.تنظيف المرفقات', '.فرز الملفات', '.ترتيب الملفات', '.ملفات حديثة',
  '.ملفات مشتركة', '.إلغاء مشاركة ملف', '.صلاحيات ملف'
];

const DATA_ROOT = path.resolve(process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.');
const FILE_ROOT = path.join(DATA_ROOT, 'son-files');
const MAX_FILE_SIZE = 25 * 1024 * 1024;
fs.mkdirSync(FILE_ROOT, { recursive: true });

const clean = value => String(value || '').trim().slice(0, 180);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'F-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_FILE_MANAGER_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const ownerFolder = owner => createHash('sha256').update(String(owner)).digest('hex').slice(0, 20);
const safeName = value => path.basename(String(value || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')).slice(0, 100) || 'file';
const extensionFor = mime => ({
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp',
  'application/pdf': '.pdf', 'text/plain': '.txt', 'application/zip': '.zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx'
}[mime] || (String(mime || '').split('/')[1] ? '.' + String(mime).split('/')[1].split(';')[0].replace(/[^a-z0-9]/gi, '').slice(0, 8) : '.bin'));
const ensureUserFiles = user => {
  user.sonFiles = Array.isArray(user.sonFiles) ? user.sonFiles : [];
  return user.sonFiles;
};
const filePathFor = (owner, record) => path.join(FILE_ROOT, ownerFolder(owner), record.id + (record.extension || '.bin'));
const humanSize = bytes => {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  return (value / (1024 * 1024)).toFixed(2) + ' MB';
};
const formatFile = (item, index) => (index + 1) + '. [' + item.id + '] ' + item.name +
  ' — ' + humanSize(item.size) + ' — ' + new Date(item.createdAt).toLocaleString('ar-EG');

const DB_FILE = path.resolve(process.env.DB_FILE || path.join(DATA_ROOT, 'database', 'data.json'));
const BACKUP_ROOT = path.join(DATA_ROOT, 'son-files', 'backups');
let backupInProgress = false;
fs.mkdirSync(BACKUP_ROOT, { recursive: true });
const backupId = () => 'B-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(3).toString('hex').toUpperCase();
function listBackups() {
  return fs.readdirSync(BACKUP_ROOT, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^B-[A-Z0-9-]+\.json$/.test(entry.name))
    .map(entry => {
      const file = path.join(BACKUP_ROOT, entry.name);
      const stat = fs.statSync(file);
      return { id: entry.name.slice(0, -5), file, size: stat.size, createdAt: stat.mtimeMs };
    }).sort((a, b) => b.createdAt - a.createdAt);
}
function createDatabaseBackup(label = 'manual') {
  if (backupInProgress) throw new Error('هناك عملية نسخ احتياطي قيد التنفيذ بالفعل.');
  backupInProgress = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.users || !parsed.groups) {
      throw new Error('بنية قاعدة البيانات غير صالحة؛ لم يتم إنشاء نسخة.');
    }
    const id = backupId();
    const target = path.join(BACKUP_ROOT, id + '.json');
    const temp = target + '.tmp';
    fs.writeFileSync(temp, JSON.stringify({ format: 'SON-BOT-DB-BACKUP', version: 1, label, createdAt: Date.now(), database: parsed }), { flag: 'wx' });
    fs.renameSync(temp, target);
    return { id, size: fs.statSync(target).size, createdAt: Date.now() };
  } finally { backupInProgress = false; }
}
function backupTimerTick() {
  try {
    const db = getDB();
    const schedule = db.fileBackupSchedule;
    if (!schedule || !Number(schedule.intervalDays) || !Number(schedule.nextAt) || Date.now() < Number(schedule.nextAt)) return;
    const backup = createDatabaseBackup('scheduled');
    schedule.lastAt = backup.createdAt;
    schedule.lastId = backup.id;
    schedule.nextAt = backup.createdAt + Number(schedule.intervalDays) * 86400000;
    saveDB(db);
    console.log('[SON BOT] Scheduled database backup created:', backup.id);
  } catch (error) { console.error('[SON BOT] Scheduled backup failed:', error?.message || error); }
}
const backupTimer = setInterval(backupTimerTick, 60_000);
backupTimer.unref?.();


export function saveUserFileBuffer(db, owner, buffer, metadata = {}) {
  if (!Buffer.isBuffer(buffer)) throw new Error('بيانات الملف غير صالحة.');
  if (!buffer.length || buffer.length > MAX_FILE_SIZE) throw new Error('حجم الملف يجب أن يكون بين 1 بايت و25 ميجابايت.');
  const user = getUser(owner);
  const files = ensureUserFiles(user);
  const id = makeId();
  const mimeType = String(metadata.mimeType || 'application/octet-stream').slice(0, 120);
  const extension = extensionFor(mimeType);
  const name = safeName(metadata.name || 'file' + extension);
  const folder = path.join(FILE_ROOT, ownerFolder(owner));
  fs.mkdirSync(folder, { recursive: true });
  const destination = filePathFor(owner, { id, extension });
  fs.writeFileSync(destination, buffer, { flag: 'wx' });
  const record = {
    id, owner, name, mimeType, extension, size: buffer.length,
    storagePath: path.relative(FILE_ROOT, destination),
    kind: metadata.kind === 'attachment' ? 'attachment' : 'file',
    createdAt: Date.now(), shared: false, sourceUrl: null
  };
  files.push(record);
  saveDB(db);
  return record;
}

function allFiles(db) {
  const results = [];
  for (const [owner, user] of Object.entries(db.users || {})) {
    for (const item of Array.isArray(user.sonFiles) ? user.sonFiles : []) results.push({ owner, item });
  }
  return results;
}
function locateFile(db, id, sender) {
  const records = allFiles(db);
  return records.find(({ owner, item }) => {
    const teamAccess = (db.sonTeams || []).some(team =>
      Array.isArray(team.members) && team.members.includes(sender) &&
      (team.files || []).some(file => file.id === item.id && file.owner === owner));
    return item.id.toLowerCase() === String(id || '').toLowerCase() &&
      (owner === sender || item.shared || teamAccess);
  }) || null;
}
function removeStoredFile(owner, item) {
  if (!item.storagePath) return;
  const resolved = path.resolve(FILE_ROOT, item.storagePath);
  if (!resolved.startsWith(FILE_ROOT + path.sep)) return;
  try { fs.unlinkSync(resolved); } catch {}
}
function quotedMedia(message) {
  const context = message.message?.extendedTextMessage?.contextInfo;
  if (context?.quotedMessage) {
    const key = Object.keys(context.quotedMessage).find(name =>
      /^(document|image|video|audio|sticker)Message$/.test(name));
    if (!key) return null;
    return {
      message: { [key]: context.quotedMessage[key] },
      key: { ...message.key, id: context.stanzaId || message.key.id,
        participant: context.participant || message.key.participant }
    };
  }
  const key = Object.keys(message.message || {}).find(name =>
    /^(document|image|video|audio|sticker)Message$/.test(name));
  return key ? message : null;
}
async function saveQuotedMedia(sock, message, owner, name, kind) {
  const source = quotedMedia(message);
  if (!source) throw new Error('أرفق ملفًا أو رد على رسالة تحتوي على ملف ثم أعد الأمر.');
  const mediaType = Object.keys(source.message || {}).find(key =>
    /^(document|image|video|audio|sticker)Message$/.test(key));
  const media = source.message[mediaType];
  const mimeType = media.mimetype || 'application/octet-stream';
  const originalName = name || media.fileName || (mediaType.replace('Message', '') + extensionFor(mimeType));
  const buffer = await downloadMediaMessage(source, 'buffer', {}, {
    reuploadRequest: sock.updateMediaMessage
  });
  return saveUserFileBuffer(getDB(), owner, buffer, { name: originalName, mimeType, kind });
}

export async function sonFileManagerCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = String(rawText || '').trim();
  const command = commandOf(text);
  if (!command) return false;
  const args = text.slice(command.length).trim();
  const db = getDB();
  const user = getUser(sender);
  const files = ensureUserFiles(user);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const findOwn = id => files.find(item => item.id.toLowerCase() === String(id || '').toLowerCase());
  const ownerOnly = async () => {
    if (isOwner(sender)) return true;
    await send('⛔ إدارة النسخ الاحتياطية الشاملة متاحة لمالك البوت فقط لحماية بيانات جميع المستخدمين.');
    return false;
  };
  if (command === '.نسخة احتياطية') {
    await send('🗄️ 『 النسخ الاحتياطي 』\\n.إنشاء نسخة احتياطية — إنشاء نسخة يدوية لقاعدة البيانات\\n.قائمة النسخ الاحتياطية — عرض النسخ المحفوظة\\n.استعادة نسخة احتياطية ID — استعادة نسخة\\n.حذف نسخة احتياطية ID — حذف نسخة\\n.موعد النسخ الاحتياطي 1-30 — جدولة النسخ التلقائي\\n.حالة النسخ الاحتياطي — عرض الحالة\\nملاحظة: النسخ تشمل قاعدة البيانات والإعدادات، ولا تشمل ملفات الوسائط المنفصلة.');
    return true;
  }
  if (command === '.إنشاء نسخة احتياطية') {
    if (!(await ownerOnly())) return true;
    try {
      const backup = createDatabaseBackup('manual');
      db.fileBackupSchedule ||= {};
      db.fileBackupSchedule.lastAt = backup.createdAt;
      db.fileBackupSchedule.lastId = backup.id;
      saveDB(db);
      await send('✅ تم إنشاء نسخة احتياطية لقاعدة بيانات SON BOT.\\nالمعرّف: ' + backup.id + '\\nالحجم: ' + humanSize(backup.size));
    } catch (error) { await send('⚠️ تعذر إنشاء النسخة الاحتياطية: ' + (error.message || error)); }
    return true;
  }
  if (command === '.قائمة النسخ الاحتياطية') {
    if (!(await ownerOnly())) return true;
    const backups = listBackups();
    await send('🗄️ 『 النسخ الاحتياطية 』\\n' + (backups.length
      ? backups.map((item, index) => (index + 1) + '. ' + item.id + ' — ' + humanSize(item.size) + ' — ' + new Date(item.createdAt).toLocaleString('ar-EG')).join('\\n')
      : 'لا توجد نسخ احتياطية يدوية أو مجدولة.'));
    return true;
  }
  if (command === '.حالة النسخ الاحتياطي') {
    if (!(await ownerOnly())) return true;
    const schedule = db.fileBackupSchedule || {};
    const backups = listBackups();
    await send('🛡️ 『 حالة النسخ الاحتياطي 』\\nعدد النسخ: ' + backups.length +
      '\\nآخر نسخة: ' + (schedule.lastId || 'لم تُسجل بعد') +
      '\\nموعد النسخة التالية: ' + (schedule.nextAt ? new Date(schedule.nextAt).toLocaleString('ar-EG') : 'غير مجدول') +
      '\\nالفاصل: ' + (schedule.intervalDays ? schedule.intervalDays + ' يوم' : 'النسخ التلقائي متوقف') +
      '\\nملاحظة: النسخة تشمل قاعدة بيانات البوت وإعداداته، ولا تشمل ملفات الوسائط المخزنة منفصلة.'));
    return true;
  }
  if (command === '.موعد النسخ الاحتياطي') {
    if (!(await ownerOnly())) return true;
    const value = args.toLowerCase();
    if (!value) {
      const schedule = db.fileBackupSchedule || {};
      await send('⏰ الفاصل الحالي: ' + (schedule.intervalDays ? schedule.intervalDays + ' يوم' : 'متوقف') +
        '\\nلتحديد موعد: .موعد النسخ الاحتياطي 1 إلى 30\\nللإيقاف: .موعد النسخ الاحتياطي إيقاف');
      return true;
    }
    if (['إيقاف', 'الغاء', 'إلغاء', 'off'].includes(value)) {
      db.fileBackupSchedule = { ...(db.fileBackupSchedule || {}), intervalDays: 0, nextAt: 0 };
      await persist('⏸️ تم إيقاف النسخ الاحتياطي المجدول.');
      return true;
    }
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > 30) {
      await send('⚠️ اختر عدد أيام صحيحًا من 1 إلى 30.');
      return true;
    }
    db.fileBackupSchedule ||= {};
    db.fileBackupSchedule.intervalDays = days;
    db.fileBackupSchedule.nextAt = Date.now() + days * 86400000;
    await persist('✅ تم ضبط النسخ الاحتياطي كل ' + days + ' يوم. يجب أن تظل عملية البوت قيد التشغيل لتنفيذ الموعد.');
    return true;
  }
  if (command === '.استعادة نسخة احتياطية') {
    if (!(await ownerOnly())) return true;
    const id = args.trim();
    if (!/^B-[A-Z0-9-]+$/i.test(id)) { await send('⚠️ استخدم: .استعادة نسخة احتياطية B-...'); return true; }
    const target = path.join(BACKUP_ROOT, id.toUpperCase() + '.json');
    if (!fs.existsSync(target)) { await send('❌ النسخة المطلوبة غير موجودة.'); return true; }
    try {
      const wrapper = JSON.parse(fs.readFileSync(target, 'utf8'));
      if (wrapper.format !== 'SON-BOT-DB-BACKUP' || !wrapper.database ||
          typeof wrapper.database !== 'object' || !wrapper.database.users || !wrapper.database.groups) {
        throw new Error('صيغة النسخة غير معروفة أو تالفة.');
      }
      saveDB(wrapper.database);
      await send('✅ تمت استعادة قاعدة البيانات من النسخة ' + id.toUpperCase() +
        '.\\nأعد تشغيل البوت إذا لم تنعكس بعض الإعدادات في الوحدات المحمّلة بالذاكرة.');
    } catch (error) { await send('⚠️ تعذرت الاستعادة: ' + (error.message || error)); }
    return true;
  }
  if (command === '.حذف نسخة احتياطية') {
    if (!(await ownerOnly())) return true;
    const id = args.trim();
    if (!/^B-[A-Z0-9-]+$/i.test(id)) { await send('⚠️ استخدم: .حذف نسخة احتياطية B-...'); return true; }
    const target = path.join(BACKUP_ROOT, id.toUpperCase() + '.json');
    if (!fs.existsSync(target)) { await send('❌ النسخة المطلوبة غير موجودة.'); return true; }
    fs.unlinkSync(target);
    await send('🗑️ تم حذف النسخة الاحتياطية ' + id.toUpperCase() + '.');
    return true;
  }
  if (command === '.ملفات مشتركة') {
    const shared = allFiles(db).filter(({ item }) => item.shared);
    await send('🔗 『 الملفات المشتركة 』\\n' + (shared.length
      ? shared.map(({ owner, item }, index) => (index + 1) + '. [' + item.id + '] ' + item.name +
        ' — ' + humanSize(item.size) + ' — المالك: ' + (owner === sender ? 'أنت' : owner)).join('\\n')
      : 'لا توجد ملفات مشتركة.'));
    return true;
  }
  if (command === '.صلاحيات ملف' || command === '.إلغاء مشاركة ملف') {
    const [id, mode] = split(args);
    const own = findOwn(id);
    if (!own) { await send('❌ الملف غير موجود ضمن ملفاتك.'); return true; }
    if (command === '.صلاحيات ملف' && !mode) {
      await send('🔐 صلاحية الملف ' + own.id + ': ' + (own.shared ? 'مشترك' : 'خاص') + '\\nلتغييرها: .صلاحيات ملف ' + own.id + '|مشترك أو خاص');
      return true;
    }
    if (command === '.إلغاء مشاركة ملف' || ['خاص', 'private', 'إيقاف', 'off'].includes(mode.toLowerCase())) {
      own.shared = false;
      await persist('🔒 تم جعل الملف خاصًا وإلغاء مشاركته.');
      return true;
    }
    if (!['مشترك', 'عام', 'shared', 'public'].includes(mode.toLowerCase())) {
      await send('⚠️ استخدم: .صلاحيات ملف F-ID|مشترك أو .صلاحيات ملف F-ID|خاص');
      return true;
    }
    own.shared = true;
    await persist('🔗 تم تفعيل مشاركة الملف. يمكن للمستخدمين عرض الملف وتنزيله باستخدام معرّفه.');
    return true;
  }


  if (command === '.ملفاتي' || command === '.ملفات حديثة') {
    const items = [...files].sort((a, b) => b.createdAt - a.createdAt);
    await send('📁 『 ' + command.slice(1) + ' 』\n' +
      (items.length ? items.slice(0, command === '.ملفات حديثة' ? 10 : 50).map(formatFile).join('\n') : 'لا توجد ملفات محفوظة.'));
    return true;
  }

  if (command === '.رفع ملف' || command === '.حفظ مرفق') {
    const [name, url] = split(args);
    if (command === '.رفع ملف' && url) {
      let parsed;
      try { parsed = new URL(url); } catch {}
      if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
        await send('⚠️ الرابط يجب أن يبدأ بـ https:// أو http://.');
        return true;
      }
      const record = { id: makeId(), owner: sender, name: safeName(name || parsed.pathname.split('/').pop() || 'link'),
        mimeType: 'text/uri-list', extension: '.url', size: 0, storagePath: null,
        kind: 'file', sourceUrl: parsed.toString(), createdAt: Date.now(), shared: false };
      files.push(record);
      await persist('🔗 تم حفظ رابط الملف. رقمه: ' + record.id);
      return true;
    }
    try {
      const record = await saveQuotedMedia(sock, message, sender, name, command === '.حفظ مرفق' ? 'attachment' : 'file');
      await send('✅ تم حفظ الملف «' + record.name + '». رقمه: ' + record.id + ' — الحجم: ' + humanSize(record.size));
    } catch (error) { await send('⚠️ ' + (error.message || 'تعذر حفظ الملف.')); }
    return true;
  }

  if (command === '.قائمة المرفقات') {
    const items = files.filter(item => item.kind === 'attachment').sort((a, b) => b.createdAt - a.createdAt);
    await send('📎 『 المرفقات 』\n' + (items.length ? items.map(formatFile).join('\n') : 'لا توجد مرفقات محفوظة.'));
    return true;
  }

  if (command === '.مساحة الملفات') {
    const total = files.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    await send('💾 مساحة ملفاتك: ' + humanSize(total) + '\nعدد الملفات: ' + files.length +
      '\nالحد الأقصى لكل ملف: 25 MB.');
    return true;
  }

  if (command === '.فرز الملفات') {
    const groups = new Map();
    for (const item of files) {
      const type = item.mimeType.split('/')[0] || 'other';
      groups.set(type, (groups.get(type) || 0) + 1);
    }
    await send('🗂️ 『 تصنيف الملفات 』\n' + (groups.size ? [...groups].map(([type, count]) => type + ': ' + count).join('\n') : 'لا توجد ملفات.'));
    return true;
  }

  if (command === '.ترتيب الملفات') {
    const mode = args.toLowerCase();
    const items = [...files];
    if (['الحجم', 'size'].includes(mode)) items.sort((a, b) => b.size - a.size);
    else if (['الاسم', 'name'].includes(mode)) items.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    else if (['الأقدم', 'oldest'].includes(mode)) items.sort((a, b) => a.createdAt - b.createdAt);
    else items.sort((a, b) => b.createdAt - a.createdAt);
    await send('↕️ 『 ترتيب الملفات 』\n' + (items.length ? items.map(formatFile).join('\n') : 'لا توجد ملفات.'));
    return true;
  }

  if (command === '.تنظيف المرفقات') {
    const cutoff = Date.now() - 30 * 86400000;
    const expired = files.filter(item => item.kind === 'attachment' && item.createdAt < cutoff);
    for (const item of expired) removeStoredFile(sender, item);
    user.sonFiles = files.filter(item => !expired.includes(item));
    await persist('🧹 تم تنظيف ' + expired.length + ' مرفق قديمًا (أكثر من 30 يومًا).');
    return true;
  }

  const key = args.split('|')[0].trim();
  const located = locateFile(db, key, sender);
  if (!located) { await send('❌ الملف غير موجود أو لا تملك صلاحية الوصول إليه.'); return true; }
  const { owner, item } = located;

  if (command === '.عرض ملف') {
    if (item.sourceUrl) { await send('🔗 ' + item.sourceUrl); return true; }
    const resolved = path.resolve(FILE_ROOT, item.storagePath || '');
    if (!resolved.startsWith(FILE_ROOT + path.sep) || !fs.existsSync(resolved)) {
      await send('⚠️ الملف غير موجود على وحدة التخزين الحالية.'); return true;
    }
    const buffer = fs.readFileSync(resolved);
    if (item.mimeType.startsWith('text/') || /application\/(json|xml|javascript|csv)/.test(item.mimeType)) {
      const preview = buffer.toString('utf8').slice(0, 3500);
      await send('📝 『 معاينة الملف: ' + item.name + ' 』\\n' + preview +
        (buffer.length > 3500 ? '\\n… تم اختصار المعاينة. استخدم .تنزيل ملف ' + item.id + ' للملف كاملًا.' : ''));
      return true;
    }
    if (item.mimeType.startsWith('image/')) {
      await sock.sendMessage(jid, { image: buffer, caption: item.name }, { quoted: message });
      return true;
    }
    if (item.mimeType.startsWith('video/')) {
      await sock.sendMessage(jid, { video: buffer, caption: item.name }, { quoted: message });
      return true;
    }
    await sock.sendMessage(jid, { document: buffer, mimetype: item.mimeType,
      fileName: item.name }, { quoted: message });
    return true;
  }

  if (command === '.عرض ملف' || command === '.تفاصيل ملف') {
    await send('📄 『 تفاصيل الملف 』\nالرقم: ' + item.id +
      '\nالاسم: ' + item.name + '\nالنوع: ' + item.mimeType +
      '\nالحجم: ' + humanSize(item.size) +
      '\nالمالك: ' + (owner === sender ? 'أنت' : owner) +
      '\nالمشاركة: ' + (item.shared ? 'مشارك' : 'خاص') +
      '\nتاريخ الحفظ: ' + new Date(item.createdAt).toLocaleString('ar-EG') +
      (item.sourceUrl ? '\nالرابط: ' + item.sourceUrl : ''));
    return true;
  }

  if (command === '.حجم ملف') {
    await send('📏 حجم «' + item.name + '»: ' + humanSize(item.size));
    return true;
  }

  if (command === '.نوع ملف') {
    await send('🧾 نوع «' + item.name + '»: ' + item.mimeType);
    return true;
  }

  if (command === '.تنزيل ملف') {
    if (item.sourceUrl) { await send('🔗 رابط الملف: ' + item.sourceUrl); return true; }
    const resolved = path.resolve(FILE_ROOT, item.storagePath || '');
    if (!resolved.startsWith(FILE_ROOT + path.sep) || !fs.existsSync(resolved)) {
      await send('⚠️ الملف غير موجود على وحدة التخزين الحالية.'); return true;
    }
    const buffer = fs.readFileSync(resolved);
    await sock.sendMessage(jid, { document: buffer, mimetype: item.mimeType,
      fileName: item.name }, { quoted: message });
    return true;
  }

  if (command === '.حذف مرفق') {
    if (owner !== sender || item.kind !== 'attachment') { await send('⛔ يمكنك حذف مرفقاتك المحفوظة فقط.'); return true; }
    removeStoredFile(owner, item);
    const ownerUser = getUser(owner);
    ownerUser.sonFiles = (ownerUser.sonFiles || []).filter(value => value.id !== item.id);
    await persist('🗑️ تم حذف المرفق.');
    return true;
  }

  return false;
}
