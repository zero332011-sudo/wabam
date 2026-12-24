import { sendGamesHtmlApp } from '../games/chess.js';
import { getText } from '../utils/helpers.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import { commandHandler } from './commandHandler.js';
import { filterMessage } from '../system/filter.js';
import { guessMessage } from '../games/guess.js';
import { xoMessage } from '../games/xo.js';
import { spyMessage } from '../games/spy.js';
import { ludoMessage } from '../games/ludo.js';
import { duelMessage } from '../games/duel.js';
import { getDB, getUser, saveDB } from '../database/db.js';
import { rememberOwnerIdentity } from '../utils/permissions.js';
import { animeMessage } from '../commands/anime.js';
import { cacheIncomingMedia } from '../system/media.js';
import { isMuted } from '../system/warnings.js';
import { isBotManager, isDeveloper } from '../utils/permissions.js';
import { redeemInfoCode } from '../system/infoAccess.js';
import { islamicMessage } from '../system/islamic.js';
import { sonIslamicCommand } from '../system/sonIslamicCommands.js';
import { recordGroupMessageProgress } from '../system/rankProgression.js';
import { ranks } from '../config/settings.js';
import { runWithCommandReplyFormatting } from '../../src/bot-message-theme.js';
import { runWithCommandReactions } from '../../src/command-reactions.js';
import { buildSonWelcomeMessage } from '../../src/son-welcome.js';
import { SON_COMMAND_SECTIONS } from '../commands/general.js';
import { captureSonDeveloperMedia } from '../system/sonMissingCommands.js';
import { recordDragonBallMissionProgress } from '../system/dragonBallMissions.js';

// Bounded, process-local failure history; never expose message contents or credentials.
const recentFailures = [];
function recordFailure(error, command) {
  const name = String(error?.name || 'Error').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40);
  const code = String(error?.code || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const cmd = /^\.[\p{L}\p{N}_-]{1,40}$/u.test(command || '') ? command : 'غير محدد';
  recentFailures.unshift({ at: new Date().toISOString(), cmd, name, code });
  recentFailures.length = Math.min(recentFailures.length, 20);
}
async function diagnosticText(command) {
  if (command === '.أخطاء') return recentFailures.length
    ? '📋 آخر أخطاء معالجة الرسائل (منذ التشغيل):\n' + recentFailures.map(x => x.at + ' | ' + x.cmd + ' | ' + x.name + (x.code ? ' / ' + x.code : '')).join('\n')
    : '✅ لا توجد أخطاء مسجلة في معالجة الرسائل منذ التشغيل.';
  const start = process.hrtime.bigint();
  await new Promise(resolve => setImmediate(resolve));
  const ping = Number(process.hrtime.bigint() - start) / 1e6;
  const mem = process.memoryUsage();
  let disk = 'غير متاح';
  try {
    const st = await fs.statfs(path.resolve(process.env.DATA_DIR || '.'));
    const total = Number(st.blocks) * Number(st.bsize);
    const free = Number(st.bavail) * Number(st.bsize);
    disk = ((total - free) / 1073741824).toFixed(2) + ' / ' + (total / 1073741824).toFixed(2) + ' GB (المتاح ' + (free / 1073741824).toFixed(2) + ' GB)';
  } catch {}
  return '📊 حالة عملية واتساب\n⚡ تأخير حلقة الأحداث: ' + ping.toFixed(2) + ' ms (ليس بنج الشبكة)\n🧠 RAM RSS: ' + (mem.rss / 1048576).toFixed(1) + ' MB\n📦 Heap: ' + (mem.heapUsed / 1048576).toFixed(1) + ' MB\n💾 مساحة القرص: ' + disk + '\n⏱️ مدة التشغيل: ' + Math.floor(process.uptime()) + ' ثانية';
}
const installSessions = new Map();
const greetingCooldowns = new Map();
const pendingAuthorityVerifications = new Map();
const phoneDigits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');

