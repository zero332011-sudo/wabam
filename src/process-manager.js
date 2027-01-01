import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getPairingCooldownRemaining, pairingGuardPath } from './utils/pairing-attempt-guard.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = new Map();
const spawnInFlight = new Map();
const logs = new Map();
const intentionalStops = new Set();
const restartTimers = new Map();
const restartAttempts = new Map();
const stableTimers = new Map();
const pairingChats = new Map();
const webPairingRequests = new Map();
const verificationWaiters = new Map();
const chessStartWaiters = new Map();
const instanceSyncWaiters = new Map();
let verificationSequence = 0;
let verificationQueue = Promise.resolve();
let pairingNotifier = async () => {};
let linkedNotifier = async () => {};
export function setLinkedNotifier(fn) { linkedNotifier = fn; }
let activeConfig = null;

function digits(value) { return String(value || '').replace(/\D/g, ''); }

// Accept international E.164 numbers from any country; keep digits only for Baileys/JIDs.
export function normalizeInternationalNumber(value) {
  const raw = String(value || '').trim();
  if (!/^\+?[0-9\s().-]+$/.test(raw)) throw new Error('صيغة الرقم غير صحيحة. استخدم مفتاح الدولة والأرقام فقط.');
  const normalized = digits(raw);
  if (normalized.length < 7 || normalized.length > 15 || normalized.startsWith('0')) {
    throw new Error('الرقم الدولي يجب أن يكون من 7 إلى 15 رقمًا، ويبدأ بمفتاح الدولة وليس بصفر محلي.');
  }
  return normalized;
}
function storePath(config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  return path.resolve(config.dataDir, 'whatsapp', 'instances.json');
}
function pairingStatePath(number, config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  return pairingGuardPath(path.resolve(config.dataDir, 'whatsapp'), number);
}
async function assertPairingCooldown(number, config = activeConfig) {
  const remainingMs = await getPairingCooldownRemaining(pairingStatePath(number, config));
  if (remainingMs > 0) {
    const minutes = Math.max(1, Math.ceil(remainingMs / 60_000));
    throw new Error(`تم إيقاف طلب رمز الربط لهذا الرقم مؤقتًا لتجنب تقييد واتساب. انتظر نحو ${minutes} دقيقة قبل المحاولة التالية.`);
  }
}
function normalizeInstanceStore(value, source) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`ملف سجل أرقام واتساب غير صالح (${source}): البنية الرئيسية ليست كائنًا.`);
  }
  const instances = value.instances === undefined ? {} : value.instances;
  if (!instances || typeof instances !== 'object' || Array.isArray(instances)) {
    throw new Error(`ملف سجل أرقام واتساب غير صالح (${source}): قائمة الأرقام ليست كائنًا.`);
  }
  const savedHistory = Array.isArray(value.history) && value.history.length
    ? value.history.slice(-100)
    : Object.entries(instances).map(([number, item]) => ({ type: 'linked', number, at: item?.addedAt || null }));
  return {
    primaryNumber: digits(value.primaryNumber),
    authorityNumber: digits(value.authorityNumber),
    authorityJid: String(value.authorityJid || ''),
    instances,
    history: savedHistory
  };
}

function readStore(config = activeConfig) {
  const file = storePath(config);
  const backupFile = file + '.bak';
  let primaryError;

  try {
    return normalizeInstanceStore(JSON.parse(fs.readFileSync(file, 'utf8')), file);
  } catch (error) {
    primaryError = error;
  }

  try {
    const recovered = normalizeInstanceStore(JSON.parse(fs.readFileSync(backupFile, 'utf8')), backupFile);
    const temp = file + '.tmp';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temp, JSON.stringify(recovered, null, 2));
    fs.renameSync(temp, file);
    console.warn('تم استرجاع سجل أرقام واتساب من النسخة الاحتياطية:', primaryError?.message || primaryError);
    return recovered;
  } catch (backupError) {
    if (primaryError?.code === 'ENOENT' && backupError?.code === 'ENOENT') {
      return { primaryNumber: '', authorityNumber: '', authorityJid: '', instances: {}, history: [] };
    }
    throw new Error(
      'تعذرت قراءة سجل أرقام واتساب أو نسخته الاحتياطية؛ أوقفت عمليات التعديل لحماية الأرقام المرتبطة. السبب: ' +
      (primaryError?.message || primaryError) + ' | النسخة الاحتياطية: ' +
      (backupError?.message || backupError)
    );
  }
}
function clearRememberedOwnerIdentities(config) {
  const file = path.join(path.resolve(config.dataDir, 'whatsapp'), 'database', 'data.json');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.ownerJids = [];
    data.developerJids = [];
    const temp = file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(data, null, 2));
    fs.renameSync(temp, file);
  } catch (error) {
    console.warn('تعذر تحديث هويات المالك المحفوظة بعد تغيير الرقم الأساسي:', error?.message || error);
  }
}
function writeStore(value, config = activeConfig) {
  const file = storePath(config);
  const backupFile = file + '.bak';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  const serialized = JSON.stringify(value, null, 2);

  // Preserve the last known-good store before replacing it.
  try {
    normalizeInstanceStore(JSON.parse(fs.readFileSync(file, 'utf8')), file);
    fs.copyFileSync(file, backupFile);
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      try { fs.unlinkSync(temp); } catch {}
      throw new Error('رفضت تحديث سجل أرقام واتساب لأن الملف الحالي غير سليم؛ تم إيقاف الكتابة لحماية البيانات. السبب: ' + (error?.message || error));
    }
  }

  fs.writeFileSync(temp, serialized);
  try {
    fs.renameSync(temp, file);
  } catch (error) {
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}
function recordInstanceHistory(store, type, number, details = {}) {
  store.history = Array.isArray(store.history) ? store.history : [];
  store.history.push({ type, number: digits(number), at: new Date().toISOString(), ...details });
  if (store.history.length > 100) store.history = store.history.slice(-100);
}
function webPairingRequestsPath(config = activeConfig) {
  return config ? path.join(path.resolve(config.dataDir), 'whatsapp', 'web-pairing-requests.json') : null;
}
function persistWebPairingRequests(config = activeConfig) {
  const file = webPairingRequestsPath(config);
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const safeRequests = [...webPairingRequests.values()].map(({ code, ...request }) => ({
    ...request, status: request.status === 'code' ? 'starting' : request.status
  }));
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(safeRequests, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function loadWebPairingRequests(config) {
  const file = webPairingRequestsPath(config);
  if (!file) return;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const item of Array.isArray(saved) ? saved : []) {
      if (!item || !/^[a-f0-9-]{36}$/i.test(String(item.requestId || '')) ||
          !/^\d{7,15}$/.test(String(item.number || '')) ||
          !/^[a-f0-9]{64}$/i.test(String(item.ownerHash || '')) ||
          Number(item.expiresAt) <= Date.now()) continue;
      webPairingRequests.set(item.requestId, { ...item, code: '', status: item.status === 'connected' ? 'connected' : 'starting' });
    }
  } catch {}
}
export function configureWhatsApp(config) {
  activeConfig = config;
  loadWebPairingRequests(config);
}
export function setPairingNotifier(fn) { pairingNotifier = fn; }

