import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, useMultiFileAuthState } from 'baileys';
import pino from 'pino';
import path from 'node:path';
import fs from 'node:fs/promises';
import 'dotenv/config';
import { messageHandler } from './handlers/messageHandler.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from './config/settings.js';
import { startPrayerSystem } from './system/prayer.js';
import { startCommunityAwards } from './system/communityAwards.js';
import { startBroadcastReceiver } from './system/broadcast.js';
import { trackBotMessages } from './system/messageTracker.js';

const PAIRING_DELAY_MS = 5_000;
const PAIRING_RETRY_DELAY_MS = 10_000;
const MAX_PAIRING_ATTEMPTS = 3;
const RECONNECT_DELAY_MS = 30_000;

const sendContext = new AsyncLocalStorage();

let starting = false;
let prayerStarted = false;
let stopCommunityAwards = null;

async function startBot() {
  if (starting) return;
  starting = true;

  try {
    const phoneNumber = String(config.pairingNumber || '').replace(/\D/g, '');
    if (!phoneNumber || phoneNumber.length < 10) {
      throw new Error('رقم الربط غير مضبوط. أضف PAIRING_NUMBER في متغيرات الاستضافة بصيغة دولية وأرقام فقط.');
    }

    const dataRoot = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || '.';
    const instanceNumber = String(process.env.INSTANCE_NUMBER || phoneNumber).replace(/\D/g, '');
    const authDir = path.join(dataRoot, 'instances', instanceNumber, 'auth_info_baileys');
    const authBackupDir = `${authDir}.backup-before-baileys7`;
    await fs.mkdir(path.dirname(authDir), { recursive: true });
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
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    // Resolve the current WhatsApp Web version through Baileys 7's
    // maintained version endpoint. If it is temporarily unavailable, let
    // Baileys use its bundled default instead of blocking startup.
    let waVersion;
    let versionSource = 'baileys-bundled-default';
    try {
      const latest = await fetchLatestBaileysVersion();
      if (Array.isArray(latest?.version) && latest.version.length === 3 &&
          latest.version.every(value => Number.isSafeInteger(value) && value > 0)) {
        waVersion = latest.version;
        versionSource = 'baileys-latest-version';
        console.log(`🌐 إصدار WhatsApp Web: ${waVersion.join('.')} | المصدر: Baileys`);
      } else {
        console.warn('⚠️ إصدار WhatsApp Web الذي أعاده Baileys غير صالح؛ سيتم استخدام الإصدار المضمّن.');
      }
    } catch (error) {
      console.warn('⚠️ تعذر جلب إصدار WhatsApp Web من Baileys؛ سيتم استخدام الإصدار المضمّن:', error?.message || error);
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

    // Replies triggered by incoming messages are sent immediately.
    // Background/automatic messages remain serialized with a 5.5s minimum gap.
    const MIN_SEND_GAP_MS = 5_500;
    const originalSendMessage = sock.sendMessage.bind(sock);
    let sendQueue = Promise.resolve();
    let lastSendAt = 0;

    const prepareOutgoingContent = (content) => {
      if (process.env.BOT_ROLE !== 'relay' || !content || typeof content !== 'object') return content;
      const contact = process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184';
      const footer = `\n\n━━━━━━━━━━━━━━━━\n👨‍💻 للتواصل مع المطور لربط حسابك بالبوت: ${contact}`;
      const next = { ...content };
      if (typeof next.text === 'string' && !next.text.includes('للتواصل مع المطور لربط حسابك بالبوت:')) next.text += footer;
      if (typeof next.caption === 'string' && !next.caption.includes('للتواصل مع المطور لربط حسابك بالبوت:')) next.caption += footer;
      return next;
    };

    sock.sendMessage = (jid, content, options) => {
      const outgoingContent = prepareOutgoingContent(content);

      // Only replies in the current incoming-message task bypass the queue.
      if (sendContext.getStore()?.immediateReplies) {
        return originalSendMessage(jid, outgoingContent, options);
      }

      const task = sendQueue.then(async () => {
        const waitMs = Math.max(0, MIN_SEND_GAP_MS - (Date.now() - lastSendAt));
        if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
        try {
          const result = await originalSendMessage(jid, outgoingContent, options);
          lastSendAt = Date.now();
          return result;
        } catch (error) {
          lastSendAt = Date.now();
          throw error;
        }
      });
      sendQueue = task.catch(() => {});
      return task;
    };
    trackBotMessages(sock);
    startBroadcastReceiver(sock, {
      dataDir: process.env.DATA_DIR || '.',
      instanceNumber,
      contactNumber: process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184'
    });

    let pairingCodeRequested = false;
    let pairingInProgress = false;
    let pairingAttempts = 0;
    let socketClosed = false;

    const requestPairingCode = async () => {
      if (socketClosed || state.creds.registered || pairingCodeRequested || pairingInProgress) return;
      if (pairingAttempts >= MAX_PAIRING_ATTEMPTS) {
        console.error('❌ لم ينجح طلب رمز الربط بعد عدة محاولات. أعد تشغيل الخدمة بعد التأكد من الرقم والاتصال.');
        return;
      }
      pairingInProgress = true;
      pairingAttempts++;
      try {
        console.log(`📲 محاولة طلب رمز الربط ${pairingAttempts}/${MAX_PAIRING_ATTEMPTS}...`);
        console.log('📞 رقم واتساب: +' + phoneNumber);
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
        if (!socketClosed && !state.creds.registered && pairingAttempts < MAX_PAIRING_ATTEMPTS) {
          setTimeout(() => requestPairingCode().catch(err => console.error('Pairing retry:', err?.message || err)), PAIRING_RETRY_DELAY_MS);
        }
      } finally {
        pairingInProgress = false;
      }
    };

    process.on('message', async message => {
      if (!message || typeof message !== 'object') return;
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
    });

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('messages.upsert', update => {
      const batch = update.messages || [];
      const receivedCount = batch.filter(message =>
        !message?.key?.fromMe && message?.key?.remoteJid !== 'status@broadcast'
      ).length;
      const incomingCount = batch.filter(message =>
        message?.message && !message?.key?.fromMe && message?.key?.remoteJid !== 'status@broadcast'
      ).length;
      const selfCount = batch.filter(message => message?.key?.fromMe).length;
      const commandCandidates = batch.filter(message => {
        if (!message?.message || message?.key?.fromMe || message?.key?.remoteJid === 'status@broadcast') return false;
        const body = message.message?.conversation ||
          message.message?.extendedTextMessage?.text ||
          message.message?.imageMessage?.caption ||
          message.message?.videoMessage?.caption ||
          message.message?.documentMessage?.caption || '';
        return String(body).trim().startsWith('.');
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
      sendContext.run({ immediateReplies: true }, () => messageHandler(sock, update)).catch(error => {
        console.error('خطأ في معالجة الرسالة:', error?.stack || error);
      });
    });

    // On group join, collect the member's nickname and profile photo before sending the two community links privately.
    sock.ev.on('group-participants.update', async update => {
      if (process.env.BOT_ROLE === 'relay') return;
      if (!['add', 'invite'].includes(update.action)) return;
      const groupJid = update.id;
      const newcomers = [...new Set((update.participants || []).filter(id => typeof id === 'string' && id))];
      if (!groupJid?.endsWith('@g.us') || newcomers.length === 0) return;
      try {
        const { getDB, saveDB } = await import('./database/db.js');
        const db = getDB();
        const isReceptionGroup = db.communityGroups?.welcome?.id === groupJid;
        const isPrimaryGroup = db.communityGroups?.primary?.id === groupJid;
        if (!isReceptionGroup && !isPrimaryGroup) return;
        if (db.groups?.[groupJid]?.welcomeEnabled === false) return;

        let groupName = isPrimaryGroup ? 'الجروب الأساسي' : 'جروب الاستقبال';
        let groupMetadata = null;
        try {
          groupMetadata = await sock.groupMetadata(groupJid);
          groupName = groupMetadata.subject || groupName;
        } catch {}
        db.welcomeProfiles ||= {};

        const numberKey = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        const findSavedProfile = ids => {
          for (const id of ids) {
            if (id && db.users?.[id]?.nickname) return db.users[id];
          }
          const wanted = new Set(ids.map(numberKey).filter(Boolean));
          return Object.entries(db.users || {}).find(([id, user]) =>
            wanted.has(numberKey(id)) && user?.nickname
          )?.[1];
        };

        for (const newcomer of newcomers) {
          let resolvedNewcomer = newcomer;
          if (String(newcomer).endsWith('@lid')) {
            try { resolvedNewcomer = await sock.signalRepository?.lidMapping?.getPNForLID?.(newcomer) || newcomer; } catch {}
          }
          const aliases = [...new Set([newcomer, resolvedNewcomer].filter(Boolean))];
          const mentionJid = resolvedNewcomer || newcomer;
          const savedProfile = findSavedProfile(aliases);

          if (isPrimaryGroup) {
            const mentionTag = '@' + String(mentionJid).split('@')[0].split(':')[0];
            try {
              if (savedProfile?.profilePhotoPath) {
                const photo = await fs.readFile(savedProfile.profilePhotoPath);
                await sock.sendMessage(groupJid, {
                  image: photo,
                  caption: [
                    '╔══════════════════════════════╗',
                    '        🌌  W A B A M  🌌',
                    '╚══════════════════════════════╝',
                    '',
                    '✨ يـا أهـلـاً وسـهـلاً بـك فـي عـائـلـتـنـا ✨',
                    '',
                    '👑 اللقب: ' + (savedProfile.nickname || 'عضو جديد'),
                    '🎉 نورت الجروب الأساسي يا ' + mentionTag,
                    '',
                    '💫 وجودك زاد عائلة WABAM نورًا!',
                    '╰━━━━━━━━━━━━━━━━━━━━╯'
                  ].join('\n'),
                  mentions: [mentionJid]
                });
              } else {
                await sock.sendMessage(groupJid, {
                  text: [
                    '╔══════════════════════════════╗',
                    '        🌌  W A B A M  🌌',
                    '╚══════════════════════════════╝',
                    '',
                    '✨ نورت الجروب الأساسي يا ' + (savedProfile?.nickname || 'عضونا الجديد'),
                    mentionTag,
                    '💫 سعداء بانضمامك لعائلة WABAM!'
                  ].join('\n'),
                  mentions: [mentionJid]
                });
              }

              const participants = groupMetadata?.participants || [];
              const everyone = [...new Set(participants.map(member =>
                member.phoneNumber || member.id || member.lid
              ).filter(Boolean).map(value => {
                const valueText = String(value);
                return valueText.includes('@') ? valueText : valueText + '@s.whatsapp.net';
              }).concat([mentionJid]))];
              const allText = everyone.map(member =>
                '@' + String(member).split('@')[0].split(':')[0]
              ).join(' ');
              await sock.sendMessage(groupJid, {
                text: '🌟 ═══ عائلة WABAM ترحب بك! ═══\n🎊 يا أعضاء، استقبلوا عضوكم الجديد بأجمل ترحيب!\n' + allText,
                mentions: everyone
              });
            } catch (error) {
              console.warn('Primary group welcome:', error?.stack || error?.message || error);
            }
            continue;
          }

          // Reception group only collects nickname and profile photo.
          if (savedProfile?.nickname && savedProfile?.profilePhotoPath) {
            await sock.sendMessage(groupJid, {
              text: '🌌 أهلاً بعودتك يا ' + savedProfile.nickname + ' @' + String(mentionJid).split('@')[0].split(':')[0] + '! بياناتك محفوظة، ورابط الجروب الأساسي موجود في رسالة الخاص.',
              mentions: [mentionJid]
            });
            continue;
          }

          const pendingProfile = {
            step: 'nickname',
            groupJid,
            groupName,
            aliases,
            joinedAt: Date.now()
          };
          for (const alias of aliases) db.welcomeProfiles[alias] = pendingProfile;
          await sock.sendMessage(groupJid, {
            text: [
              '╔══════════════════════════════╗',
              '       🌌  W A B A M  🌌',
              '╚══════════════════════════════╝',
              '',
              '🎉 أهلاً وسهلاً بك في بوابة WABAM!',
              '👤 العضو: @' + String(newcomer).split('@')[0].split(':')[0],
              '',
              '🏷️ الخطوة الأولى: أرسل لقبك في رسالة منفصلة.',
              '🖼️ الخطوة الثانية: أرسل صورتك الشخصية كصورة.',
              '',
              '💌 بعد استلام اللقب والصورة، سنرسل لك رابط الجروب الأساسي على الخاص.',
              '✨ نتمنى لك إقامة ممتعة بين عائلة WABAM.'
            ].join('\n'),
            mentions: [newcomer]
          });
        }
        saveDB(db);
      } catch (error) {
        console.error('Group welcome onboarding:', groupJid, error?.stack || error?.message || error);
      }
    });

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      console.log('حالة اتصال واتساب:', connection || (qr ? 'QR/جاهز لطلب الرمز' : 'تحديث'));
      if ((connection === 'connecting' || qr) && !state.creds.registered) {
        requestPairingCode().catch(error => console.error('Pairing code:', error?.message || error));
      }

      if (connection === 'open') {
        starting = false;
        try { await fs.unlink(`${authDir}.relink-attempted`); } catch {}
        console.log('✅ تم الاتصال بواتساب بنجاح');
        if (process.env.BOT_ROLE !== 'relay' && !prayerStarted) {
          prayerStarted = true;
          startPrayerSystem(sock);
        }
        if (process.env.BOT_ROLE !== 'relay' && !stopCommunityAwards) stopCommunityAwards = startCommunityAwards(sock);
      }

      if (connection === 'close') {
        socketClosed = true;
        starting = false;
        prayerStarted = false;
        if (stopCommunityAwards) {
          stopCommunityAwards();
          stopCommunityAwards = null;
        }
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        console.error('⚠️ اتصال واتساب اتقفل:', {
          statusCode,
          versionSource,
          message: lastDisconnect?.error?.message || 'لا توجد تفاصيل إضافية'
        });
        if (statusCode === 405) {
          console.error('⚠️ خطأ 405: ستتم إعادة المحاولة بعد فحص إصدار WhatsApp Web من Baileys مجددًا، مع الاحتفاظ بملفات الجلسة.');
        }
        if (statusCode === DisconnectReason.loggedOut) {
          // Preserve the rejected credentials as a backup, then allow one fresh
          // official pairing attempt. A marker prevents repeated reset loops.
          const relinkMarker = `${authDir}.relink-attempted`;
          let relinkAlreadyAttempted = false;
          try {
            await fs.access(relinkMarker);
            relinkAlreadyAttempted = true;
          } catch {}

          if (!relinkAlreadyAttempted) {
            const backupDir = `${authDir}.rejected-${Date.now()}`;
            try {
              await fs.writeFile(relinkMarker, new Date().toISOString(), 'utf8');
              await fs.rename(authDir, backupDir);
              await fs.mkdir(authDir, { recursive: true });
              console.warn('🔐 تم حفظ الجلسة المرفوضة في نسخة احتياطية، وسيتم تجهيز جلسة جديدة لطلب رمز ربط رسمي مرة واحدة.');
              setTimeout(() => {
                starting = false;
                startBot().catch(error => {
                  starting = false;
                  console.error('فشل بدء الربط الجديد:', error?.stack || error);
                });
              }, 1_500);
              return;
            } catch (error) {
              console.error('❌ تعذر تجهيز جلسة ربط جديدة؛ لم يتم حذف النسخة القديمة:', error?.message || error);
            }
          }

          console.error('⛔ واتساب رفض الجلسة (401). تم الاحتفاظ بنسختها الاحتياطية. لن تتكرر إعادة تهيئة الجلسة تلقائيًا.');
        } else if (statusCode === 516) {
          console.error('⛔ واتساب رفض إكمال ربط الجهاز (516). تم الاحتفاظ بملفات الجلسة وإيقاف إعادة المحاولة التلقائية.');
        } else if (statusCode === DisconnectReason.restartRequired) {
          console.log('🔄 واتساب طلب إعادة تشغيل الاتصال بعد الربط؛ ستتم إعادة المحاولة الآن.');
          setTimeout(() => {
            starting = false;
            startBot().catch(error => {
              starting = false;
              console.error('فشل إعادة الاتصال:', error?.stack || error);
            });
          }, 1_000);
        } else {
          console.log('🔁 ستتم إعادة محاولة الاتصال بعد 30 ثانية...');
          setTimeout(() => {
            starting = false;
            startBot().catch(error => {
              starting = false;
              console.error('فشل إعادة الاتصال:', error?.stack || error);
            });
          }, RECONNECT_DELAY_MS);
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
