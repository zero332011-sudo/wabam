import { ensureSingleSonFooter, formatWhatsAppCommandContent, isCommandReplyFormattingActive, normalizeEgyptianReply, readBotMessageTheme } from '../src/bot-message-theme.js';
import pino from 'pino';
import path from 'node:path';
import fs from 'node:fs/promises';
import 'dotenv/config';
import { messageHandler } from './handlers/messageHandler.js';
import { config, ranks } from './config/settings.js';
import { isDeveloper } from './utils/permissions.js';
import { startPrayerSystem } from './commands/prayer/prayer.js';
import { startSonScheduler } from './commands/scheduler/sonScheduleCommands.js';
import { startCommunityAwards } from './commands/competitions/communityAwards.js';
import { startBroadcastReceiver } from './commands/group/broadcast.js';
import { trackBotMessages } from './commands/stats/messageTracker.js';
import { getText } from './utils/helpers.js';
import { getDB, getUser, saveDB, reloadDB } from './database/db.js';
import { startChessFromTelegram, sendChessAppFileFromTelegram } from './games/chess.js';
import { extendPairingCooldown, getPairingCooldownRemaining, pairingGuardPath, PAIRING_COOLDOWN_MS } from '../src/utils/pairing-attempt-guard.js';

const PAIRING_DELAY_MS = 5_000;
const RECONNECT_DELAY_MS = 30_000;


let starting = false;
let prayerStarted = false;
let stopCommunityAwards = null;
let stopSonScheduler = null;
let stopOnboardingSweep = null;
let stopBroadcastReceiver = null;
let processMessageHandler = null;
let reconnectTimer = null;
let restartRequiredReconnects = 0;
let unregisteredReconnects = 0;

const ONBOARDING_SWEEP_INTERVAL_MS = 15 * 60 * 1000;
const ONBOARDING_SWEEP_PERIOD_MS = 24 * 60 * 60 * 1000;

async function syncGroupDirectory(sock) {
  const directory = String(process.env.GROUP_DIRECTORY_DIR || '').trim();
  if (!directory) return;
  try {
    const groups = await sock.groupFetchAllParticipating();
    const records = [];
    for (const [id, metadata] of Object.entries(groups || {})) {
      if (!id.endsWith('@g.us')) continue;
      let invite = '';
      try { invite = await sock.groupInviteCode(id); } catch {}
      records.push({
        id, name: String(metadata.subject || id).slice(0, 100),
        inviteUrl: invite ? 'https://chat.whatsapp.com/' + invite : '',
        updatedAt: Date.now()
      });
    }
    await fs.mkdir(directory, { recursive: true });
    const number = String(process.env.INSTANCE_NUMBER || sock.user?.id || 'current').replace(/[^0-9]/g, '') || 'current';
    const file = path.join(directory, number + '.json');
    const temp = file + '.tmp';
    await fs.writeFile(temp, JSON.stringify({ number, groups: records, updatedAt: Date.now() }), { mode: 0o600 });
    await fs.rename(temp, file);
    console.log('SON group directory synced:', number, records.length);
  } catch (error) {
    console.warn('Could not sync linked WhatsApp group directory:', error?.message || error);
  }
}