function logLine(number, line) {
  const rawValue = String(line).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 1600);
  const match = rawValue.match(/رمز ربط واتساب:\s*([A-Z0-9-]+)/i);
  const value = rawValue.replace(/(رمز ربط واتساب:\s*)[A-Z0-9-]+/i, '$1[محجوب]');
  const list = logs.get(number) || [];
  list.push(value);
  if (list.length > 40) list.shift();
  logs.set(number, list);
  console.log('[WhatsApp ' + number + ']', value);
  const chatId = pairingChats.get(number);
  if (match && chatId) {
    if (typeof chatId === 'object' && chatId.channel === 'web') {
      const request = webPairingRequests.get(chatId.requestId);
      if (request && request.expiresAt > Date.now()) {
        request.code = match[1];
        request.status = 'code';
        request.updatedAt = Date.now();
      }
    } else if (typeof chatId === 'object' && chatId.channel === 'whatsapp') {
      const source = children.get(chatId.viaNumber);
      if (source?.connected) {
        // Deliver the code only to the original WhatsApp conversation.
        const timer = setTimeout(() => {
          const activeSource = children.get(chatId.viaNumber);
          if (activeSource?.connected) activeSource.send({ type: 'pairing-code-to-wa', target: chatId.requesterJid, code: match[1], number });
        }, 3000);
        timer.unref?.();
      }
    } else {
      pairingNotifier(chatId, match[1], number).catch(err => console.error(err));
    }
  }
}
function pipeLines(number, stream) {
  let pending = '';
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() || '';
    lines.forEach(line => logLine(number, line));
  });
  stream.on('end', () => { if (pending) logLine(number, pending); });
}
function isRunning(child) { return Boolean(child && child.exitCode === null); }
async function stopOne(number) {
  const restartTimer = restartTimers.get(number);
  if (restartTimer) clearTimeout(restartTimer);
  restartTimers.delete(number);
  const stableTimer = stableTimers.get(number);
  if (stableTimer) clearTimeout(stableTimer);
  stableTimers.delete(number);
  const child = children.get(number);
  if (!isRunning(child)) { children.delete(number); return; }
  intentionalStops.add(number);
  await new Promise(resolve => {
    const timer = setTimeout(() => {
      if (isRunning(child)) child.kill('SIGKILL');
      resolve();
    }, 7000);
    timer.unref();
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    child.kill('SIGTERM');
  });
  children.delete(number);
  intentionalStops.delete(number);
}
function scheduleRestart(number, config, reason = 'unexpected exit') {
  if (restartTimers.has(number) || intentionalStops.has(number)) return;
  if (!readStore(config).instances[number]) return;
  const attempt = Number(restartAttempts.get(number) || 0) + 1;
  restartAttempts.set(number, attempt);
  const waitMs = Math.min(5 * 60_000, 5_000 * (2 ** Math.min(attempt - 1, 6)));
  logLine(number, `إعادة تشغيل تلقائية بعد ${Math.round(waitMs / 1000)} ثانية (محاولة ${attempt}): ${reason}`);
  const timer = setTimeout(async () => {
    restartTimers.delete(number);
    if (!readStore(config).instances[number] || isRunning(children.get(number))) return;
    try {
      await spawnOne(number, config);
    } catch (error) {
      logLine(number, 'فشلت إعادة التشغيل التلقائية: ' + (error?.message || error));
      scheduleRestart(number, config, 'spawn failure');
    }
  }, waitMs);
  timer.unref?.();
  restartTimers.set(number, timer);
}
async function spawnOne(number, config) {
  if (isRunning(children.get(number))) return;
  const pending = spawnInFlight.get(number);
  if (pending) return pending;
  const task = spawnOneInternal(number, config);
  spawnInFlight.set(number, task);
  try {
    return await task;
  } finally {
    if (spawnInFlight.get(number) === task) spawnInFlight.delete(number);
  }
}