function normalizeContactPhone(value) {
  let number = String(value || '').replace(/[٠-٩۰-۹]/g, digit => {
    const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
    return String(arabic >= 0 ? arabic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
  }).replace(/[^+\d]/g, '').replace(/^\+/, '');
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0') && number.length >= 10 && number.length <= 11) number = '20' + number.slice(1);
  return /^\d{8,15}$/.test(number) ? number : '';
}

function readContactCards(message) {
  const cards = [];
  const addCard = (displayName, vcard) => {
    if (typeof vcard !== 'string' || !vcard.trim()) return;
    const unfolded = vcard.replace(/\r?\n[ \t]/g, '');
    const fn = unfolded.match(/(?:^|\n)FN(?:;[^:]*)?:(.*)/i)?.[1]?.trim();
    const phones = [];
    for (const match of unfolded.matchAll(/(?:^|\n)TEL(?:;([^:]*))?:(.*)/gi)) {
      const params = match[1] || '';
      const value = match[2] || '';
      const number = normalizeContactPhone(params.match(/(?:^|;)waid=(\d+)/i)?.[1] || value);
      if (number && !phones.includes(number)) phones.push(number);
    }
    if (phones.length) cards.push({ name: String(fn || displayName || 'جهة اتصال').trim().slice(0, 80), phones });
  };
  if (message?.contactMessage) {
    addCard(message.contactMessage.displayName, message.contactMessage.vcard);
  }
  for (const contact of message?.contactsArrayMessage?.contacts || []) {
    addCard(contact.displayName, contact.vcard);
  }
  return cards.slice(0, 10);
}

async function reportGroupContactCards(sock, jid, message, quoted) {
  const cards = readContactCards(message);
  if (!cards.length) return false;
  const lines = ['📇 معلومات جهات الاتصال المرسلة في المجموعة', ''];
  for (const card of cards) {
    lines.push('👤 الاسم في البطاقة: ' + card.name);
    for (const number of card.phones) {
      let account = null;
      try {
        const matches = await sock.onWhatsApp(number);
        account = Array.isArray(matches) ? matches.find(item => item?.exists && item?.jid) : null;
      } catch (error) {
        console.warn('تعذر فحص جهة الاتصال المرسلة:', error?.message || error);
      }
      if (!account) {
        lines.push('📱 +' + number + ' — ' + (typeof sock.onWhatsApp === 'function' ? 'لم يظهر كحساب واتساب متاح' : 'فحص واتساب غير متاح'));
        continue;
      }
      let pictureAvailable = false;
      for (const candidate of [account.jid, account.lid].filter(Boolean)) {
        try {
          const picture = await sock.profilePictureUrl(candidate, 'image');
          if (picture) { pictureAvailable = true; break; }
        } catch {}
      }
      lines.push(
        '📱 الرقم: +' + number,
        '🟢 حساب واتساب: موجود',
        '👤 الاسم الظاهر: ' + String(account.name || card.name || 'غير متاح').slice(0, 80),
        '🖼️ صورة الحساب: ' + (pictureAvailable ? 'متاحة حسب إعدادات الخصوصية' : 'غير متاحة')
      );
    }
    lines.push('');
  }
  lines.push('ℹ️ تم عرض بيانات البطاقة ومعلومات واتساب المتاحة علنًا فقط.');
  await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted });
  return true;
}


async function resolveSenderJid(sock, jid) {
  if (typeof jid !== 'string' || !jid.endsWith('@lid')) return jid;
  try {
    return await sock.signalRepository?.lidMapping?.getPNForLID?.(jid) || jid;
  } catch (error) {
    console.warn('تعذر تحويل هوية LID إلى رقم الهاتف:', error?.message || error);
    return jid;
  }
}

function greetingReply(value) {
  const normalized = String(value || '').normalize('NFKC').toLocaleLowerCase('ar')
    .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا')
    .replace(/[؟?!،,.؛:ـ]/g, '').replace(/\s+/g, ' ').trim();
  const replies = [
    [/^(السلام عليكم|سلام عليكم|السلام عليكم ورحمه الله وبركاته|السلام عليكم ورحمة الله وبركاته)$/, 'وعليكم السلام ورحمة الله وبركاته 🌿'],
    [/^(صباح الخير|صباح النور)$/, 'صباح النور والسرور، جعل الله يومك خيرًا وبركة ☀️'],
    [/^(مساء الخير|مساء النور)$/, 'مساء النور، أسأل الله أن يجعل مساءك طيبًا 🌙'],
    [/^(مرحبا|مرحباً|اهلا|اهلا وسهلا|اهلين|هلا|يا هلا)$/, 'أهلًا وسهلًا بك 🌸'],
    [/^(جزاك الله خيرا|جزاك الله خير|بارك الله فيك)$/, 'وإياك، بارك الله فيك ونفع بك 🤲'],
    [/^(جمعه مباركه|جمعة مباركة)$/, 'بارك الله فيك، وجعلها جمعة خير ورحمة 🌿']
  ];
  return replies.find(([pattern]) => pattern.test(normalized))?.[1] || null;
}

