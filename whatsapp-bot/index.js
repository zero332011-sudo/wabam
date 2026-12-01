import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, useMultiFileAuthState } from '@whiskeysockets/baileys';
import pino from 'pino';
import path from 'node:path';
import fs from 'node:fs/promises';
import 'dotenv/config';
import { messageHandler } from './handlers/messageHandler.js';
import { config } from './config/settings.js';
import { startPrayerSystem } from './system/prayer.js';
import { startCommunityAwards } from './system/communityAwards.js';
import { startBroadcastReceiver } from './system/broadcast.js';

const PAIRING_DELAY_MS = 5_000;
const PAIRING_RETRY_DELAY_MS = 10_000;
const MAX_PAIRING_ATTEMPTS = 3;
const RECONNECT_DELAY_MS = 30_000;

let starting = false;
let prayerStarted = false;
let stopCommunityAwards = null;

function isValidWhatsAppVersion(version) {
  return Array.isArray(version) &&
    version.length === 3 &&
    version.every(value => Number.isSafeInteger(value) && value > 0);
}

async function fetchLiveWhatsAppVersion() {
  const response = await fetch('https://web.whatsapp.com/sw.js', {
    headers: {
      'sec-fetch-site': 'none',
      'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    },
    signal: AbortSignal.timeout(15_000)
  });
  if (!response.ok) throw new Error(`WhatsApp Web sw.js returned HTTP ${response.status}`);

  const script = await response.text();
  const patterns = [
    /c\\s*l\\s*i\\s*e\\s*n\\s*t\\s*_?\\s*r\\s*e\\s*v\\s*i\\s*s\\s*i\\s*o\\s*n\\s*["'\\s]*[:=]\\s*["']?(\\d+)/i,
    /clientRevision["'\\s]*[:=]\\s*["']?(\\d+)/i,
    /["']client_revision["']\\s*,\\s*(\\d+)/i
  ];
  let revision = null;
  for (const pattern of patterns) {
    const match = script.match(pattern);
    if (match?.[1]) {
      revision = Number(match[1]);
      break;
    }
  }
  if (!Number.isSafeInteger(revision) || revision <= 0) {
    throw new Error('لم يتم العثور على client_revision صالح داخل WhatsApp Web sw.js');
  }

  return [2, 3000, revision];
}

async function resolveWhatsAppVersion() {
  // Prefer WhatsApp's live revision. The maintained Baileys manifest can lag
  // behind Meta's current revision and may lead to HTTP 405 during pairing.
  try {
    const version = await fetchLiveWhatsAppVersion();
    return { version, source: 'whatsapp-web-live' };
  } catch (error) {
    console.warn('⚠️ تعذر جلب إصدار WhatsApp Web المباشر:', error?.message || error);
  }

  // Only accept a maintained version when Baileys explicitly marks it latest.
  // Never silently pass its stale bundled fallback into the pairing handshake.
  try {
    const result = await fetchLatestBaileysVersion();
    if (result?.isLatest && isValidWhatsAppVersion(result.version)) {
      return { version: result.version, source: 'baileys-maintained-confirmed' };
    }
    throw new Error(result?.error?.message || 'إصدار Baileys الاحتياطي غير مؤكد أو قديم');
  } catch (error) {
    console.warn('⚠️ لا يوجد إصدار واتساب موثوق حاليًا:', error?.message || error);
  }

  return null;
}

async function startBot({ preferLiveVersion = false } = {}) {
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
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    // Prefer the version maintained by Baileys. If it cannot confirm a
    // current version, fall back to Baileys' own WhatsApp Web version helper.
    const resolvedVersion = await resolveWhatsAppVersion();
    if (!resolvedVersion?.version) {
      starting = false;
      console.error('⛔ لم يتم إنشاء اتصال برقم واتساب لأن إصدار Web غير مؤكد؛ ستتم إعادة المحاولة بعد 30 ثانية.');
      setTimeout(() => startBot().catch(error => console.error('إعادة محاولة جلب إصدار واتساب:', error?.message || error)), RECONNECT_DELAY_MS);
      return;
    }
    const waVersion = resolvedVersion.version;
    const versionSource = resolvedVersion.source;
    console.log(waVersion
      ? `🌐 إصدار واتساب المستخدم: ${waVersion.join('.')} | المصدر: ${versionSource}`
      : '⚠️ لم يتأكد أي مصدر من إصدار حديث؛ سيتم استخدام الإصدار الافتراضي المضمّن في Baileys.');

    const sock = makeWASocket({
      ...(waVersion ? { version: waVersion } : {}),
      auth: state,
      logger: pino({ level: 'warn' }),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 30_000
    });

    // Add the developer contact footer to every outgoing message from secondary numbers.
    if (process.env.BOT_ROLE === 'relay') {
      const originalSendMessage = sock.sendMessage.bind(sock);
      sock.sendMessage = (jid, content, options) => {
        const contact = process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184';
        const footer = `\n\n━━━━━━━━━━━━━━━━\n👨‍💻 للتواصل مع المطور لربط حسابك بالبوت: ${contact}`;
        if (content && typeof content === 'object') {
          const next = { ...content };
          if (typeof next.text === 'string' && !next.text.includes('للتواصل مع المطور لربط حسابك بالبوت:')) next.text += footer;
          if (typeof next.caption === 'string' && !next.caption.includes('للتواصل مع المطور لربط حسابك بالبوت:')) next.caption += footer;
          content = next;
        }
        return originalSendMessage(jid, content, options);
      };
    }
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

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('messages.upsert', update => {
      messageHandler(sock, update).catch(error => {
        console.error('خطأ في معالجة الرسالة:', error?.stack || error);
      });
    });

    // ترحيب موسّع: صورة العضو الجديد + منشن جماعي لكل أعضاء المجموعة.
    sock.ev.on('group-participants.update', async update => {
      if (!['add', 'invite'].includes(update.action)) return;
      const groupJid = update.id;
      const newcomers = (update.participants || []).filter(id => typeof id === 'string' && id);
      if (!groupJid?.endsWith('@g.us') || newcomers.length === 0) return;
      try {
        const metadata = await sock.groupMetadata(groupJid);
        const mentions = [...new Set([
          ...metadata.participants.map(member => member.id || member.lid).filter(Boolean),
          ...newcomers
        ])];
        const newcomerTags = newcomers.map(id => '@' + String(id).split('@')[0].split(':')[0]);
        const everyoneTags = mentions.map(id => '@' + String(id).split('@')[0].split(':')[0]);
        const caption = [
          '🌌═══════════════════════',
          '          ✨ WABAM ✨',
          '      🎉 عضو جديد في العائلة 🎉',
          '═══════════════════════',
          '',
          '🌸 أهلاً وسهلاً ونورتوا المجموعة!',
          '👤 العضو الجديد: ' + newcomerTags.join('، '),
          '',
          '📢 ' + everyoneTags.join(' '),
          '💬 رحّبوا بالعضو الجديد وخلّوه يحس إنه وسط عيلته ❤️',
          '🍥 نتمنى لك وقتًا ممتعًا ومشاركة جميلة مع WABAM!',
          '',
          '🌌═══════════════════════'
        ].join('\n');
        let profilePicture = null;
        try {
          profilePicture = await sock.profilePictureUrl(newcomers[0], 'image');
        } catch {
          // قد تمنع إعدادات الخصوصية عرض صورة الملف الشخصي.
        }
        if (profilePicture) {
          await sock.sendMessage(groupJid, {
            image: { url: profilePicture },
            caption,
            mentions
          });
        } else {
          await sock.sendMessage(groupJid, { text: caption, mentions });
        }
      } catch (error) {
        console.error('Group welcome:', groupJid, error?.message || error);
      }
    });

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      console.log('حالة اتصال واتساب:', connection || (qr ? 'QR/جاهز لطلب الرمز' : 'تحديث'));
      if ((connection === 'connecting' || qr) && !state.creds.registered) {
        requestPairingCode().catch(error => console.error('Pairing code:', error?.message || error));
      }

      if (connection === 'open') {
        starting = false;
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
          console.error('⚠️ خطأ 405: ستتم إعادة المحاولة بمصدر إصدار بديل، مع الاحتفاظ بملفات الجلسة.');
        }
        if (statusCode === DisconnectReason.loggedOut) {
          try {
            await fs.rm(authDir, { recursive: true, force: true });
            console.error('❌ تم تسجيل الخروج من واتساب؛ حُذفت ملفات جلسة هذا الرقم فقط. أعد ربطه من لوحة تليجرام للحصول على رمز جديد.');
          } catch (error) {
            console.error('❌ تم تسجيل الخروج، لكن تعذر حذف ملفات الجلسة:', error?.message || error);
          }
        } else {
          console.log('🔁 ستتم إعادة محاولة الاتصال بعد 30 ثانية مع إعادة جلب إصدار واتساب المباشر...');
          setTimeout(() => {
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