async function spawnOneInternal(number, config) {
  const store = readStore(config);
  const instance = store.instances[number];
  if (!instance || instance.enabled === false || isRunning(children.get(number))) return;
  const role = store.primaryNumber === number ? 'primary' : 'relay';
  const botDir = path.join(root, 'whatsapp-bot');
  const entry = path.join(botDir, 'index.js');
  const dataDir = path.resolve(config.dataDir, 'whatsapp');
  const sharedDir = path.resolve(config.dataDir, 'shared');
  const instanceDir = path.join(dataDir, 'instances', number);
  await mkdir(instanceDir, { recursive: true });
  const instanceDbDir = path.join(instanceDir, 'database');
  const instanceDbFile = path.join(instanceDbDir, 'data.json');
  await mkdir(instanceDbDir, { recursive: true });
  // Preserve the existing primary bot database on the first move to per-instance storage.
  const legacyDbFile = path.join(dataDir, 'database', 'data.json');
  if (store.primaryNumber === number && !fs.existsSync(instanceDbFile) && fs.existsSync(legacyDbFile)) {
    await fs.promises.copyFile(legacyDbFile, instanceDbFile);
    logLine(number, 'تم نقل قاعدة بيانات WABAM القديمة إلى مساحة النسخة الأساسية دون حذف الأصل.');
  }
  const legacyProfiles = path.join(dataDir, 'profiles');
  const instanceProfiles = path.join(instanceDir, 'profiles');
  if (store.primaryNumber === number && fs.existsSync(legacyProfiles) && !fs.existsSync(instanceProfiles)) {
    await fs.promises.cp(legacyProfiles, instanceProfiles, { recursive: true });
  }
  const oldAuthDir = path.join(dataDir, 'auth_info_baileys');
  // Remove the obsolete shared auth folder. Per-number sessions remain untouched.
  if (store.primaryNumber === number && fs.existsSync(oldAuthDir)) {
    await fs.promises.rm(oldAuthDir, { recursive: true, force: true });
    logLine(number, 'تم حذف مجلد جلسة واتساب القديم المشترك؛ جلسات الأرقام المستقلة لم تتأثر.');
  }
  await mkdir(sharedDir, { recursive: true });
  pairingChats.set(number, instance.chatId || null);
  logs.set(number, []);
  const child = spawn(process.execPath, [entry], {
    cwd: botDir,
    env: {
      ...process.env,
      PAIRING_NUMBER: number,
      INSTANCE_NUMBER: number,
      BOT_ROLE: role,
      PRIMARY_BOT_NUMBER: store.primaryNumber,
      OWNER_NUMBER: instance.authorityNumber || store.authorityNumber || config.whatsappOwnerNumber || '',
      OWNER_JID: instance.authorityJid || store.authorityJid || '',
      PRIMARY_AUTHORITY_NUMBER: instance.authorityNumber || store.authorityNumber || config.whatsappOwnerNumber || '',
      PRIMARY_AUTHORITY_JID: instance.authorityJid || store.authorityJid || '',
      DB_FILE: path.join(instanceDir, 'database', 'data.json'),
      PROFILE_DIR: path.join(instanceDir, 'profiles'),
      CONTACT_NUMBER: process.env.CONTACT_NUMBER || config.whatsappOwnerNumber || '01032219184',
      DEVELOPER_NUMBER: process.env.DEVELOPER_NUMBER || '01032219184',
      DATA_DIR: dataDir,
      MEDIA_DIR: path.join(dataDir, 'anime', 'media'),
      ANIME_LIBRARY_FILE: path.join(sharedDir, 'anime-library.json'),
      GROUP_DIRECTORY_DIR: path.join(sharedDir, 'group-directory'),
      SHARED_DATA_DIR: sharedDir,
      INSTALL_CODES_FILE: path.join(sharedDir, 'install-codes.json')
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  children.set(number, child);
  child.on('message', async message => {
    if (message?.type === 'whatsapp-connected') {
      const chatId = pairingChats.get(number);
      if (typeof chatId === 'number' || (typeof chatId === 'string' && /^\d+$/.test(chatId))) {
        const store = readStore(config);
        const instance = store.instances[number];
        if (instance?.pendingLink) {
          instance.pendingLink = false;
          if (!store.primaryNumber) store.primaryNumber = number;
          recordInstanceHistory(store, 'linked', number, {});
          writeStore(store, config);
          linkedNotifier(chatId, number).catch(err => console.error(err));
        }
      }
      const request = typeof chatId === 'object' && chatId.channel === 'web'
        ? webPairingRequests.get(chatId.requestId) : null;
      if (request && request.expiresAt > Date.now()) {
        request.status = 'connected';
        request.connectedAt = Date.now();
        request.updatedAt = Date.now();
        request.expiresAt = Date.now() + 24 * 60 * 60_000;
        persistWebPairingRequests();
      }
      return;
    }
    if (message?.type === 'sync-group-directory-done') {
      const finish = instanceSyncWaiters.get(message.requestId);
      if (finish) { instanceSyncWaiters.delete(message.requestId); finish(message); }
      return;
    }
    if (message?.type === 'telegram-chess-start-result') {
      const finish = chessStartWaiters.get(message.requestId);
      if (finish) { chessStartWaiters.delete(message.requestId); finish(message); }
      return;
    }
    if (message?.type === 'telegram-chess-file-result') {
      const finish = chessStartWaiters.get(message.requestId);
      if (finish) { chessStartWaiters.delete(message.requestId); finish(message); }
      return;
    }
    if (message?.type === 'verify-groups-done') {
      const finish = verificationWaiters.get(message.requestId);
      if (finish) { verificationWaiters.delete(message.requestId); finish(); }
      return;
    }
    if (message?.type === 'verify-all-groups') {
      verificationQueue = verificationQueue.then(async () => {
        const primaryNumber = readStore(config).primaryNumber;
        const orderedChildren = [...children.entries()].sort(([a], [b]) =>
          Number(b === primaryNumber) - Number(a === primaryNumber)
        );
        for (const [, linkedChild] of orderedChildren) {
          if (!isRunning(linkedChild) || !linkedChild.connected) continue;
          const requestId = String(++verificationSequence);
          await new Promise(resolve => {
            const timeout = setTimeout(() => {
              verificationWaiters.delete(requestId);
              resolve();
            }, 300_000);
            timeout.unref();
            verificationWaiters.set(requestId, () => { clearTimeout(timeout); resolve(); });
            try { linkedChild.send({ type: 'verify-groups-now', requestId }); }
            catch { clearTimeout(timeout); verificationWaiters.delete(requestId); resolve(); }
          });
        }
      }).catch(error => console.error('Cross-account verification queue:', error?.stack || error?.message || error));
      return;
    }

    if (message?.type === 'son-admin-request') {
      const targetChild = child;
      const sendAdminResult = (ok, result, error) => {
        if (targetChild.connected) {
          try { targetChild.send({ type: 'son-admin-result', requestId: message.requestId, ok, result, error, target: message.target }); } catch {}
        }
      };
      try {
        const args = message.args || {};
        if (message.action === 'host.deploy') {
          const token = String(process.env.FADEHOST_TOKEN || '').trim();
          const appId = String(process.env.FADEHOST_APP_ID || '').trim();
          if (!token) throw new Error('أضف FADEHOST_TOKEN في إعدادات الاستضافة.');
          if (!/^[A-Za-z0-9_-]{2,100}$/.test(appId)) throw new Error('اضبط FADEHOST_APP_ID بشكل صحيح في إعدادات الاستضافة.');
          sendAdminResult(true, { accepted: true });
          setTimeout(async () => {
            try {
              const deployment = await import('./bot.js');
              await deployment.triggerFadeHostDeploy();
              logLine(number, 'تم تأكيد قبول طلب نشر FadeHost من أمر واتساب.');
            } catch (error) {
              logLine(number, 'فشل طلب نشر FadeHost من أمر واتساب: ' + (error?.message || error));
            }
          }, 1000).unref?.();
          return;
        }
        if (message.action === 'instances.restart') {
          const details = getWhatsAppInstanceDetails(args.number, config);
          if (!details.enabled) throw new Error('الرقم متوقف إداريًا؛ استخدم .تشغيل الرقم أولًا.');
          sendAdminResult(true, { accepted: true });
          const target = digits(args.number);
          setTimeout(() => restartWhatsAppNumber(target, config).catch(error => logLine(target, 'تعذر إعادة التشغيل من أمر المطور: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.primary') {
          const details = getWhatsAppInstanceDetails(args.number, config);
          if (!details.enabled) throw new Error('لا يمكن تعيين رقم متوقف إداريًا أساسيًا. شغّله أولًا.');
          sendAdminResult(true, { accepted: true });
          setTimeout(() => setPrimaryWhatsApp(args.number, config).catch(error => logLine(number, 'تعذر تغيير الرقم الأساسي: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.restart-all') {
          sendAdminResult(true, { accepted: true });
          setTimeout(() => restartWhatsApp(config).catch(error => logLine(number, 'تعذر إعادة تشغيل الأرقام: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.resend' && digits(args.number) === number) {
          getWhatsAppInstanceDetails(args.number, config);
          await assertPairingCooldown(args.number, config);
          sendAdminResult(true, { accepted: true });
          setTimeout(() => resendPairingCode(args.number, config).catch(error => logLine(number, 'تعذر إعادة طلب رمز الربط: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.set-developer') {
          const result = setWhatsAppInstanceDeveloper(args.number, args.developerJid, args.enabled, config);
          sendAdminResult(true, result);
          if (result.enabled !== false) {
            setTimeout(() => restartWhatsAppNumber(args.number, config).catch(error => logLine(digits(args.number), 'تعذر إعادة تشغيل الرقم لتطبيق الصلاحيات: ' + (error?.message || error))), 1000).unref?.();
          }
          return;
        }
        if (message.action === 'instances.set-group') {
          const result = setWhatsAppInstanceGroup(args.number, args.groupId, args.kind, config);
          sendAdminResult(true, result);
          if (result.enabled !== false) setTimeout(() => restartWhatsAppNumber(args.number, config).catch(error => logLine(digits(args.number), 'تعذر إعادة تشغيل الرقم لتطبيق المجموعة: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.stop' && digits(args.number) === number) {
          sendAdminResult(true, { accepted: true });
          setTimeout(() => stopWhatsAppNumber(args.number, config).catch(error => logLine(number, 'تعذر إيقاف الرقم: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        if (message.action === 'instances.detach' && digits(args.number) === number) {
          const store = readStore(config);
          if (!store.instances[digits(args.number)]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
          if (store.primaryNumber === digits(args.number) && Object.keys(store.instances).length > 1) throw new Error('عيّن رقمًا أساسيًا آخر أولًا قبل فصل الرقم الحالي.');
          sendAdminResult(true, { accepted: true });
          setTimeout(() => detachWhatsApp(args.number, config).catch(error => logLine(number, 'تعذر فصل الرقم: ' + (error?.message || error))), 1000).unref?.();
          return;
        }
        let result;
        switch (message.action) {
          case 'instances.list': result = listWhatsAppInstances(config); break;
          case 'instances.history': result = getWhatsAppInstanceHistory(config); break;
          case 'instances.details': result = getWhatsAppInstanceDetails(args.number, config); break;
          case 'instances.refresh': result = await refreshWhatsAppInstanceGroups(args.number, config); break;
          case 'instances.refresh-all': result = await refreshAllWhatsAppInstanceGroups(config); break;
          case 'instances.status': result = getStatus(); break;
          case 'instances.logs': result = getLogs(args.number); break;
          case 'instances.primary': result = await setPrimaryWhatsApp(args.number, config); break;
          case 'instances.stop': result = await stopWhatsAppNumber(args.number, config); break;
          case 'instances.start': result = await startWhatsAppNumber(args.number, config); break;
          case 'instances.restart': result = await restartWhatsAppNumber(args.number, config); break;
          case 'instances.detach': result = await detachWhatsApp(args.number, config); break;
          case 'instances.resend': result = await resendPairingCode(args.number, config); break;
          case 'instances.label': result = updateWhatsAppInstance(args.number, { label: args.label }, config); break;
          case 'instances.set-group': result = setWhatsAppInstanceGroup(args.number, args.groupId, args.kind, config); break;
          case 'instances.set-developer': result = setWhatsAppInstanceDeveloper(args.number, args.developerJid, args.enabled, config); break;
          case 'instances.restart-all': result = await restartWhatsApp(config); break;
          default: throw new Error('عملية إدارة الأرقام غير معروفة.');
        }
        sendAdminResult(true, result);
      } catch (error) {
        sendAdminResult(false, null, error?.message || 'تعذر تنفيذ العملية.');
      }
      return;
    }
    if (message?.type !== 'install-secondary') return;
    try {
      const result = await startWhatsApp(message.number, {
        channel: 'whatsapp', viaNumber: number, requesterJid: message.requesterJid, authorityNumber: message.authorityNumber, authorityJid: message.authorityJid
      }, config);
      if (child.connected) child.send({ type: 'install-result', ok: true, number: result.number, target: message.requesterJid });
      if (result.authorityChanged) {
        const timer = setTimeout(async () => {
          const existing = Object.keys(readStore(config).instances).filter(item => item !== result.number);
          await Promise.all(existing.map(stopOne));
          clearRememberedOwnerIdentities(config);
          for (const item of existing) await spawnOne(item, config);
        }, 10000);
        timer.unref();
      }
    } catch (error) {
      if (child.connected) child.send({ type: 'install-result', ok: false, error: error?.message || 'تعذر بدء الربط', target: message.requesterJid });
    }
  });
  pipeLines(number, child.stdout);
  pipeLines(number, child.stderr);
  child.once('spawn', () => {
    const previous = stableTimers.get(number);
    if (previous) clearTimeout(previous);
    const stableTimer = setTimeout(() => {
      if (children.get(number) === child && isRunning(child)) restartAttempts.delete(number);
      stableTimers.delete(number);
    }, 5 * 60_000);
    stableTimer.unref?.();
    stableTimers.set(number, stableTimer);
  });
  child.on('error', err => {
    logLine(number, 'تعذر تشغيل بوت واتساب: ' + err.message);
    if (!intentionalStops.has(number)) scheduleRestart(number, config, 'process error');
  });
  child.on('exit', (code, signal) => {
    logLine(number, 'انتهت جلسة واتساب. code=' + code + ', signal=' + signal);
    const stableTimer = stableTimers.get(number);
    if (stableTimer) clearTimeout(stableTimer);
    stableTimers.delete(number);
    if (children.get(number) === child) children.delete(number);
    const chatId = pairingChats.get(number);
    const request = typeof chatId === 'object' && chatId?.channel === 'web' ? webPairingRequests.get(chatId.requestId) : null;
    if (request && request.status !== 'connected' && !intentionalStops.has(number)) {
      request.status = 'failed';
      request.code = '';
      request.updatedAt = Date.now();
      request.failure = 'انتهت جلسة الربط قبل تأكيد الاتصال. الرقم لم يُسجل كرقم مرتبط.';
      persistWebPairingRequests(config);
      return;
    }
    if (!intentionalStops.has(number)) scheduleRestart(number, config, `exit code=${code}, signal=${signal}`);
  });
  logLine(number, 'بدأ تشغيل الرقم بدور: ' + (role === 'primary' ? 'أساسي' : 'توجيهي'));
}
export function listWhatsAppInstances(config = activeConfig) {
  const store = readStore(config);
  return Object.entries(store.instances).filter(([, item]) => !item?.pendingLink).map(([number, item]) => ({
    number,
    primary: store.primaryNumber === number,
    role: store.primaryNumber === number ? 'أساسي' : 'توجيهي',
    running: isRunning(children.get(number)),
    chatId: item?.chatId || null,
    label: String(item?.label || ''),
    enabled: item?.enabled !== false,
    addedAt: item?.addedAt || null
  }));
}

export async function refreshWhatsAppInstanceGroups(number, config = activeConfig) {
  const value = digits(number);
  if (!readStore(config).instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  const child = children.get(value);
  if (!isRunning(child) || !child.connected) throw new Error('الرقم غير متصل؛ لا يمكن مزامنة مجموعاته الآن.');
  const requestId = 'sync-' + value + '-' + Date.now() + '-' + Math.random().toString(36).slice(2,7);
  return await new Promise((resolve,reject) => {
    const timer = setTimeout(() => { instanceSyncWaiters.delete(requestId); reject(new Error('انتهت مهلة مزامنة مجموعات الرقم.')); }, 45000);
    timer.unref?.();
    instanceSyncWaiters.set(requestId,result => { clearTimeout(timer); result?.ok ? resolve(getWhatsAppInstanceDetails(value,config)) : reject(new Error(result?.error || 'فشلت مزامنة المجموعات.')); });
    try { child.send({type:'sync-group-directory-now',requestId}); }
    catch(error) { clearTimeout(timer); instanceSyncWaiters.delete(requestId); reject(error); }
  });
}
export async function refreshAllWhatsAppInstanceGroups(config = activeConfig) {
  const items=listWhatsAppInstances(config).filter(item=>item.running&&item.enabled);
  const results=[];
  for(const item of items) {
    try { await refreshWhatsAppInstanceGroups(item.number,config); results.push({number:item.number,ok:true}); }
    catch(error) { results.push({number:item.number,ok:false,error:error?.message||String(error)}); }
  }
  return results;
}
export function getWhatsAppInstanceHistory(config = activeConfig) { return readStore(config).history.slice(-50).reverse(); }
export function getPrimaryNumber(config = activeConfig) { return readStore(config).primaryNumber; }
export function getWhatsAppInstanceDetails(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  const instance = store.instances[value];
  if (!instance) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  const groupsFile = path.join(path.resolve(config.dataDir, 'shared'), 'group-directory', value + '.json');
  let groups = [];
  try { groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8')).groups || []; } catch {}
  const dbFile = path.join(path.resolve(config.dataDir, 'whatsapp'), 'instances', value, 'database', 'data.json');
  let database = {};
  try { database = JSON.parse(fs.readFileSync(dbFile, 'utf8')); } catch {}
  return {
    number: value, primary: store.primaryNumber === value,
    running: isRunning(children.get(value)), enabled: instance.enabled !== false,
    label: String(instance.label || ''), addedAt: instance.addedAt || null,
    authorityNumber: String(instance.authorityNumber || store.authorityNumber || ''),
    authorityJid: String(instance.authorityJid || store.authorityJid || ''),
    engine: String(database.whatsappEngine || 'baileys').toLowerCase() === 'rabbitxmd' ? 'rabbitxmd' : 'baileys',
    groups: groups.map(group => ({ id: group.id, name: group.name, inviteUrl: group.inviteUrl || '' })),
    developers: Array.isArray(database.developers) ? database.developers : [],
    communityGroups: database.communityGroups || {}
  };
}
export function updateWhatsAppInstance(number, patch = {}, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  const allowed = ['label'];
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      store.instances[value][key] = String(patch[key] || '').trim().slice(0, 40);
    }
  }
  store.instances[value].updatedAt = new Date().toISOString();
  writeStore(store, config);
  return getWhatsAppInstanceDetails(value, config);
}
function updateInstanceDatabase(number, updater, config = activeConfig) {
  const value = digits(number);
  const file = path.join(path.resolve(config.dataDir, 'whatsapp'), 'instances', value, 'database', 'data.json');
  if (!fs.existsSync(file)) throw new Error('قاعدة بيانات الرقم غير موجودة بعد.');
  const database = JSON.parse(fs.readFileSync(file, 'utf8'));
  updater(database);
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(database, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  return database;
}
export function setWhatsAppInstanceEngine(number, engine, config = activeConfig) {
  const value = digits(number);
  const selected = String(engine || '').toLowerCase();
  if (!['baileys', 'rabbitxmd'].includes(selected)) {
    throw new Error('محرك واتساب غير معروف. اختر Baileys أو RabbitXmd.');
  }
  if (!readStore(config).instances[value]) {
    throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  }
  updateInstanceDatabase(value, database => {
    database.whatsappEngine = selected;
    database.whatsappEngineUpdatedAt = Date.now();
  }, config);
  return getWhatsAppInstanceDetails(value, config);
}

export function setWhatsAppInstanceGroup(number, groupId, kind, config = activeConfig) {
  const value = digits(number);
  if (!['primary', 'welcome'].includes(kind)) throw new Error('نوع المجموعة يجب أن يكون primary أو welcome.');
  const details = getWhatsAppInstanceDetails(value, config);
  const group = details.groups.find(item => item.id === groupId || String(item.name || '').trim() === String(groupId || '').trim());
  if (!group) throw new Error('المجموعة غير موجودة في قائمة مجموعات هذا الرقم. حدّث بيانات الرقم أولًا.');
  updateInstanceDatabase(value, database => {
    database.communityGroups ||= {};
    database.communityGroups[kind] = {
      ...(database.communityGroups[kind] || {}),
      id: group.id, name: group.name || '', link: group.inviteUrl || '',
      updatedAt: Date.now()
    };
  }, config);
  return getWhatsAppInstanceDetails(value, config);
}
export function setWhatsAppInstanceDeveloper(number, developerJid, enabled, config = activeConfig) {
  const value = digits(number);
  const target = String(developerJid || '').trim();
  if (!/^\d{5,20}@(s\.whatsapp\.net|lid)$/.test(target)) throw new Error('معرّف واتساب للمطور غير صالح.');
  const details = getWhatsAppInstanceDetails(value, config);
  if (digits(target) === details.authorityNumber || target === details.authorityJid) {
    throw new Error('لا يمكن تغيير صلاحيات صاحب الرقم الأساسي.');
  }
  updateInstanceDatabase(value, database => {
    database.developers = Array.isArray(database.developers) ? database.developers : [];
    database.developerJids = Array.isArray(database.developerJids) ? database.developerJids : [];
    const matches = id => String(id) === target || (digits(id) && digits(id) === digits(target));
    if (enabled) {
      if (!database.developers.some(matches)) database.developers.push(target);
      if (!database.developerJids.some(matches)) database.developerJids.push(target);
    } else {
      database.developers = database.developers.filter(id => !matches(id));
      database.developerJids = database.developerJids.filter(id => !matches(id));
    }
  }, config);
  return getWhatsAppInstanceDetails(value, config);
}
export async function stopWhatsAppNumber(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  store.instances[value].enabled = false;
  store.instances[value].updatedAt = new Date().toISOString();
  recordInstanceHistory(store, 'stopped', value);
  writeStore(store, config);
  await stopOne(value);
  return getWhatsAppInstanceDetails(value, config);
}
export async function startWhatsAppNumber(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  store.instances[value].enabled = true;
  store.instances[value].updatedAt = new Date().toISOString();
  recordInstanceHistory(store, 'started', value);
  writeStore(store, config);
  await spawnOne(value, config);
  return getWhatsAppInstanceDetails(value, config);
}
export async function restartWhatsAppNumber(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  if (store.instances[value].enabled === false) throw new Error('الرقم متوقف إداريًا؛ استخدم .تشغيل الرقم أولًا.');
  await stopOne(value);
  await spawnOne(value, config);
  return getWhatsAppInstanceDetails(value, config);
}
export async function detachWhatsApp(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  if (store.primaryNumber === value && Object.keys(store.instances).length > 1) {
    throw new Error('عيّن رقمًا أساسيًا آخر أولًا قبل فصل الرقم الحالي.');
  }
  await stopOne(value);
  delete store.instances[value];
  if (store.primaryNumber === value) store.primaryNumber = Object.keys(store.instances)[0] || '';
  recordInstanceHistory(store, 'detached', value, { dataPreserved: true });
  writeStore(store, config);
  pairingChats.delete(value);
  logs.delete(value);
  return { number: value, primaryNumber: store.primaryNumber, dataPreserved: true };
}

export async function startTelegramChessGame(opponentNumber, config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  const store = readStore(config);
  const primary = store.primaryNumber;
  if (!primary) throw new Error('لا يوجد رقم واتساب أساسي مرتبط.');
  const child = children.get(primary);
  if (!isRunning(child) || !child.connected) throw new Error('بوت واتساب الأساسي غير متصل.');
  const ownerNumber = digits(store.authorityNumber || config.whatsappOwnerNumber || process.env.OWNER_NUMBER);
  const opponent = digits(opponentNumber);
  if (ownerNumber.length < 10 || opponent.length < 10) throw new Error('تعذر تحديد رقم صاحب البوت أو رقم الخصم.');
  const requestId = 'tgchess-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { chessStartWaiters.delete(requestId); reject(new Error('انتهت مهلة انتظار رد واتساب.')); }, 20000);
    timeout.unref();
    chessStartWaiters.set(requestId, result => { clearTimeout(timeout); result?.ok ? resolve(result) : reject(new Error(result?.error || 'تعذر بدء المباراة.')); });
    try { child.send({ type: 'telegram-start-chess', requestId, ownerJid: ownerNumber + '@s.whatsapp.net', opponentJid: opponent + '@s.whatsapp.net' }); }
    catch (error) { clearTimeout(timeout); chessStartWaiters.delete(requestId); reject(error); }
  });
}
export async function sendTelegramChessFile(config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  const store = readStore(config);
  const primary = store.primaryNumber;
  if (!primary) throw new Error('لا يوجد رقم واتساب أساسي مرتبط.');
  const child = children.get(primary);
  if (!isRunning(child) || !child.connected) throw new Error('بوت واتساب الأساسي غير متصل.');
  const instance = store.instances?.[primary] || {};
  const ownerNumber = digits(instance.authorityNumber || store.authorityNumber || config.whatsappOwnerNumber || process.env.OWNER_NUMBER);
  const ownerJid = instance.authorityJid || store.authorityJid || (ownerNumber ? ownerNumber + '@s.whatsapp.net' : '');
  if (!ownerJid) throw new Error('تعذر تحديد معرّف مالك النسخة الأساسي.');
  const requestId = 'tgchessfile-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      chessStartWaiters.delete(requestId);
      reject(new Error('انتهت مهلة انتظار إرسال ملف الشطرنج.'));
    }, 20000);
    timeout.unref();
    chessStartWaiters.set(requestId, result => {
      clearTimeout(timeout);
      result?.ok ? resolve(result) : reject(new Error(result?.error || 'تعذر إرسال ملف الشطرنج.'));
    });
    try { child.send({ type: 'telegram-send-chess-file', requestId, ownerJid }); }
    catch (error) {
      clearTimeout(timeout);
      chessStartWaiters.delete(requestId);
      reject(error);
    }
  });
}

export async function restoreWhatsApp(config = activeConfig) {
  activeConfig = config;
  const store = readStore(config);
  for (const number of Object.keys(store.instances)) await spawnOne(number, config);
  return Object.keys(store.instances).length;
}
export async function startWhatsApp(number, chatId, config = activeConfig) {
  activeConfig = config;
  const value = normalizeInternationalNumber(number);
  const store = readStore(config);
  if (store.instances[value] && chatId && typeof chatId === 'object' && chatId.channel === 'whatsapp') {
    throw new Error('هذا الرقم مرتبط بالفعل بالبوت. تواصل مع المطور إذا كنت تريد إعادة ربطه.');
  }
  if (store.instances[value] && isRunning(children.get(value))) throw new Error('هذا الرقم مرتبط ويعمل بالفعل.');
  await assertPairingCooldown(value, config);
  const previousAuthority = store.authorityNumber || '';
  const requestedAuthority = digits(chatId && typeof chatId === 'object' ? chatId.authorityNumber : '');
  const requestedAuthorityJid = String(chatId && typeof chatId === 'object' ? chatId.authorityJid || '' : '');
  if (requestedAuthority && (requestedAuthority.length < 7 || requestedAuthority.length > 15)) throw new Error('رقم الصلاحيات الأساسي غير صحيح.');
  if (!store.authorityNumber) store.authorityNumber = digits(config.whatsappOwnerNumber) || (!store.primaryNumber ? value : '');
  const authorityChanged = store.authorityNumber !== previousAuthority;
  if (authorityChanged && previousAuthority) clearRememberedOwnerIdentities(config);
  const previousInstance = store.instances[value] || {};
  const isWebPairing = Boolean(chatId && typeof chatId === 'object' && chatId.channel === 'web');
  const isTelegramPairing = typeof chatId === 'number' || (typeof chatId === 'string' && /^\d+$/.test(chatId));
  recordInstanceHistory(store, (isWebPairing || isTelegramPairing) ? 'link-requested' : (previousInstance.addedAt ? 'reactivated' : 'linked'), value, { authorityNumber: requestedAuthority || previousInstance.authorityNumber || store.authorityNumber });
  store.instances[value] = {
    ...previousInstance,
    pendingLink: isWebPairing || isTelegramPairing,
    authorityNumber: requestedAuthority || previousInstance.authorityNumber || store.authorityNumber,
    authorityJid: requestedAuthorityJid || previousInstance.authorityJid || store.authorityJid || '',
    chatId: chatId || previousInstance.chatId || null,
    enabled: true,
    addedAt: previousInstance.addedAt || new Date().toISOString()
  };
  if (!store.primaryNumber && !isTelegramPairing && !(chatId && typeof chatId === 'object' && chatId.deferPrimary === true)) store.primaryNumber = value;
  writeStore(store, config);
  await spawnOne(value, config);
  return { number: value, primary: store.primaryNumber === value, authorityChanged };
}

async function discardExpiredWebPairing(request, config) {
  const store = readStore(config);
  const instance = store.instances[request.number];
  if (instance?.pendingLink && instance.chatId?.channel === 'web' && instance.chatId?.requestId === request.requestId) {
    await stopOne(request.number);
    const latest = readStore(config);
    const current = latest.instances[request.number];
    if (current?.pendingLink && current.chatId?.channel === 'web' && current.chatId?.requestId === request.requestId) {
      delete latest.instances[request.number];
      if (latest.primaryNumber === request.number) latest.primaryNumber = '';
      recordInstanceHistory(latest, 'install-expired', request.number, { status: request.status });
      writeStore(latest, config);
      await fs.promises.rm(path.join(path.resolve(config.dataDir, 'whatsapp'), 'instances', request.number), { recursive: true, force: true });
    }
    pairingChats.delete(request.number);
    logs.delete(request.number);
  }
  webPairingRequests.delete(request.requestId);
  persistWebPairingRequests(config);
}

export async function requestWebWhatsAppPairing(number, requestId, ownerHash, config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  const value = normalizeInternationalNumber(number);
  if (!/^[a-f0-9-]{36}$/i.test(String(requestId || ''))) throw new Error('معرّف طلب التنصيب غير صالح.');
  if (!/^[a-f0-9]{64}$/i.test(String(ownerHash || ''))) throw new Error('جلسة الموقع غير صالحة.');
  const now = Date.now();
  for (const request of [...webPairingRequests.values()]) {
    if (request.expiresAt <= now) await discardExpiredWebPairing(request, config);
  }
  if ([...webPairingRequests.values()].some(request => request.ownerHash === ownerHash)) {
    throw new Error('لديك طلب ربط جارٍ بالفعل. أكمله أو انتظر انتهاء صلاحيته.');
  }
  if (readStore(config).instances[value]) throw new Error('هذا الرقم مرتبط بالفعل. اختر رقمًا جديدًا أو غيّر الرقم الأساسي من قائمة الأرقام.');
  const request = { requestId, number: value, ownerHash, status: 'starting', code: '', createdAt: now, updatedAt: now, expiresAt: now + 10 * 60_000 };
  webPairingRequests.set(requestId, request);
  persistWebPairingRequests(config);
  try {
    await startWhatsApp(value, { channel: 'web', requestId, deferPrimary: true }, config);
    return { requestId, number: value, status: request.status };
  } catch (error) {
    webPairingRequests.delete(requestId);
    persistWebPairingRequests(config);
    throw error;
  }
}

export async function getWebWhatsAppPairingStatus(requestId, ownerHash, config = activeConfig) {
  const request = webPairingRequests.get(String(requestId || ''));
  if (!request || request.ownerHash !== String(ownerHash || '')) return null;
  if (request.expiresAt <= Date.now()) {
    await discardExpiredWebPairing(request, config);
    return { requestId: request.requestId, number: request.number, status: 'expired', code: '' };
  }
  return { requestId: request.requestId, number: request.number, status: request.status, code: request.code || '', failure: request.failure || '' };
}

export async function finishWebWhatsAppPairing(requestId, ownerHash, role, config = activeConfig) {
  const request = webPairingRequests.get(String(requestId || ''));
  if (!request || request.ownerHash !== String(ownerHash || '') || request.expiresAt <= Date.now()) {
    throw new Error('طلب الربط غير موجود أو انتهت صلاحيته.');
  }
  if (request.status !== 'connected') throw new Error('لم يكتمل اتصال واتساب بعد.');
  if (!['bot', 'other'].includes(role)) throw new Error('اختيار نوع الرقم غير صالح.');
  const store = readStore(config);
  const instance = store.instances[request.number];
  if (!instance?.pendingLink || instance.chatId?.requestId !== request.requestId) throw new Error('الرقم لم يكتمل ربطه. أعد إرسال كود الربط.');
  instance.pendingLink = false;
  instance.chatId = { channel: 'web-linked', linkedAt: new Date().toISOString() };
  recordInstanceHistory(store, 'linked', request.number, { role });
  if (!store.primaryNumber && role !== 'bot') store.primaryNumber = request.number;
  writeStore(store, config);
  if (role === 'bot') await setPrimaryWhatsApp(request.number, config);
  webPairingRequests.delete(request.requestId);
  persistWebPairingRequests(config);
  return { number: request.number, role, primaryNumber: getPrimaryNumber(config), instances: listWhatsAppInstances(config) };
}
export async function setPrimaryWhatsApp(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  if (store.primaryNumber === value) return listWhatsAppInstances(config);
  store.primaryNumber = value;
  recordInstanceHistory(store, 'primary-selected', value);
  writeStore(store, config);
  const numbers = Object.keys(store.instances);
  await Promise.all(numbers.map(stopOne));
  for (const item of numbers) await spawnOne(item, config);
  return listWhatsAppInstances(config);
}
export async function unlinkWhatsApp(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  if (store.primaryNumber === value && Object.keys(store.instances).length > 1) {
    throw new Error('غيّر الرقم الأساسي إلى رقم آخر أولًا.');
  }
  await stopOne(value);
  delete store.instances[value];
  if (store.primaryNumber === value) {
    store.primaryNumber = Object.keys(store.instances)[0] || '';
  }
  writeStore(store, config);
  const instanceDir = path.join(path.resolve(config.dataDir, 'whatsapp'), 'instances', value);
  await fs.promises.rm(instanceDir, { recursive: true, force: true });
  pairingChats.delete(value);
  logs.delete(value);
  return { number: value, primaryNumber: store.primaryNumber };
}
export function getStatus() {
  const instances = listWhatsAppInstances();
  return { running: instances.some(x => x.running), count: instances.length, primaryNumber: getPrimaryNumber(), instances };
}
export function getLogs(number) {
  if (number) return (logs.get(digits(number)) || []).slice(-20);
  return [...logs.entries()].flatMap(([n, lines]) => lines.slice(-5).map(line => '[' + n + '] ' + line)).slice(-30);
}
export function clearLogs() { logs.clear(); }
export async function stopWhatsApp() {
  const numbers = [...children.keys()];
  await Promise.all(numbers.map(stopOne));
  return numbers.length > 0;
}

export async function resetAllWhatsAppSessions(config = activeConfig) {
  if (!config) throw new Error('إعدادات WABAM غير جاهزة.');
  const numbers = [...new Set([
    ...Object.keys(readStore(config).instances),
    ...children.keys()
  ])].filter(number => /^\d{7,15}$/.test(number));
  await Promise.all(numbers.map(stopOne));

  const whatsappDir = path.resolve(config.dataDir, 'whatsapp');
  for (const number of numbers) {
    const authDir = path.join(whatsappDir, 'instances', number, 'auth_info_baileys');
    await fs.promises.rm(authDir, { recursive: true, force: true });
    await fs.promises.rm(`${authDir}.backup-before-baileys7`, { recursive: true, force: true });
  }
  await fs.promises.rm(path.join(whatsappDir, 'auth_info_baileys'), { recursive: true, force: true });
  await fs.promises.rm(path.join(whatsappDir, 'auth_info_baileys.backup-before-baileys7'), { recursive: true, force: true });
  await mkdir(path.join(whatsappDir, 'instances'), { recursive: true });
  writeStore({ primaryNumber: '', authorityNumber: '', instances: {} }, config);

  pairingChats.clear();
  logs.clear();
  return numbers.length;
}

export async function restartWhatsApp(config = activeConfig) {
  const store = readStore(config);
  const numbers = Object.keys(store.instances);
  if (!numbers.length) throw new Error('لا توجد أرقام واتساب مرتبطة لإعادة التشغيل.');
  await Promise.all(numbers.map(stopOne));
  for (const number of numbers) await spawnOne(number, config);
  return numbers.length;
}

export async function resendPairingCode(number, config = activeConfig) {
  const value = digits(number);
  const store = readStore(config);
  if (!store.instances[value]) throw new Error('الرقم غير موجود ضمن الأرقام المرتبطة.');
  await assertPairingCooldown(value, config);
  const child = children.get(value);
  if (isRunning(child)) await stopOne(value);
  store.instances[value].enabled = true;
  writeStore(store, config);
  await spawnOne(value, config);
  return value;
}

export async function resendWebWhatsAppPairing(requestId, ownerHash, config = activeConfig) {
  const request = webPairingRequests.get(String(requestId || ''));
  if (!request || request.ownerHash !== String(ownerHash || '') || request.expiresAt <= Date.now()) throw new Error('طلب الربط غير موجود أو انتهت صلاحيته.');
  const instance = readStore(config).instances[request.number];
  if (!instance?.pendingLink || instance.chatId?.requestId !== request.requestId) throw new Error('الرقم غير موجود ضمن طلب ربط معلّق.');
  await assertPairingCooldown(request.number, config);
  await stopOne(request.number);
  request.status = 'starting'; request.code = ''; request.failure = '';
  request.updatedAt = Date.now(); request.expiresAt = Date.now() + 10 * 60_000;
  persistWebPairingRequests(config);
  await spawnOne(request.number, config);
  return { requestId: request.requestId, number: request.number, status: request.status };
}
export async function cancelWebWhatsAppPairing(requestId, ownerHash, config = activeConfig) {
  const request = webPairingRequests.get(String(requestId || ''));
  if (!request || request.ownerHash !== String(ownerHash || '')) throw new Error('طلب الربط غير موجود في جلستك.');
  const store = readStore(config);
  if (store.instances[request.number]?.pendingLink && store.instances[request.number].chatId?.requestId === request.requestId) {
    await stopOne(request.number);
    const latest = readStore(config);
    if (latest.instances[request.number]?.pendingLink && latest.instances[request.number].chatId?.requestId === request.requestId) {
      delete latest.instances[request.number];
      if (latest.primaryNumber === request.number) latest.primaryNumber = '';
      recordInstanceHistory(latest, 'install-cancelled', request.number);
      writeStore(latest, config);
    }
    await fs.promises.rm(path.join(path.resolve(config.dataDir, 'whatsapp'), 'instances', request.number), { recursive: true, force: true });
    pairingChats.delete(request.number); logs.delete(request.number);
  }
  webPairingRequests.delete(request.requestId); persistWebPairingRequests(config);
  return { number: request.number, cancelled: true };
}
