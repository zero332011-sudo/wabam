import { getText } from '../utils/helpers.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomInt } from 'node:crypto';
import { commandHandler } from './commandHandler.js';
import { filterMessage } from '../system/filter.js';
import { guessMessage } from '../games/guess.js';
import { xoMessage } from '../games/xo.js';
import { spyMessage } from '../games/spy.js';
import { chessMessage } from '../games/chess.js';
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
import { consumeInstallCode } from '../system/installAccess.js';

const installSessions = new Map();
const pendingAuthorityVerifications = new Map();
const phoneDigits = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');

function normalizeContactPhone(value) {
  let number = String(value || '').replace(/[٠-٩۰-۹]/g, digit => {
    const arabic = '٠١٢٣٤٥٦٧٨٩'.indexOf(digit);
    return String(arabic >= 0 ? arabic : '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit));
  }).replace(/[^+\\d]/g, '').replace(/^\\+/, '');
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0') && number.length >= 10 && number.length <= 11) number = '20' + number.slice(1);
  return /^\\d{8,15}$/.test(number) ? number : '';
}

function readContactCards(message) {
  const cards = [];
  const addCard = (displayName, vcard) => {
    if (typeof vcard !== 'string' || !vcard.trim()) return;
    const unfolded = vcard.replace(/\\r?\\n[ \\t]/g, '');
    const fn = unfolded.match(/(?:^|\\n)FN(?:;[^:]*)?:(.*)/i)?.[1]?.trim();
    const phones = [];
    for (const match of unfolded.matchAll(/(?:^|\\n)TEL(?:;([^:]*) )?:(.*)/gi)) {
      const params = match[1] || '';
      const value = match[2] || '';
      const waid = params.match(/(?:^|;)waid=(\\d+)/i)?.[1];
      const number = normalizeContactPhone(waid || value);
      if (number && !phones.includes(number)) phones.push(number);
    }
    // Some vCards place TEL parameters directly adjacent to the colon.
    if (!phones.length) {
      for (const match of unfolded.matchAll(/(?:^|\\n)TEL(?:;([^:]*))?:(.*)/gi)) {
        const params = match[1] || '';
        const value = match[2] || '';
        const number = normalizeContactPhone(params.match(/(?:^|;)waid=(\\d+)/i)?.[1] || value);
        if (number && !phones.includes(number)) phones.push(number);
      }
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
  await sock.sendMessage(jid, { text: lines.join('\\n') }, { quoted });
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
    const isGroupChat = jid.endsWith('@g.us');
    // WhatsApp marks messages sent from the linked bot account as fromMe.
    // Allow only dot-commands from that account in groups; ignore ordinary bot replies
    // to prevent the bot from processing its own messages recursively.
    if (m.key.fromMe && !(isGroupChat && text.startsWith('.'))) continue;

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
    {
      const onboardingSender = isGroupChat
        ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid)
        : (resolvedSender || rawSender || jid);
      const onboardingDB = getDB();
      const senderNumber = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
      const pending = onboardingDB.welcomeProfiles?.[onboardingSender] ||
        Object.entries(onboardingDB.welcomeProfiles || {}).find(([id]) =>
          senderNumber(id) && senderNumber(id) === senderNumber(onboardingSender)
        )?.[1];
      if (pending) {
        const aliases = pending.aliases || [onboardingSender];
        const isConfirm = /^\.تم(?:\s|$)/.test(text.trim());
        const confirmNickname = isConfirm ? text.trim().slice('.تم'.length).trim() : '';
        let changed = false;

        if (m.message?.imageMessage) {
          await cacheIncomingMedia(sock, m);
          const mediaKey = String(jid) + ':' + String(m.key.id);
          const cachedPhoto = onboardingDB.mediaCache?.[mediaKey];
          if (!cachedPhoto?.filePath) {
            await sock.sendMessage(jid, { text: '⚠️ مقدرتش أحفظ الصورة. ابعتها مرة تانية كصورة عادية.', mentions: [onboardingSender] });
            continue;
          }
          const profileDir = path.resolve(process.env.DATA_DIR || '.', 'welcome-profiles');
          await fs.mkdir(profileDir, { recursive: true });
          const photoExt = path.extname(cachedPhoto.filePath) || '.jpg';
          const photoName = createHash('sha256').update(String(onboardingSender)).digest('hex') + '-pending' + photoExt;
          pending.photoPath = path.join(profileDir, photoName);
          await fs.copyFile(cachedPhoto.filePath, pending.photoPath);
          pending.photoReadyAt = Date.now();
          changed = true;
        }

        if (!isConfirm && ['ابدأ', 'ابدا', 'start'].includes(text.trim().toLocaleLowerCase('ar'))) {
          const phone = pending.phoneNumber || senderNumber(onboardingSender);
          await sock.sendMessage(jid, { text: [
            '🌌 WABAM — استمارة تسجيل اللقب',
            '🔢 رقم العضو: ' + phone,
            '',
            '🏷️ أرسل لقبك في رسالة منفصلة.',
            '🖼️ الصورة اختيارية.',
            'ثم اكتب .تم لتأكيد اللقب.',
            'لن تتم إزالتك من جروب الاستقبال قبل دخولك الجروب الأساسي.'
          ].join('\n') });
          continue;
        }

        if (confirmNickname) {
          pending.nickname = confirmNickname.slice(0, 40);
          changed = true;
        } else if (!isConfirm && text && !text.trim().startsWith('.') && !m.message?.imageMessage) {
          const nickname = text.trim().slice(0, 40);
          if (nickname.length < 2) {
            await sock.sendMessage(jid, { text: '🏷️ اكتب لقبًا من حرفين على الأقل.', mentions: [onboardingSender] });
            continue;
          }
          pending.nickname = nickname;
          changed = true;
        }

        if (changed) {
          pending.step = 'collect';
          for (const alias of aliases) onboardingDB.welcomeProfiles[alias] = pending;
          saveDB(onboardingDB);
        }

        if (isConfirm) {
          const nickname = String(confirmNickname || pending.nickname || '').trim();
          const user = getUser(onboardingSender);
          const photoPath = pending.photoPath || user.profilePhotoPath;
          let photoExists = false;
          if (photoPath) { try { await fs.access(photoPath); photoExists = true; } catch {} }
          if (nickname.length < 2) {
            const phone = pending.phoneNumber || senderNumber(onboardingSender);
            const formAgain = [
              '╔══════════════════════════════╗','          🌌 WABAM 🌌','╚══════════════════════════════╝','',
              '📋 استمارة تسجيل اللقب — غير مكتملة','🔢 رقم العضو: ' + phone,'',
              '⚠️ لم يصل لقبك حتى الآن.','🏷️ اكتب اللقب في رسالة منفصلة، ثم اكتب .تم.',
              '🖼️ الصورة اختيارية.','لن يتم إخراجك من جروب الاستقبال قبل دخولك الجروب الأساسي.'
            ].join('\n');
            await sock.sendMessage(jid, { text: formAgain });
            continue;
          }

          let finalPhotoPath = user.profilePhotoPath || (photoExists ? photoPath : '');
          if (pending.photoPath) {
            const profileDir = path.resolve(process.env.DATA_DIR || '.', 'welcome-profiles');
            await fs.mkdir(profileDir, { recursive: true });
            const ext = path.extname(pending.photoPath) || '.jpg';
            const fileName = createHash('sha256').update(String(onboardingSender)).digest('hex') + ext;
            finalPhotoPath = path.join(profileDir, fileName);
            await fs.copyFile(pending.photoPath, finalPhotoPath);
            if (pending.photoPath !== finalPhotoPath) await fs.unlink(pending.photoPath).catch(() => {});
          }

          const normalizeNickname = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ar')
            .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
          const normalizedNickname = normalizeNickname(nickname);
          const duplicate = Object.entries(onboardingDB.users || {}).find(([id, other]) =>
            id !== onboardingSender && String(other?.nickname || '').trim() &&
            normalizeNickname(other.nickname) === normalizedNickname
          );
          if (duplicate) {
            await sock.sendMessage(jid, {
              text: '⛔ اللقب ده مستخدم بالفعل. اختار لقبًا مختلفًا ثم اكتب .تم.',
              mentions: [onboardingSender]
            });
            continue;
          }
          user.nickname = nickname;
          if (finalPhotoPath) user.profilePhotoPath = finalPhotoPath;
          user.profilePhotoSubmittedAt = Date.now();
          user.welcomeGroupId = pending.groupJid || jid;
          const primaryGroupId = onboardingDB.communityGroups?.primary?.id;
          const completedInPrimary = Boolean(primaryGroupId && (pending.groupJid || jid) === primaryGroupId);
          user.onboardingStatus = completedInPrimary ? 'registered' : 'awaiting-primary';
          if (completedInPrimary) user.onboardingRegisteredAt = Date.now();
          onboardingDB.users[onboardingSender] = user;
          for (const alias of aliases) delete onboardingDB.welcomeProfiles[alias];
          saveDB(onboardingDB);

          const primary = onboardingDB.communityGroups?.primary;
          const groupLink = !completedInPrimary && primary?.link
            ? '\n🔗 رابط الجروب الأساسي: ' + primary.link
            : '';
          await sock.sendMessage(isGroupChat ? jid : (pending.groupJid || jid), {
            text: completedInPrimary
              ? '🎉 تم تأكيد لقبك وتسجيلك في الجروب الأساسي يا @' + onboardingSender.split('@')[0].split(':')[0] + '.'
              : '✅ تم حفظ لقبك يا @' + onboardingSender.split('@')[0].split(':')[0] + '. بعد دخولك الجروب الأساسي سيتم إخراجك من الاستقبال تلقائيًا.' + groupLink,
            mentions: [onboardingSender]
          });
          continue;
        }

        if (changed) {
          const ready = Boolean(pending.nickname);
          await sock.sendMessage(jid, {
            text: ready
              ? '✅ استلمت لقبك. اكتب .تم لتأكيد تسجيله، والصورة اختيارية ويمكن تغييرها بأمر .بروفايل.'
              : '📋 ابعت لقبك أولًا، وبعدها اكتب .تم لتأكيد التسجيل. الصورة اختيارية.',
            mentions: [onboardingSender]
          });
          continue;
        }
        if (text.trim().startsWith('.')) continue;
      }
    }
    const isPrivateChat = !jid.endsWith('@g.us') && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'));
    const installSender = m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid;
    const installSenderNumber = phoneDigits(installSender);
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
          requesterJid: pendingAuthority.requesterJid
        });
        await sock.sendMessage(jid, { text: '✅ تم تأكيد ملكية الرقم الأساسي. بدأنا الآن ربط رقم البوت الثانوي.' }, { quoted: m });
        continue;
      } else if (/^\d{6}$/.test(text.trim())) {
        await sock.sendMessage(jid, { text: '❌ كود التأكيد غير صحيح. أرسل الكود الذي وصلك على الرقم الأساسي.' }, { quoted: m });
        continue;
      }
    }
    if (isPrivateChat && process.env.BOT_ROLE !== 'relay') {
      const state = installSessions.get(installSender);
      if (text.trim() === '.تنصيب') {
        installSessions.set(installSender, { step: 'password' });
        await sock.sendMessage(jid, { text: '🛠️ تنصيب رقم واتساب ثانوي\n\nأرسل كلمة السر التي أنشأها المطور من لوحة تيليجرام.' }, { quoted: m });
        continue;
      }
      if (state?.step === 'password') {
        if (!consumeInstallCode(text, installSender)) {
          await sock.sendMessage(jid, { text: '❌ كلمة السر غير صحيحة أو سبق استخدامها. أرسل كلمة سر صالحة، أو اكتب .تنصيب للبدء من جديد.' }, { quoted: m });
          continue;
        }
        installSessions.set(installSender, { step: 'number' });
        await sock.sendMessage(jid, { text: '✅ كلمة السر صحيحة.\n📱 أرسل رقم واتساب الثانوي الذي تريد ربطه مع مفتاح الدولة، أرقام فقط.\nمثال: 201234567890' }, { quoted: m });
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
          process.send({ type: 'install-secondary', number: state.botNumber, authorityNumber: state.botNumber, requesterJid: jid });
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
          process.send({ type: 'install-secondary', number: state.botNumber, authorityNumber, requesterJid: jid });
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
    if (text.startsWith('.')) {
      console.log(`[WA COMMAND] received jid=${jid} id=${m.key.id || 'unknown'} command=${text.trim().split(/\s+/)[0]}`);
    }
    try {
      rememberOwnerIdentity(m);
      if (jid.endsWith('@g.us')) {
        const sender = m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid;
        const currentDB = getDB();
        const memberMuted = isMuted(sender, jid);
        const groupMuted = Boolean(currentDB.groups[jid]?.messageMute);
        let groupAdmin = false;
        if (groupMuted) {
          try {
            const meta = await sock.groupMetadata(jid);
            const p = meta.participants.find(x => x.id === sender || x.lid === sender || (x.phoneNumber && x.phoneNumber.split('@')[0] === sender.split('@')[0]));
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
      if (process.env.BOT_ROLE !== 'relay' && !jid.endsWith('@g.us') && !jid.endsWith('@broadcast') && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) {
        const privateDb = getDB();
        privateDb.welcomedPrivate ||= [];
        if (!privateDb.welcomedPrivate.includes(privateSender)) {
          privateDb.welcomedPrivate.push(privateSender);
          saveDB(privateDb);
          await sock.sendMessage(jid, { text: `🌌 أهلاً بك في WABAM!

مرحبًا بك 👋
${process.env.BOT_ROLE === 'relay' ? 'للتواصل مع المطور لربط حسابك بالبوت:' : 'للاستفسارات أو التواصل مع إدارة البوت:'}
📞 ${process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184'}

نتمنى لك تجربة ممتعة مع WABAM 🍥` });
        }
      }
      if (isGroupChat && !m.key.fromMe && (m.message?.contactMessage || m.message?.contactsArrayMessage)) {
        if (await reportGroupContactCards(sock, jid, m.message, m)) continue;
      }
      const db = getDB();
      if (jid.endsWith('@g.us') && !m.key.fromMe) {
        const sender = m.key.participant || jid;
        const xpUser = getUser(sender);
        xpUser.xpMessageCount = Number(xpUser.xpMessageCount || 0) + 1;
        xpUser.xp = Math.floor(xpUser.xpMessageCount / 10);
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
        if (!db.groups[jid]) db.groups[jid] = { prayerEnabled: true };
        saveDB(db);
      }
      if (text && await islamicMessage(sock, m, text)) continue;
      // In relay/private mode, let Islamic package commands and their numeric
      // menu replies run first; all other private messages go to developer contact.
      if (process.env.BOT_ROLE === 'relay' && !jid.endsWith('@g.us') && !jid.endsWith('@broadcast') &&
          (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) && !isDeveloper(privateSender) &&
          !/^\.معلومات(?:\s|$)/.test(text.trim())) {
        await sock.sendMessage(jid, { text: `🌌 WABAM — خدمة التواصل

هذا الرقم مخصص للمجموعات فقط ولا يستقبل المحادثات الخاصة.

للتواصل مع المطور لربط حسابك بالبوت:
📞 ${process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184'}` });
        continue;
      }
      // Route dot-commands before content filters and game input handlers so group commands
      // cannot be swallowed by a game session or another message-specific handler.
      if (text && await commandHandler(sock, m, text)) continue;
      if (await filterMessage(sock, m, text)) continue;
      if (text && await chessMessage(sock, m, text)) continue;
      if (text && await ludoMessage(sock, m, text)) continue;
      if (text && await duelMessage(sock, m, text)) continue;
      if (text && await spyMessage(sock, m, text)) continue;
      if (text && await animeMessage(sock, m, text)) continue;
      if (text && await xoMessage(sock, m, text)) continue;
      if (text && await guessMessage(sock, m, text)) continue;
    } catch (error) {
      console.error(`[WA HANDLER ERROR] jid=${jid} id=${m.key.id || 'unknown'} command=${text?.trim?.().split(/\s+/)[0] || 'none'}:`, error?.stack || error);
    }
  }
}
