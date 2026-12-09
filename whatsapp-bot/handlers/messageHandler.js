import { getText } from '../utils/helpers.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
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

          await sock.sendMessage(jid, {
            text: completedInPrimary
              ? '🎉 تم تأكيد لقبك وتسجيلك في الجروب الأساسي يا @' + onboardingSender.split('@')[0].split(':')[0] + '.'
              : '✅ تم حفظ لقبك يا @' + onboardingSender.split('@')[0].split(':')[0] + '. افتح الخاص لاستلام رابط الجروب الأساسي.',
            mentions: [onboardingSender]
          });

          if (!completedInPrimary) {
            const primary = onboardingDB.communityGroups?.primary;
            const privateText = [
              '🌌 أهلًا بك في WABAM!',
              '',
              '✅ تم استلام استمارة الانضمام وحفظ اللقب والصورة.',
              '⏳ التسجيل النهائي يتم بعد دخول الجروب الأساسي.',
              '',
              '⭐ رابط الجروب الأساسي:',
              primary ? (primary.name + '\n' + primary.link) : 'لم يحدد المطور رابط الجروب الأساسي بعد.',
              '',
              '🌠 بعد دخولك الجروب الأساسي سيتم إزالتك من جروب الاستقبال تلقائيًا.'
            ].join('\n');
            try { await sock.sendMessage(isGroupChat ? (m.key.remoteJidAlt || onboardingSender) : jid, { text: privateText }); }
            catch (error) {
              console.warn('Welcome private link could not be delivered:', error?.message || error);
              await sock.sendMessage(jid, { text: '📩 ابعت رسالة خاصة للبوت حتى نقدر نرسل لك رابط الجروب الأساسي.', mentions: [onboardingSender] });
            }
          }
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
        await sock.sendMessage(jid, { text: '✅ كلمة السر صحيحة.\n📱 أرسل رقم واتساب الثانوي مع مفتاح الدولة، أرقام فقط.\nمثال: 201234567890' }, { quoted: m });
        continue;
      }
      if (state?.step === 'number') {
        const number = text.replace(/\D/g, '');
        if (number.length < 10 || number.length > 15) {
          await sock.sendMessage(jid, { text: '❌ الرقم غير صحيح. أرسله مع مفتاح الدولة، مثل 201234567890.' }, { quoted: m });
          continue;
        }
        installSessions.delete(installSender);
        if (typeof process.send !== 'function') {
          await sock.sendMessage(jid, { text: '⚠️ لا يمكن بدء الربط من هذه النسخة. تواصل مع المطور.' }, { quoted: m });
          continue;
        }
        process.send({ type: 'install-secondary', number, requesterJid: jid });
        await sock.sendMessage(jid, { text: '⏳ تم إرسال طلب ربط الرقم +' + number + ' إلى مدير WABAM. انتظر تأكيد بدء الربط.' }, { quoted: m });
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
      const db = getDB();
      if (jid.endsWith('@g.us')) {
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
          (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) && !isDeveloper(privateSender)) {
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