async function startOnboardingSweep(sock) {
  let running = false;
  const scan = async (force = false) => {
    if (running) return;
    running = true;
    try {
      const db = reloadDB();
      const primaryId = db.communityGroups?.primary?.id;
      const receptionId = db.communityGroups?.welcome?.id;
      const validGroupId = value => typeof value === 'string' && /^\d{5,25}-\d{5,25}@g\.us$/.test(value);
      if (!validGroupId(primaryId) || !validGroupId(receptionId) || primaryId === receptionId) {
        const missing = [];
        if (!validGroupId(primaryId)) missing.push('الأساسي');
        if (!validGroupId(receptionId)) missing.push('الاستقبال');
        const reason = primaryId && receptionId && primaryId === receptionId
          ? 'المجموعتان متطابقتان'
          : 'لم يتم تعيين: ' + missing.join(' و ');
        console.warn('[group-verification] تم تخطي الفحص: ' + reason +
          '. عيّن كل مجموعة من داخلها بالأمر المناسب: .تحديد الأساسي / .تحديد الاستقبال. لم يتم حذف أي عضو.');
        return;
      }
      const now = Date.now();
      db.onboardingScans ||= {};
      if (!force && now - Number(db.onboardingScans[receptionId] || 0) < ONBOARDING_SWEEP_PERIOD_MS) return;
      let primaryMeta, receptionMeta;
      try {
        [primaryMeta, receptionMeta] = await Promise.all([
          sock.groupMetadata(primaryId), sock.groupMetadata(receptionId)
        ]);
      } catch (error) {
        console.warn('Group verification stopped because live membership could not be fetched:', error?.message || error);
        return;
      }
      const digits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
      const asJid = value => {
        if (!value) return '';
        const id = String(value);
        return id.includes('@') ? id : id + '@s.whatsapp.net';
      };
      const phoneKeys = async member => {
        const keys = new Set();
        for (const raw of [member?.id, member?.phoneNumber, member?.lid]) {
          const jid = asJid(raw);
          if (!jid) continue;
          if (jid.endsWith('@s.whatsapp.net')) {
            const number = digits(jid);
            if (number) keys.add(number);
          } else if (jid.endsWith('@lid')) {
            try {
              const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(jid);
              const number = digits(pn);
              if (number) keys.add(number);
            } catch {}
          }
        }
        return keys;
      };
      const primaryMembers = new Set();
      for (const member of primaryMeta.participants || []) {
        for (const key of await phoneKeys(member)) primaryMembers.add(key);
      }
      const botIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(asJid));
      const botNumbers = new Set([sock.user?.id, sock.user?.lid].map(digits).filter(Boolean));
      let removed = 0, skippedAdmins = 0;
      for (const member of receptionMeta.participants || []) {
        if (['admin', 'superadmin'].includes(member.admin)) {
          skippedAdmins++;
          continue;
        }
        const memberIds = [member.id, member.phoneNumber, member.lid].filter(Boolean).map(asJid);
        const memberNumbers = await phoneKeys(member);
        if (memberIds.some(id => botIds.has(id)) ||
            [...memberNumbers].some(number => botNumbers.has(number))) continue;
        if (![...memberNumbers].some(number => primaryMembers.has(number))) continue;
        const removalTarget = member.id || member.phoneNumber || member.lid;
        if (!removalTarget) continue;
        try {
          await sock.groupParticipantsUpdate(receptionId, [removalTarget], 'remove');
          removed++;
        } catch (error) {
          console.warn('Could not remove duplicate member from reception group:', error?.message || error);
        }
      }
      db.onboardingScans[receptionId] = now;
      saveDB(db);
      console.log('WABAM group verification completed: removed=' + removed +
        ', receptionAdminsExempt=' + skippedAdmins + ', primaryGroupUntouched=' + primaryId);
    } catch (error) {
      console.error('WABAM group verification:', error?.stack || error?.message || error);
    } finally {
      running = false;
    }
  };
  await scan();
  const timer = setInterval(() => scan().catch(error =>
    console.error('Group verification timer:', error?.stack || error)), ONBOARDING_SWEEP_INTERVAL_MS);
  timer.unref?.();
  const stop = () => clearInterval(timer);
  stop.scan = scan;
  return stop;
}

function isRateLimitError(error) {
  const status = Number(error?.output?.statusCode || error?.statusCode || 0);
  const message = String(error?.message || error || '').toLowerCase();
  return status === 429 || /rate.?overlimit|rate.?limit|too many|slow down|throttl|429/.test(message);
}

function scheduleReconnect(delayMs, reason) {
  if (reconnectTimer) return;
  console.warn('إعادة الاتصال مجدولة بعد ' + Math.ceil(delayMs / 1000) + ' ثانية: ' + reason);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startBot().catch(error => {
      starting = false;
      console.error('فشل إعادة الاتصال:', error?.stack || error);
    });
  }, delayMs);
  reconnectTimer.unref?.();
}