async function replyToGreeting(sock, m, text, sender) {
  if (!text || text.trim().startsWith('.')) return false;
  const reply = greetingReply(text);
  if (!reply) return false;
  const key = m.key.remoteJid + ':' + String(sender || '');
  const last = greetingCooldowns.get(key) || 0;
  if (Date.now() - last < 10 * 60 * 1000) return true;
  await sock.sendMessage(m.key.remoteJid, { text: reply }, { quoted: m });
  greetingCooldowns.set(key, Date.now());
  if (greetingCooldowns.size > 3000) greetingCooldowns.clear();
  return true;
}

function activityPeriods(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: process.env.TIMEZONE || 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const day = `${values.year}-${values.month}-${values.day}`;
  const utc = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  utc.setUTCDate(utc.getUTCDate() - ((utc.getUTCDay() + 1) % 7));
  return { day, week: utc.toISOString().slice(0, 10) };
}

export async function messageHandler(sock, update) {
  for (const incoming of update.messages || []) {
    let m = incoming;
    const jid = m?.key?.remoteJid;
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
    if (!m.message) continue;

    const text = getText(m);
    // Commands are handled immediately; no artificial response delay.
    const isGroupChat = jid.endsWith('@g.us');
    // WhatsApp marks messages sent from the linked bot account as fromMe.
    // Allow dot-commands from the linked account in private chats and groups; ignore ordinary bot replies
    // to prevent the bot from processing its own messages recursively.
    if (m.key.fromMe && !text.startsWith('.')) continue;

    // No private replies or media processing for non-developers.
    if (!isGroupChat) {
      const sender = m.key.fromMe
        ? await resolveSenderJid(sock, sock.user?.id || sock.user?.lid || '')
        : await resolveSenderJid(sock, m.key.remoteJidAlt || m.key.senderPn || jid);
      if (!sender || !isDeveloper(sender)) continue;
    }
    // Installation is managed from Telegram, not WhatsApp chats.
    if (/^\.تنصيب(?:\s|$)/u.test(text.trim())) continue;

    // Cache media in the background so a slow download cannot delay a caption command.
    cacheIncomingMedia(sock, m).catch(error => {
      console.error('Media cache:', error?.stack || error?.message || error);
    });

    const rawSender = isGroupChat
      ? (m.key.fromMe
          ? (sock.user?.id || sock.user?.lid || m.key.participantPn || m.key.participantAlt || m.key.participant || jid)
          : (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid))
      : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
    const resolvedSender = await resolveSenderJid(sock, rawSender);
    // Private dot commands are developer-only. Group commands are unaffected.
    // For messages sent by the linked account, the chat JID is the recipient.
    if ((jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) && text.trim().startsWith('.')) {
      const privateCommandSender = m.key.fromMe
        ? await resolveSenderJid(sock, sock.user?.id || sock.user?.lid || '')
        : resolvedSender;
      if (!privateCommandSender || !isDeveloper(privateCommandSender)) continue;
    }
    // Private dot commands are restricted to developers; group commands are unchanged.
    if ((jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) && text.trim().startsWith('.')) {
      const privateCommandSender = m.key.fromMe
        ? await resolveSenderJid(sock, sock.user?.id || sock.user?.lid || '')
        : resolvedSender;
      if (!privateCommandSender || !isDeveloper(privateCommandSender)) continue;
    }
    if (['.تست', '.أخطاء'].includes(text.trim())) {
      const sender = m.key.fromMe
        ? await resolveSenderJid(sock, sock.user?.id || sock.user?.lid || '')
        : resolvedSender;
      if (sender && isDeveloper(sender)) {
        await sock.sendMessage(jid, { text: await diagnosticText(text.trim()) }, { quoted: m });
      }
      continue;
    }
    // Save code only on an explicit developer command, never execute it.
    if (text.trim().split(/\s+/).slice(0, 2).join(' ') === '.حفظ كود') {
      const codeSender = m.key.fromMe ? await resolveSenderJid(sock, sock.user?.id || sock.user?.lid || '') : resolvedSender;
      if (!codeSender || !isDeveloper(codeSender)) {
        await sock.sendMessage(jid, { text: '⛔ الأمر للمطورين فقط.' }, { quoted: m });
        continue;
      }
      const ctx = m.message?.extendedTextMessage?.contextInfo;
      const quoted = ctx?.quotedMessage;
      const unwrap = obj => obj?.ephemeralMessage?.message || obj?.viewOnceMessage?.message || obj?.viewOnceMessageV2?.message || obj;
      const q = unwrap(quoted);
      const inline = text.trim().replace(/^\.حفظ\s+كود\s*/, '');
      const code = inline || q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption || '';
      if (!code.trim()) {
        await sock.sendMessage(jid, { text: '📝 رد على رسالة الكود بالأمر .حفظ كود أو اكتب .حفظ كود ثم الكود.' }, { quoted: m });
        continue;
      }
      try {
        const dir = path.resolve('data', 'saved-codes');
        await fs.mkdir(dir, { recursive: true });
        const id = Date.now() + '-' + randomInt(100000, 999999);
        await fs.writeFile(path.join(dir, id + '.txt'), code, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
        await sock.sendMessage(jid, { text: '✅ تم حفظ الكود للمراجعة لاحقًا.\n📁 data/saved-codes/' + id + '.txt' }, { quoted: m });
      } catch (error) {
        console.error('Save code:', error);
        await sock.sendMessage(jid, { text: '❌ تعذر حفظ الكود.' }, { quoted: m });
      }
      continue;
    }
    if (await captureSonDeveloperMedia(sock, m)) continue;
    const lidIdentity = [
      m.key.participantAlt, m.key.participant, m.key.remoteJidAlt,
      m.key.senderLid, m.key.remoteJid
    ].find(value => typeof value === 'string' && value.endsWith('@lid'));
    if (lidIdentity && resolvedSender) {
      const identityUser = getUser(resolvedSender);
      if (identityUser.whatsappId !== lidIdentity) {
        identityUser.whatsappId = lidIdentity;
        const identityDB = getDB();
        identityDB.users[resolvedSender] = identityUser;
        saveDB(identityDB);
      }
    }
    if (resolvedSender && resolvedSender.endsWith('@s.whatsapp.net')) {
      const numberUser = getUser(resolvedSender);
      const phoneNumber = resolvedSender.split('@')[0].split(':')[0];
      if (numberUser.whatsappNumber !== phoneNumber) {
        numberUser.whatsappNumber = phoneNumber;
        const numberDB = getDB();
        numberDB.users[resolvedSender] = numberUser;
        saveDB(numberDB);
      }
    }
    if (isGroupChat) {
      // Keep every command module on the same resolved sender identity (PN/LID).
      m = { ...m, key: { ...m.key, participant: resolvedSender || rawSender, participantPn: resolvedSender || rawSender, senderLid: lidIdentity || m.key.senderLid } };
    } else if (resolvedSender && resolvedSender !== rawSender) {
      m = { ...m, key: { ...m.key, remoteJidAlt: resolvedSender } };
    }
    const isPrivateChat = !jid.endsWith('@g.us') && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
    const installSender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
    const installSenderNumber = phoneDigits(installSender);
    // Allow anyone to start installation from a group, but continue in private
    // so phone numbers and WhatsApp pairing/verification codes are never exposed.
    if (jid.endsWith('@g.us') && ['.تنصيب', '.تنصيب رقم'].includes(text.trim())) {
      const privateJid = await resolveSenderJid(sock, installSender);
      if (!String(privateJid || '').endsWith('@s.whatsapp.net')) {
        await sock.sendMessage(jid, { text: '⚠️ لم أتمكن من فتح محادثتك الخاصة تلقائيًا. افتح الخاص مع SON Bot وأرسل .تنصيب هناك.' }, { quoted: m });
      } else {
        installSessions.set(installSender, { step: 'number' });
        installSessions.set(privateJid, { step: 'number' });
        try {
          await sock.sendMessage(privateJid, { text: '🛠️ بدأت طلب التنصيب من المجموعة. أكمل الخطوات هنا في الخاص فقط؛ رقمك ورمز الربط لن يُرسلا إلى المجموعة.\n\nأرسل رقم واتساب الذي تريد ربطه مع مفتاح الدولة، أرقام فقط.' });
          await sock.sendMessage(jid, { text: '📩 تم إرسال خطوات التنصيب إلى الخاص. أكمل هناك؛ رموز الربط والتأكيد تُرسل لك وحدك لحماية حسابك.' }, { quoted: m });
        } catch (error) {
          await sock.sendMessage(jid, { text: '⚠️ تعذر إرسال رسالة خاصة. افتح الخاص مع SON Bot وأرسل .تنصيب.' }, { quoted: m });
        }
      }
      continue;
    }
    const pendingAuthority = isPrivateChat ? pendingAuthorityVerifications.get(installSenderNumber) : null;
    if (pendingAuthority) {
      if (Date.now() > pendingAuthority.expiresAt) {
        pendingAuthorityVerifications.delete(installSenderNumber);
        if (/^\d{6}$/.test(text.trim())) {
          await sock.sendMessage(jid, { text: '⌛ انتهت صلاحية كود تأكيد الرقم الأساسي. ابدأ .تنصيب من جديد.' }, { quoted: m });
          continue;
        }
      } else if (text.trim() === pendingAuthority.code) {
        pendingAuthorityVerifications.delete(installSenderNumber);
        if (typeof process.send !== 'function') {
          await sock.sendMessage(jid, { text: '⚠️ لا يمكن بدء الربط من هذه النسخة. تواصل مع المطور.' }, { quoted: m });
          continue;
        }
        process.send({
          type: 'install-secondary',
          number: pendingAuthority.botNumber,
          authorityNumber: pendingAuthority.authorityNumber,
          authorityJid: pendingAuthority.authorityJid,
          requesterJid: pendingAuthority.requesterJid
        });
        await sock.sendMessage(jid, { text: '✅ تم تأكيد ملكية الرقم الأساسي. بدأنا الآن ربط رقم البوت الثانوي.' }, { quoted: m });
        continue;
      } else if (/^\d{6}$/.test(text.trim())) {
        await sock.sendMessage(jid, { text: '❌ كود التأكيد غير صحيح. أرسل الكود الذي وصلك على الرقم الأساسي.' }, { quoted: m });
        continue;
      }
    }
    if (isPrivateChat) {
      const state = installSessions.get(installSender);
      if (['.تنصيب', '.تنصيب رقم'].includes(text.trim())) {
        installSessions.set(installSender, { step: 'number' });
        await sock.sendMessage(jid, { text: '🛠️ تنصيب رقم واتساب ثانوي متاح للجميع\n\n📱 أرسل رقم واتساب الذي تريد ربطه مع مفتاح الدولة، أرقام فقط.\nمثال: 201234567890\n\n🔐 أكمل كل خطوات التنصيب في الخاص. إثبات ملكية الرقم الأساسي مطلوب قبل اعتماد الصلاحيات.' }, { quoted: m });
        continue;
      }
      if (state?.step === 'number') {
        const number = text.replace(/\D/g, '');
        if (number.length < 10 || number.length > 15) {
          await sock.sendMessage(jid, { text: '❌ الرقم غير صحيح. أرسله مع مفتاح الدولة، مثل 201234567890.' }, { quoted: m });
          continue;
        }
        installSessions.set(installSender, { step: 'authority-choice', botNumber: number });
        await sock.sendMessage(jid, {
          text: '🔐 قبل ربط الرقم، حدّد هوية صاحب الصلاحيات:\n\n1️⃣ أرسل رقم واتسابك الأساسي. سنرسل إليه كود تأكيد، ولا تُمنح الصلاحيات قبل تأكيده.\n2️⃣ استخدم رقم البوت الذي أدخلته (' + number + ') كرقم أساسي للصلاحيات.\n\nأرسل 1 أو 2.'
        }, { quoted: m });
        continue;
      }
      if (state?.step === 'authority-choice') {
        const choice = text.trim().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
        if (choice === '2' || ['رقم البوت', 'استخدم رقم البوت', 'البوت'].includes(choice)) {
          if (typeof process.send !== 'function') {
            await sock.sendMessage(jid, { text: '⚠️ لا يمكن بدء الربط من هذه النسخة. تواصل مع المطور.' }, { quoted: m });
            continue;
          }
          installSessions.delete(installSender);
          process.send({ type: 'install-secondary', number: state.botNumber, authorityNumber: state.botNumber, authorityJid: sock.user?.id || null, requesterJid: jid });
          await sock.sendMessage(jid, { text: '⏳ تم اختيار رقم البوت كرقم أساسي للصلاحيات. أرسلنا طلب الربط إلى مدير WABAM.' }, { quoted: m });
          continue;
        }
        if (choice === '1' || ['رقمي الأساسي', 'رقم الواتس الأساسي', 'رقمي الاساسي'].includes(choice)) {
          installSessions.set(installSender, { step: 'authority-number', botNumber: state.botNumber });
          await sock.sendMessage(jid, { text: '📱 أرسل رقم واتسابك الأساسي مع مفتاح الدولة، أرقام فقط.\nسنرسل إليه كودًا للتأكد أنك تملكه.' }, { quoted: m });
          continue;
        }
        await sock.sendMessage(jid, { text: '⚠️ اختار 1 لإرسال رقمك الأساسي أو 2 لاستخدام رقم البوت نفسه.' }, { quoted: m });
        continue;
      }
      if (state?.step === 'authority-number') {
        const authorityNumber = text.replace(/\D/g, '');
        if (authorityNumber.length < 10 || authorityNumber.length > 15) {
          await sock.sendMessage(jid, { text: '❌ الرقم غير صحيح. أرسله مع مفتاح الدولة، مثل 201234567890.' }, { quoted: m });
          continue;
        }
        if (typeof process.send !== 'function') {
          await sock.sendMessage(jid, { text: '⚠️ لا يمكن بدء الربط من هذه النسخة. تواصل مع المطور.' }, { quoted: m });
          continue;
        }
        if (authorityNumber === state.botNumber || authorityNumber === phoneDigits(process.env.INSTANCE_NUMBER)) {
          installSessions.delete(installSender);
          process.send({ type: 'install-secondary', number: state.botNumber, authorityNumber, authorityJid: sock.user?.id || null, requesterJid: jid });
          await sock.sendMessage(jid, { text: '✅ الرقم الأساسي هو رقم واتساب مرتبط بالفعل. بدأنا طلب ربط الرقم الثانوي.' }, { quoted: m });
          continue;
        }
        try {
          if (typeof sock.onWhatsApp !== 'function') throw new Error('فحص الأرقام غير متاح.');
          const matches = await sock.onWhatsApp(authorityNumber);
          const account = Array.isArray(matches) ? matches.find(item => item?.exists && item?.jid) : null;
          if (!account) {
            await sock.sendMessage(jid, { text: '❌ الرقم لا يظهر كحساب واتساب. تأكد منه أو اكتب .تنصيب للبدء من جديد.' }, { quoted: m });
            continue;
          }
          const verifiedNumber = phoneDigits(account.jid) || authorityNumber;
          const code = String(randomInt(100000, 1000000));
          pendingAuthorityVerifications.set(verifiedNumber, {
            code,
            botNumber: state.botNumber,
            authorityNumber: verifiedNumber,
            authorityJid: account.jid,
            requesterJid: jid,
            expiresAt: Date.now() + 5 * 60 * 1000
          });
          await sock.sendMessage(account.jid, {
            text: '🔐 كود تأكيد رقم WABAM الأساسي: ' + code + '\n\nأرسل هذا الكود في محادثة WABAM التي طلبت منها ربط الرقم الثانوي. صلاحية الكود 5 دقائق. لا تشاركه مع أي شخص.'
          });
          installSessions.delete(installSender);
          await sock.sendMessage(jid, { text: '📩 أرسلنا كود تأكيد إلى الرقم الأساسي. افتح محادثة واتساب الخاصة بهذا الرقم وأرسل الكود هنا في محادثة WABAM نفسها لإكمال الربط.' }, { quoted: m });
        } catch (error) {
          console.warn('Primary WhatsApp verification failed:', error?.message || error);
          await sock.sendMessage(jid, { text: '❌ تعذر إرسال كود التأكيد إلى الرقم الأساسي. راجع الرقم وحاول مرة أخرى.' }, { quoted: m });
        }
        continue;
      }
    }
    // Capture visible menu labels and replies from the explicitly mentioned public bot.
    let extractionTargetMessage = false;
    if (isGroupChat && !m.key.fromMe) {
      try {
        const { capturePublicBotExtractionMessage, isPublicBotExtractionActive } = await import('../system/publicBotExtraction.js');
        extractionTargetMessage = await capturePublicBotExtractionMessage(sock, m, text, resolvedSender || rawSender);
        if (isPublicBotExtractionActive(jid) && !extractionTargetMessage && (/^\s*\./.test(text) || /^\s*\d+\s*$/.test(text))) {
          await sock.sendMessage(jid, { text: '🔒 الفحص جارٍ في هذه المجموعة؛ تم إيقاف تنفيذ الأوامر والاختيارات حتى ينتهي.' }, { quoted: m });
          continue;
        }
      } catch (error) {
        console.warn('Public bot extraction capture failed:', error?.message || error);
      }
    }
    if (extractionTargetMessage) continue;
    if (text.startsWith('.')) {
      console.log(`[WA COMMAND] received jid=${jid} id=${m.key.id || 'unknown'} command=${text.trim().split(/\s+/)[0]}`);
    }
    try {
      rememberOwnerIdentity(m);
      if (jid.endsWith('@g.us')) {
        const sender = m.key.participant || m.key.participantPn || m.key.participantAlt || m.key.senderPn || jid;
        const senderAliases = [m.key.participant, m.key.participantPn, m.key.participantAlt, m.key.senderPn, m.key.senderLid].filter(Boolean);
        const currentDB = getDB();
        const memberMuted = isMuted(sender, jid, senderAliases);
        const groupMuted = Boolean(currentDB.groups[jid]?.messageMute);
        let groupAdmin = false;
        if (groupMuted) {
          try {
            const meta = await sock.groupMetadata(jid);
            const p = meta.participants.find(x =>
              [x.id, x.lid, x.phoneNumber].filter(Boolean).some(id =>
                senderAliases.includes(id) || id === sender ||
                (phoneDigits(id) && senderAliases.some(alias => phoneDigits(alias) === phoneDigits(id)))
              )
            );
            groupAdmin = Boolean(p && ['admin', 'superadmin'].includes(p.admin));
          } catch (error) { console.error('تعذر التحقق من مشرفي المجموعة أثناء الكتم:', error?.message || error); }
        }
        if (memberMuted || (groupMuted && !groupAdmin && !isBotManager(sender))) {
          try { await sock.sendMessage(jid, { delete: m.key }); }
          catch (error) { console.error('تعذر حذف رسالة مكتومة؛ تأكد أن البوت مشرف:', error?.message || error); }
          continue;
        }
      }
      const privateSender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
      if (!jid.endsWith('@g.us') && text && redeemInfoCode(privateSender, text)) {
        await sock.sendMessage(jid, { text: '✅ تم تفعيل صلاحية أمر .معلومات لك بنجاح!\n🎟️ لديك استخدام واحد فقط، وبعده تنتهي الصلاحية.' }, { quoted: m });
        continue;
      }
      if (!jid.endsWith('@g.us') && !jid.endsWith('@broadcast') && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) {
        const privateDb = getDB();
        privateDb.welcomedPrivateV3 ||= [];
        let sharedDeveloperContact = {};
        try {
          sharedDeveloperContact = JSON.parse(await fs.readFile(path.join(process.env.SHARED_DATA_DIR || path.resolve(process.env.DATA_DIR || '.', '..', 'shared'), 'developer-contact.json'), 'utf8'));
        } catch {}
        const developerContactNumber = sharedDeveloperContact.number || privateDb.developerContactNumber || process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184';
        const developerContactMessage = sharedDeveloperContact.message || privateDb.developerContactMessage || 'نتمنى لك تجربة ممتعة مع SON BOT 🌌';
        if (!privateDb.welcomedPrivateV3.includes(privateSender)) {
          try {
            const displayName = String(m.pushName || 'صديقنا').replace(/[\\r\\n@]/g, ' ').trim().slice(0, 40) || 'صديقنا';
            const commandCount = new Set(SON_COMMAND_SECTIONS.flatMap(section => section.commands)).size;
            const welcomeText = buildSonWelcomeMessage({
              displayName,
              commandCount,
              developerName: process.env.DEVELOPER_NAME || 'SON TEAM',
              developerContactNumber,
              developerContactMessage
            });
            await sock.sendMessage(jid, { text: welcomeText });
            privateDb.welcomedPrivateV3.push(privateSender);
            saveDB(privateDb);
          } catch (error) {
            console.warn('Private welcome could not be sent; continuing command handling:', error?.message || error);
          }
        }
      }
      if (isGroupChat && !m.key.fromMe && (m.message?.contactMessage || m.message?.contactsArrayMessage)) {
        if (await reportGroupContactCards(sock, jid, m.message, m)) continue;
      }
      const db = getDB();
      if (jid.endsWith('@g.us') && !m.key.fromMe) {
        const sender = m.key.participant || jid;
        const xpUser = getUser(sender);
        recordDragonBallMissionProgress(xpUser, 'message');
        if (String(text || '').trim().startsWith('.')) recordDragonBallMissionProgress(xpUser, 'command');
        if (/^\.(?:شطرنج|لودو|اكس اوه|اكس|يوغي|احزر شخصية|الجاسوس)(?:\s|$)/.test(String(text || '').trim())) recordDragonBallMissionProgress(xpUser, 'game');
        const progression = recordGroupMessageProgress(xpUser, { allowAutomaticRank: !isDeveloper(sender) });
        const previousRank = progression.previousRank;
        db.users[sender] = xpUser;
        const stats = db.messageStats[jid] ||= { total: 0, members: {}, daily: {}, weekly: {} };
        stats.daily ||= {}; stats.weekly ||= {};
        stats.total++;
        stats.members[sender] = (stats.members[sender] || 0) + 1;
        const periods = activityPeriods();
        const daily = stats.daily[periods.day] ||= { total: 0, members: {} };
        daily.total++; daily.members[sender] = (daily.members[sender] || 0) + 1;
        const weekly = stats.weekly[periods.week] ||= { total: 0, members: {} };
        weekly.total++; weekly.members[sender] = (weekly.members[sender] || 0) + 1;
        for (const key of Object.keys(stats.daily)) if (key < periods.day) delete stats.daily[key];
        const oldWeeks = Object.keys(stats.weekly).sort();
        while (oldWeeks.length > 3) delete stats.weekly[oldWeeks.shift()];
        if (!db.groups[jid]) db.groups[jid] = { prayerEnabled: false };
        saveDB(db);
        if (!isDeveloper(sender) && Number(xpUser.rank || 1) > previousRank) {
          await sock.sendMessage(jid, {
            text: '🎉 ترقية تلقائية!\n👤 @' + String(sender).split('@')[0].split(':')[0] +
              '\n⬆️ رتبتك الجديدة: ' + (ranks[xpUser.rank] || 'رتبة جديدة') +
              '\n⭐ خبرتك: ' + xpUser.xp + ' XP',
            mentions: [sender]
          });
        }
      }
      if (isGroupChat && text.trim().startsWith('.') && getDB().groups?.[jid]?.commandsLocked && !isDeveloper(resolvedSender || rawSender)) {
        let mayUseCommands = false;
        try {
          const metadata = await sock.groupMetadata(jid);
          const senderIds = [resolvedSender, rawSender, m.key.participant, m.key.participantPn, m.key.participantAlt, m.key.senderPn].filter(Boolean);
          mayUseCommands = (metadata.participants || []).some(participant =>
            [participant.id, participant.lid, participant.phoneNumber].filter(Boolean).some(id =>
              senderIds.includes(id) || (phoneDigits(id) && senderIds.some(candidate => phoneDigits(candidate) === phoneDigits(id)))
            ) && ['admin', 'superadmin'].includes(participant.admin)
          );
        } catch (error) {
          console.warn('تعذر التحقق من مشرف المجموعة أثناء قفل الأوامر:', error?.message || error);
        }
        if (!mayUseCommands) {
          await sock.sendMessage(jid, { text: '🔒 أوامر البوت مقفولة حاليًا للمشرفين فقط.' }, { quoted: m });
          continue;
        }
      }
      if (text && await replyToGreeting(sock, m, text, privateSender)) continue;
      // Handle an active publisher password prompt before other text/numeric flows and filters.
      // Keep command dispatch inside one reaction lifecycle to avoid duplicate reactions
      // when an earlier handler declines a command.
      if (text && await runWithCommandReplyFormatting(() => runWithCommandReactions(sock, m, text, async () => {
        if (await animeMessage(sock, m, text)) return true;
        if (await sonIslamicCommand(sock, m, text)) return true;
        if (await islamicMessage(sock, m, text)) return true;
        return commandHandler(sock, m, text);
      }), text.trim().startsWith('.'))) continue;
      if (await filterMessage(sock, m, text)) continue;
      if (text && ['.لودو كمبيوتر', '.خمن الشخصية'].includes(text.trim())) {
        await sendGamesHtmlApp(sock, m.key.remoteJid, m, text.trim() === '.لودو كمبيوتر' ? 'ludo' : 'guess');
        continue;
      }
      if (text && await ludoMessage(sock, m, text)) continue;
      if (text && await duelMessage(sock, m, text)) continue;
      if (text && await spyMessage(sock, m, text)) continue;
      if (text && await xoMessage(sock, m, text)) continue;
      if (text && await guessMessage(sock, m, text)) continue;
    } catch (error) {
      recordFailure(error, text?.trim?.().split(/\s+/)[0]);
      console.error(`[WA HANDLER ERROR] jid=${jid} id=${m.key.id || 'unknown'} command=${text?.trim?.().split(/\s+/)[0] || 'none'}:`, error?.stack || error);
    }
  }
}