async function startBot() {
  if (starting) return;
  starting = true;

  try {
    const phoneNumber = String(config.pairingNumber || '').replace(/\D/g, '');
    if (!phoneNumber || phoneNumber.length < 7 || phoneNumber.length > 15) {
      throw new Error('رقم الربط غير مضبوط. أضف PAIRING_NUMBER في متغيرات الاستضافة بصيغة دولية وأرقام فقط.');
    }

    const dataRoot = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
    const instanceNumber = String(process.env.INSTANCE_NUMBER || phoneNumber).replace(/\D/g, '');
    const configuredEngine = String(getDB().whatsappEngine || 'baileys').toLowerCase();
    const engine = configuredEngine === 'rabbitxmd' ? 'rabbitxmd' : 'baileys';
    const baileysModule = await import(engine === 'rabbitxmd' ? 'rabbitxmd-baileys' : 'baileys');
    const makeWASocket = baileysModule.default || baileysModule.makeWASocket;
    const { DisconnectReason, fetchLatestBaileysVersion, fetchLatestWaWebVersion, makeCacheableSignalKeyStore, useMultiFileAuthState } = baileysModule;
    if (typeof makeWASocket !== 'function' || typeof useMultiFileAuthState !== 'function') {
      throw new Error('محرك واتساب المحدد لا يوفّر واجهة Baileys المطلوبة: ' + engine);
    }
    const authName = engine === 'rabbitxmd' ? 'auth_info_baileys-rabbitxmd' : 'auth_info_baileys';
    const authDir = path.join(dataRoot, 'instances', instanceNumber, authName);
    const pairingStateFile = pairingGuardPath(dataRoot, instanceNumber + (engine === 'rabbitxmd' ? '-rabbitxmd' : ''));
    const authBackupDir = `${authDir}.backup-before-baileys7`;
    await fs.mkdir(path.dirname(authDir), { recursive: true });
    if (engine === 'baileys') {
      try {
        await fs.access(authDir);
        try {
          await fs.access(authBackupDir);
          console.log('🔐 توجد نسخة احتياطية سابقة لجلسة واتساب قبل ترقية Baileys 7.');
        } catch {
          await fs.cp(authDir, authBackupDir, { recursive: true, errorOnExist: true, force: false });
          console.log('🔐 تم حفظ نسخة احتياطية من جلسة واتساب الحالية قبل ترقية Baileys 7.');
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }
    console.log('🧩 محرك واتساب المحدد: ' + engine + ' | جلسة مستقلة: ' + authName);
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    console.log(`[WA SESSION] engine=${engine} registered=${Boolean(state.creds.registered)} authDir=${authDir}`);

    // Prefer the live WhatsApp Web version endpoint. The bundled/repository
    // helper can lag behind WhatsApp rollouts and still report isLatest=true,
    // which can cause the phone to reject a freshly-issued pairing code.
    let waVersion;
    let versionSource = 'baileys-bundled-default';
    try {
      const live = await fetchLatestWaWebVersion();
      if (Array.isArray(live?.version) && live.version.length === 3 &&
          live.version.every(value => Number.isSafeInteger(value) && value > 0)) {
        waVersion = live.version;
        versionSource = 'live-whatsapp-web';
        console.log(`🌐 إصدار WhatsApp Web المباشر: ${waVersion.join('.')} | المصدر: web.whatsapp.com`);
      } else {
        throw new Error('النسخة المباشرة التي أعادها واتساب غير صالحة.');
      }
    } catch (liveError) {
      console.warn('⚠️ تعذر جلب إصدار واتساب المباشر:', liveError?.message || liveError);
      try {
        const bundled = await fetchLatestBaileysVersion();
        if (Array.isArray(bundled?.version) && bundled.version.length === 3 &&
            bundled.version.every(value => Number.isSafeInteger(value) && value > 0)) {
          waVersion = bundled.version;
          versionSource = 'baileys-bundled-helper-fallback';
          console.warn(`⚠️ استخدام إصدار Baileys الاحتياطي: ${waVersion.join('.')} `);
        }
      } catch (fallbackError) {
        console.warn('⚠️ تعذر جلب الإصدار الاحتياطي؛ سيتم استخدام إصدار المكتبة المضمّن:', fallbackError?.message || fallbackError);
      }
    }

    const waLogger = pino({ level: process.env.WA_LOG_LEVEL || 'warn' });
    const sock = makeWASocket({
      ...(waVersion ? { version: waVersion } : {}),
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger)
      },
      logger: waLogger,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 30_000
    });
    sock.__sonEngine = engine;
    sock.__sonMessageBuilder = baileysModule.MB || baileysModule.default?.MB || null;

    // Serialize all outgoing traffic. A rate-limit response opens a temporary
    // circuit breaker instead of immediately retrying the same account.
    const MIN_SEND_GAP_MS = 2_500;
    const SEND_RATE_LIMIT_PAUSE_MS = 15 * 60_000;
    const originalSendMessage = sock.sendMessage.bind(sock);
    let sendQueue = Promise.resolve();
    let lastSendAt = 0;
    let sendPausedUntil = 0;

    const prepareOutgoingContent = (content) => {
      if (!content || typeof content !== 'object') return content;
      const next = { ...content };
      // Keep every outgoing WhatsApp message in ordinary Unicode text.
      // NFKC converts decorative mathematical alphabets to normal letters;
      // do not prepend Markdown quote markers to every line.
      if (typeof next.text === 'string') next.text = normalizeEgyptianReply(next.text.normalize('NFKC').replace(/^\\s*>\\s?/gm, ''));
      if (typeof next.caption === 'string') next.caption = normalizeEgyptianReply(next.caption.normalize('NFKC').replace(/^\\s*>\\s?/gm, ''));
      return next;
    };

    sock.sendMessage = (jid, content, options) => {
      const sharedDataDir = process.env.SHARED_DATA_DIR || path.resolve(process.env.DATA_DIR || '.', '..', 'shared');
      const formattedContent = isCommandReplyFormattingActive()
        ? formatWhatsAppCommandContent(content, readBotMessageTheme(sharedDataDir, process.env.INSTANCE_NUMBER))
        : content;
      const outgoingContent = prepareOutgoingContent(formattedContent);
      const isMainSonHub = typeof content?.text === 'string' &&
        content.text.includes('📜 الأوامر المتاحة حاليًا:') &&
        content.text.includes('📚 إجمالي الأوامر المسجلة:');
      if (outgoingContent && typeof outgoingContent === 'object') {
        for (const field of ['text', 'caption']) {
          if (typeof outgoingContent[field] === 'string' && outgoingContent[field].trim()) {
            outgoingContent[field] = ensureSingleSonFooter(outgoingContent[field], isMainSonHub ? 'plain' : 'bold');
          }
        }
      }
      const task = sendQueue.then(async () => {
        if (Date.now() < sendPausedUntil) {
          throw new Error('إرسال واتساب متوقف مؤقتًا بعد استجابة تحديد المعدل؛ لن تتم إعادة المحاولة تلقائيًا خلال فترة التهدئة.');
        }
        const waitMs = Math.max(0, MIN_SEND_GAP_MS - (Date.now() - lastSendAt));
        if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
        try {
          const result = await originalSendMessage(jid, outgoingContent, options);
          lastSendAt = Date.now();
          return result;
        } catch (error) {
          lastSendAt = Date.now();
          if (isRateLimitError(error)) {
            sendPausedUntil = Date.now() + SEND_RATE_LIMIT_PAUSE_MS;
            console.error('WhatsApp rate limit detected; outgoing sends paused for 15 minutes. No automatic retry will be attempted.');
          }
          throw error;
        }
      });
      sendQueue = task.catch(() => {});
      return task;
    };

    // Native-flow builders relay directly instead of calling sendMessage.
    // Route their sends through the same queue and rate-limit guard.
    const nativeFlowQueue = operation => {
      const task = sendQueue.then(async () => {
        if (Date.now() < sendPausedUntil) {
          throw new Error('إرسال واتساب متوقف مؤقتًا بعد استجابة تحديد المعدل؛ لن تتم إعادة المحاولة تلقائيًا خلال فترة التهدئة.');
        }
        const waitMs = Math.max(0, MIN_SEND_GAP_MS - (Date.now() - lastSendAt));
        if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
        try {
          const result = await operation();
          lastSendAt = Date.now();
          return result;
        } catch (error) {
          lastSendAt = Date.now();
          if (isRateLimitError(error)) {
            sendPausedUntil = Date.now() + SEND_RATE_LIMIT_PAUSE_MS;
            console.error('WhatsApp rate limit detected; outgoing sends paused for 15 minutes. No automatic retry will be attempted.');
          }
          throw error;
        }
      });
      sendQueue = task.catch(() => {});
      return task;
    };
    nativeFlowQueue.isSONQueue = true;
    sock.__sonQueueNativeFlow = nativeFlowQueue;
    trackBotMessages(sock);
    if (stopBroadcastReceiver) stopBroadcastReceiver();
    stopBroadcastReceiver = startBroadcastReceiver(sock, {
      dataDir: process.env.DATA_DIR || '.',
      instanceNumber,
      contactNumber: process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184'
    });

    let pairingCodeRequested = false;
    let pairingInProgress = false;
    let socketClosed = false;

    const requestPairingCode = async () => {
      if (socketClosed || state.creds.registered || pairingCodeRequested || pairingInProgress) return;
      pairingInProgress = true;
      try {
        const remainingMs = await getPairingCooldownRemaining(pairingStateFile);
        if (remainingMs > 0) {
          pairingCodeRequested = true;
          console.warn(`⏳ لن يُطلب رمز آخر الآن؛ مهلة حماية الاقتران متبقية نحو ${Math.ceil(remainingMs / 60_000)} دقيقة.`);
          return;
        }
        console.log('📲 طلب رمز ربط واحد؛ لن تتم إعادة المحاولة تلقائيًا.');
        console.log('📞 رقم واتساب: +' + phoneNumber);
        await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'pairing-code-request');
        await new Promise(resolve => setTimeout(resolve, PAIRING_DELAY_MS));
        if (socketClosed || state.creds.registered) return;
        const pairingCode = await sock.requestPairingCode(phoneNumber);
        pairingCodeRequested = true;
        console.log('\n========================================');
        console.log('🔐 رمز ربط واتساب: ' + pairingCode);
        console.log('افتح واتساب > الأجهزة المرتبطة > ربط جهاز > الربط باستخدام رقم الهاتف.');
        console.log('أدخل الرمز الظاهر هنا كما هو.');
        console.log('⚠️ الرمز مؤقت وسري، ولا تشاركه مع أي شخص.');
        console.log('========================================\n');
      } catch (error) {
        console.error('❌ فشل طلب رمز الربط:', {
          message: error?.message,
          statusCode: error?.output?.statusCode
        });
        if (isRateLimitError(error) || [403, 429].includes(Number(error?.output?.statusCode || error?.statusCode))) {
          try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'rate-limited'); }
          catch (stateError) { console.error('تعذر حفظ مهلة حماية الاقتران:', stateError?.message || stateError); }
        }
      } finally {
        pairingInProgress = false;
      }
    };

    if (processMessageHandler) process.off('message', processMessageHandler);
    processMessageHandler = async message => {
      if (!message || typeof message !== 'object') return;
      if (message.type === 'telegram-start-chess') {
        try {
          const db = reloadDB();
          const group = db.communityGroups?.primary;
          if (!group?.id?.endsWith('@g.us')) throw new Error('لم يتم تحديد الجروب الأساسي في إعدادات WABAM.');
          const metadata = await sock.groupMetadata(group.id);
          const numbers = new Set((metadata.participants || []).flatMap(item => [item.id, item.phoneNumber, item.lid].filter(Boolean).map(value => String(value).split('@')[0].split(':')[0].replace(/\D/g, ''))));
          const ownerNumber = String(message.ownerJid || '').split('@')[0].replace(/\D/g, '');
          const opponentNumber = String(message.opponentJid || '').split('@')[0].replace(/\D/g, '');
          if (!numbers.has(ownerNumber) || !numbers.has(opponentNumber)) throw new Error('صاحب البوت والخصم لازم يكونوا أعضاء في الجروب الأساسي.');
          await startChessFromTelegram(sock, group.id, message.ownerJid, message.opponentJid);
          if (process.send) process.send({ type: 'telegram-chess-start-result', requestId: message.requestId, ok: true, groupName: metadata.subject || '' });
        } catch (error) {
          if (process.send) process.send({ type: 'telegram-chess-start-result', requestId: message.requestId, ok: false, error: error?.message || 'تعذر بدء المباراة.' });
        }
        return;
      }
      if (message.type === 'telegram-send-chess-file') {
        try {
          const db = reloadDB();
          const group = db.communityGroups?.primary;
          if (!group?.id?.endsWith('@g.us')) throw new Error('لم يتم تحديد الجروب الأساسي في إعدادات WABAM.');
          const result = await sendChessAppFileFromTelegram(sock, group.id, message.ownerJid);
          if (process.send) process.send({ type: 'telegram-chess-file-result', requestId: message.requestId, ok: true, groupName: result?.groupName || '' });
        } catch (error) {
          if (process.send) process.send({ type: 'telegram-chess-file-result', requestId: message.requestId, ok: false, error: error?.message || 'تعذر إرسال ملف الشطرنج.' });
        }
        return;
      }
      if (message.type === 'verify-groups-now') {
        try { await stopOnboardingSweep?.scan?.(true); }
        catch (error) { console.error('Cross-account group verification failed:', error?.stack || error?.message || error); }
        try { if (process.send) process.send({ type: 'verify-groups-done', requestId: message.requestId }); } catch {}
        return;
      }
      if (message.type === 'sync-group-directory-now') {
        try {
          await syncGroupDirectory(sock);
          if (process.send) process.send({ type: 'sync-group-directory-done', requestId: message.requestId, ok: true });
        } catch (error) {
          if (process.send) process.send({ type: 'sync-group-directory-done', requestId: message.requestId, ok: false, error: error?.message || 'تعذرت مزامنة المجموعات.' });
        }
        return;
      }
      if (message.type === 'pairing-code-to-wa' && message.target) {
        try {
          await sock.sendMessage(message.target, { text:
            '🔐 رمز ربط الرقم الثانوي +' + message.number + ':\n\n' + message.code +
            '\n\nافتح واتساب في الرقم الجديد ← الأجهزة المرتبطة ← ربط جهاز ← الربط باستخدام رقم الهاتف، ثم أدخل الرمز. لا تشاركه مع أحد.'
          });
        } catch (error) { console.error('تعذر إرسال رمز الربط لصاحب الطلب:', error?.message || error); }
      }
      if (message.type === 'install-result' && message.target) {
        try {
          await sock.sendMessage(message.target, { text: message.ok
            ? '✅ تم قبول طلب ربط الرقم +' + message.number + '.\n⏳ سيصلك رمز الربط في هذه المحادثة خلال لحظات.'
            : '❌ تعذر بدء ربط الرقم: ' + (message.error || 'خطأ غير معروف')
          });
        } catch (error) { console.error('Install result notify:', error?.message || error); }
      }
    };
    process.on('message', processMessageHandler);

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('messages.upsert', update => {
      // Baileys emits both live notifications and historical append batches.
      // Only notify contains newly received messages; replaying append can rerun
      // one-shot commands (especially .نشر) after reconnect/restart.
      if (update?.type !== 'notify') {
        console.log(`[WA EVENT] ignored non-live upsert type=${update?.type || 'unknown'} batch=${update?.messages?.length || 0}`);
        return;
      }
      const batch = update.messages || [];
      const receivedCount = batch.filter(message =>
        !message?.key?.fromMe && message?.key?.remoteJid !== 'status@broadcast'
      ).length;
      const incomingCount = batch.filter(message =>
        message?.message && !message?.key?.fromMe && message?.key?.remoteJid !== 'status@broadcast'
      ).length;
      const selfCount = batch.filter(message => message?.key?.fromMe).length;
      const commandCandidates = batch.filter(message => {
        if (!message?.message || message?.key?.remoteJid === 'status@broadcast') return false;
        const isGroup = String(message?.key?.remoteJid || '').endsWith('@g.us');
        if (message?.key?.fromMe && !isGroup) return false;
        return getText(message).startsWith('.');
      }).length;
      console.log(`[WA EVENT] type=${update.type || 'unknown'} batch=${batch.length} received=${receivedCount} incoming=${incomingCount} self=${selfCount} commandCandidates=${commandCandidates}`);
      if (batch.length && incomingCount === 0) {
        console.log('[WA EVENT DEBUG] batch without incoming message body:', batch.slice(0, 5).map(message => ({
          remoteJid: message?.key?.remoteJid,
          participant: message?.key?.participant,
          participantPn: message?.key?.participantPn,
          participantAlt: message?.key?.participantAlt,
          fromMe: message?.key?.fromMe,
          messageType: message?.message ? Object.keys(message.message) : [],
          stubType: message?.messageStubType,
          status: message?.status
        })));
      }
      messageHandler(sock, update).catch(error => {
        console.error('خطأ في معالجة الرسالة:', error?.stack || error);
      });
    });

    // New members in the configured reception/primary groups get a profile-style welcome.
    // A member who reaches the primary group is then removed from reception when possible.
    sock.ev.on('group-participants.update', async update => {
      const groupJid = update.id;
      if (!groupJid?.endsWith('@g.us')) return;
      if (['remove', 'leave'].includes(update.action)) {
        try {
          const db = reloadDB();
          const settings = db.groups?.[groupJid] || {};
          if (settings.leaveEnabled !== true) return;
          const botIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean));
          const botNumbers = new Set([sock.user?.id, sock.user?.lid].map(value =>
            String(value || '').split('@')[0].split(':')[0].replace(/\\D/g, '')
          ).filter(Boolean));
          const departed = [...new Set((update.participants || []).filter(id =>
            typeof id === 'string' && id && !botIds.has(id) &&
            !botNumbers.has(String(id).split('@')[0].split(':')[0].replace(/\\D/g, ''))
          ))];
          if (!departed.length) return;
          const mentions = departed;
          const names = departed.map(id => '@' + String(id).split('@')[0].split(':')[0]);
          const subject = (await sock.groupMetadata(groupJid).catch(() => null))?.subject || 'المجموعة';
          const body = settings.leaveMessage
            ? String(settings.leaveMessage).replace(/\\{group\\}/g, subject).replace(/\\{name\\}/g, names.join('، '))
            : '👋 غادر المجموعة: ' + names.join('، ') + '\\nنتمنى لكم التوفيق.';
          await sock.sendMessage(groupJid, { text: body, mentions });
        } catch (error) {
          console.error('تعذر إرسال رسالة الوداع:', error?.message || error);
        }
        return;
      }
      if (!['add', 'invite'].includes(update.action)) return;
      await syncGroupDirectory(sock);
      try {
        const db = reloadDB();
        const primaryId = db.communityGroups?.primary?.id;
        const receptionId = db.communityGroups?.welcome?.id;
        const isPrimary = primaryId === groupJid;
        const isReception = receptionId === groupJid;
        if (db.groups?.[groupJid]?.welcomeEnabled === false) return;
        const groupSettings = db.groups?.[groupJid] || {};
        // Send a basic welcome in every enabled group; primary/reception groups keep their onboarding extras.

        const botIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean));
        const botNumbers = new Set([sock.user?.id, sock.user?.lid].map(value =>
          String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '')
        ).filter(Boolean));
        const newcomers = [...new Set((update.participants || []).filter(id =>
          typeof id === 'string' && id && !botIds.has(id) &&
          !botNumbers.has(String(id).split('@')[0].split(':')[0].replace(/\D/g, ''))
        ))];
        if (!newcomers.length) return;

        const numberOf = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        const displayIdentity = async value => {
          if (String(value || '').endsWith('@lid')) {
            try {
              const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(value);
              if (pn) return pn;
            } catch {}
          }
          return value;
        };
        const metadata = await sock.groupMetadata(groupJid).catch(() => null);
        const subject = metadata?.subject || (isReception ? 'جروب الاستقبال' : isPrimary ? 'الجروب الأساسي' : 'المجموعة');
        let receptionLink = db.communityGroups?.welcome?.link || '';
        if (isReception && !receptionLink) {
          try {
            receptionLink = 'https://chat.whatsapp.com/' + await sock.groupInviteCode(receptionId);
            db.communityGroups.welcome.link = receptionLink;
            saveDB(db);
          } catch {}
        }
        let receptionMetadata = null;
        if (isPrimary && receptionId) {
          receptionMetadata = await sock.groupMetadata(receptionId).catch(() => null);
        }

        for (const newcomer of newcomers) {
          const resolved = await displayIdentity(newcomer);
          const number = numberOf(resolved) || numberOf(newcomer);
          const savedEntry = Object.entries(db.users || {}).find(([id]) =>
            id === newcomer || id === resolved || (number && numberOf(id) === number)
          );
          const saved = savedEntry?.[1] || {};
          const nickname = String(groupSettings.nicknames?.[resolved] || groupSettings.nicknames?.[newcomer] || saved.nickname || '').trim();
          const registered = nickname && nickname !== 'عضو جديد';
          let picture = saved.profilePhotoPath || null;
          if (picture) {
            try { await fs.access(picture); } catch { picture = null; }
          }
          if (!picture) {
            try { picture = await sock.profilePictureUrl(newcomer, 'image'); } catch {}
          }
          const developerMember = isDeveloper(resolved) || isDeveloper(newcomer);
          const lines = developerMember ? [
            '🌌 SON BOT',
            '👑 أهلًا بالمطور! نورت الجروب.',
            '👤 العضو: @' + number,
            '🛡️ الصلاحية: مطور معتمد',
            '🤝 تم التعرف على حساب المطور تلقائيًا.'
          ] : [
            '🌌 SON BOT',
            '🎉 أهلًا وسهلًا بالعضو الجديد!',
            '👤 العضو: @' + number,
            registered ? '🏷️ اللقب: ' + nickname : '🏷️ اللقب: لم يتم التسجيل بعد',
            '👑 الرتبة الحالية: ' + (ranks[Math.max(1, Math.min(50, Number(saved.rank) || 1))] || 'عبد فقير'),
            picture ? '🖼️ صورة الملف: متاحة' : '🖼️ صورة الملف: غير متاحة',
            isReception ? '📥 أنت الآن في جروب الاستقبال.' : isPrimary ? '⭐ نورت الجروب الأساسي!' : '⭐ نورت المجموعة!',
            isReception ? '📝 سجّل لقبك بالأمر: .لقبي لقبك' :
              (!registered ? '📝 سجّل لقبك بالأمر: .لقبي لقبك' : ''),
            isReception && receptionLink ? '🔗 رابط جروب الاستقبال: ' + receptionLink : '',
            (groupSettings.welcomeMessage ? String(groupSettings.welcomeMessage).replaceAll('{name}', '@' + number).replaceAll('{nickname}', nickname || 'عضو جديد').replaceAll('{group}', subject) : '🤝 نتمنى لك وقتًا ممتعًا معنا في ' + subject + '.')
          ].filter(Boolean);
          const caption = lines.join('\n');
          const payload = picture
            ? { image: { url: picture }, caption, mentions: [resolved || newcomer] }
            : { text: caption, mentions: [resolved || newcomer] };
          await sock.sendMessage(groupJid, payload);

          if (isPrimary && receptionMetadata) {
            const candidate = (receptionMetadata.participants || []).find(member =>
              [member.id, member.phoneNumber, member.lid].some(id =>
                id === newcomer || id === resolved || (number && numberOf(id) === number)
              )
            );
            if (candidate) {
              const target = candidate.id || candidate.phoneNumber || candidate.lid;
              if (target && !['admin', 'superadmin'].includes(candidate.admin)) {
                try {
                  await sock.groupParticipantsUpdate(receptionId, [target], 'remove');
                  console.log('WABAM: removed newly joined primary member from reception:', number || target);
                } catch (error) {
                  console.warn('Could not remove primary member from reception:', error?.message || error);
                }
              }
            }
          }
        }
      } catch (error) {
        console.error('Group welcome:', groupJid, error?.stack || error?.message || error);
      }
    });

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      console.log('حالة اتصال واتساب:', connection || 'تحديث', {
        credsRegistered: Boolean(state.creds.registered),
        hasQr: Boolean(qr),
        hasLastDisconnect: Boolean(lastDisconnect),
        disconnectStatusCode: Number(lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.statusCode || 0) || null,
        disconnectMessage: lastDisconnect?.error?.message || null
      });
      if (connection === 'connecting' && !state.creds.registered) {
        requestPairingCode().catch(error => console.error('Pairing code:', error?.message || error));
      }

      if (connection === 'open') {
        starting = false;
        restartRequiredReconnects = 0;
        unregisteredReconnects = 0;
        try { await fs.unlink(`${authDir}.relink-attempted`); } catch {}
        console.log('✅ تم الاتصال بواتساب بنجاح');
        if (typeof process.send === 'function') {
          try { process.send({ type: 'whatsapp-connected', number: phoneNumber }); } catch {}
        }
        await syncGroupDirectory(sock);
        if (!prayerStarted) {
          prayerStarted = true;
          startPrayerSystem(sock);
        }
        if (!stopCommunityAwards) stopCommunityAwards = startCommunityAwards(sock);
        if (!stopSonScheduler) stopSonScheduler = startSonScheduler(sock);
        if (!stopOnboardingSweep) stopOnboardingSweep = await startOnboardingSweep(sock);
      }

      if (connection === 'close') {
        socketClosed = true;
        starting = false;
        prayerStarted = false;
        if (processMessageHandler) {
          process.off('message', processMessageHandler);
          processMessageHandler = null;
        }
        if (stopBroadcastReceiver) {
          stopBroadcastReceiver();
          stopBroadcastReceiver = null;
        }
        if (stopCommunityAwards) {
          stopCommunityAwards();
          stopCommunityAwards = null;
        }
        if (stopSonScheduler) {
          stopSonScheduler();
          stopSonScheduler = null;
        }
        if (stopOnboardingSweep) {
          stopOnboardingSweep();
          stopOnboardingSweep = null;
        }
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        console.error('⚠️ اتصال واتساب اتقفل:', {
          statusCode,
          versionSource,
          message: lastDisconnect?.error?.message || 'لا توجد تفاصيل إضافية'
        });
        if (statusCode === 405) {
          console.error('⚠️ خطأ 405: لن تتكرر محاولات الربط تلقائيًا؛ افحص حالة الحساب وإصدار WhatsApp Web قبل المحاولة اليدوية التالية.');
        }
        if (statusCode === DisconnectReason.loggedOut) {
          // Preserve rejected credentials, prepare a clean auth directory, but
          // require a deliberate manual retry after the persistent cooldown.
          const relinkMarker = `${authDir}.relink-attempted`;
          let relinkAlreadyAttempted = false;
          try {
            await fs.access(relinkMarker);
            relinkAlreadyAttempted = true;
          } catch {}

          if (!relinkAlreadyAttempted) {
            const backupDir = `${authDir}.rejected-${Date.now()}`;
            try {
              await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'logged-out');
              await fs.writeFile(relinkMarker, new Date().toISOString(), 'utf8');
              await fs.rename(authDir, backupDir);
              await fs.mkdir(authDir, { recursive: true });
              console.warn('🔐 تم حفظ الجلسة المرفوضة وتجهيز مجلد جديد. أُوقفت إعادة الربط التلقائية؛ أعد التشغيل يدويًا بعد انتهاء مهلة الحماية والتحقق من حالة الرقم.');
              return;
            } catch (error) {
              console.error('❌ تعذر تجهيز جلسة ربط جديدة؛ لم يتم حذف النسخة القديمة:', error?.message || error);
            }
          }

          console.error('⛔ واتساب رفض الجلسة (401). تم الاحتفاظ بنسختها الاحتياطية. لن تتكرر إعادة تهيئة الجلسة تلقائيًا.');
        } else if (statusCode === 516) {
          try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'pairing-rejected'); }
          catch (error) { console.error('تعذر حفظ مهلة حماية الاقتران:', error?.message || error); }
          console.error('⛔ واتساب رفض إكمال ربط الجهاز (516). تم الاحتفاظ بملفات الجلسة وإيقاف إعادة المحاولة التلقائية.');
        } else if (statusCode === 429 || statusCode === 403 || isRateLimitError(lastDisconnect?.error)) {
          try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'rate-limited'); }
          catch (error) { console.error('تعذر حفظ مهلة حماية الاقتران:', error?.message || error); }
          console.error('⛔ واتساب أعاد استجابة تقييد/منع مؤقت. تم إيقاف إعادة الاتصال التلقائية حتى لا تتكرر الطلبات؛ راجع حالة الحساب وانتظر تعليمات واتساب الرسمية.');
        } else if (statusCode === 405) {
          try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'connection-rejected'); }
          catch (error) { console.error('تعذر حفظ مهلة حماية الاقتران:', error?.message || error); }
        } else if (statusCode === DisconnectReason.restartRequired) {
          if (restartRequiredReconnects >= 1) {
            try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'repeated-restart-required'); }
            catch (error) { console.error('تعذر حفظ مهلة حماية الاقتران:', error?.message || error); }
            console.error('⛔ تكرر طلب إعادة تشغيل اتصال واتساب؛ أُوقفت المحاولات التلقائية لحماية الرقم.');
          } else {
            restartRequiredReconnects++;
            console.log('🔄 واتساب طلب إعادة تشغيل الاتصال؛ ستتم إعادة المحاولة مرة واحدة.');
            scheduleReconnect(1_000, 'واتساب طلب restartRequired');
          }
        } else if (!state.creds.registered) {
          const remainingMs = await getPairingCooldownRemaining(pairingStateFile).catch(() => PAIRING_COOLDOWN_MS);
          if (remainingMs > 0 || unregisteredReconnects >= 1) {
            try { await extendPairingCooldown(pairingStateFile, PAIRING_COOLDOWN_MS, Date.now(), 'unregistered-disconnect'); }
            catch (error) { console.error('تعذر حفظ مهلة حماية الاقتران:', error?.message || error); }
            console.error('⛔ أُوقفت إعادة الاتصال التلقائية قبل اكتمال ربط الرقم؛ انتظر مهلة الحماية ثم أعد المحاولة يدويًا مرة واحدة.');
          } else {
            unregisteredReconnects++;
            console.log('🔁 تعذر الاتصال قبل طلب الرمز؛ ستتم إعادة محاولة واحدة بعد مهلة قصيرة.');
            scheduleReconnect(RECONNECT_DELAY_MS, 'انقطاع اتصال واتساب قبل اكتمال الربط');
          }
        } else {
          console.log('🔁 ستتم إعادة محاولة الاتصال بعد 30 ثانية...');
          scheduleReconnect(RECONNECT_DELAY_MS, 'انقطاع اتصال واتساب');
        }
      }
    });

    console.log(state.creds.registered
      ? '🔄 جلسة واتساب محفوظة؛ جاري الاتصال...'
      : '⏳ جاري الاتصال بواتساب لطلب رمز الربط...');
  } catch (error) {
    starting = false;
    console.error('❌ تعذر تشغيل البوت:', error?.stack || error);
    throw error;
  }
}

startBot().catch(error => {
  console.error('توقف تشغيل البوت:', error);
  process.exitCode = 1;
});
