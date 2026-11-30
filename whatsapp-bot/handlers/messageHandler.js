import { getText } from '../utils/helpers.js';
import { commandHandler } from './commandHandler.js';
import { filterMessage } from '../system/filter.js';
import { guessMessage } from '../games/guess.js';
import { xoMessage } from '../games/xo.js';
import { spyMessage } from '../games/spy.js';
import { getDB, getUser, saveDB } from '../database/db.js';
import { rememberOwnerIdentity } from '../utils/permissions.js';
import { animeMessage } from '../commands/anime.js';
import { cacheIncomingMedia } from '../system/media.js';
import { cacheNewsletterPost } from '../system/newsletterRelay.js';
import { autoForwardSticker } from '../system/stickerAutoForward.js';
import { isMuted } from '../system/warnings.js';
import { isBotManager, isDeveloper } from '../utils/permissions.js';

function activityPeriods(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: process.env.TIMEZONE || 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  const day = `${values.year}-${values.month}-${values.day}`;
  const utc = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  utc.setUTCDate(utc.getUTCDate() - ((utc.getUTCDay() + 1) % 7));
  return { day, week: utc.toISOString().slice(0, 10) };
}

export async function messageHandler(sock, update) {
  for (const m of update.messages || []) {
    if (!m.message) continue;
    const jid = m.key.remoteJid;
    if (!jid || jid === 'status@broadcast') continue;

    // Archive media before command, mute, filter, or fromMe checks. This ensures
    // stickers are saved even when the group is muted or the bot sent the sticker.
    try {
      await cacheIncomingMedia(sock, m);
      await cacheNewsletterPost(m);
      await autoForwardSticker(sock, m);
    } catch (error) {
      console.error('Sticker/media archive:', error?.stack || error?.message || error);
    }

    // Channel posts are archived above and must not enter normal chat command handling.
    if (jid.endsWith('@newsletter')) continue;

    // Outgoing messages are archived above, but must not be processed as commands.
    if (m.key.fromMe) continue;

    const text = getText(m);
    rememberOwnerIdentity(m);
    try {
      if (jid.endsWith('@g.us')) {
        const sender = m.key.participant || jid;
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
      const privateSender = m.key.participant || jid;
      if (process.env.BOT_ROLE === 'relay' && !jid.endsWith('@g.us') && !jid.endsWith('@broadcast') &&
          (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid')) && !isDeveloper(privateSender)) {
        await sock.sendMessage(jid, { text: `🌌 WABAM — خدمة التواصل

هذا الرقم مخصص للمجموعات فقط ولا يستقبل المحادثات الخاصة.

للتواصل مع المطور لربط حسابك بالبوت:
📞 ${process.env.CONTACT_NUMBER || process.env.DEVELOPER_NUMBER || '01032219184'}` });
        continue;
      }
      if (!jid.endsWith('@g.us') && !jid.endsWith('@broadcast') && (jid.endsWith('@s.whatsapp.net') || jid.endsWith('@lid'))) {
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
      if (await filterMessage(sock, m, text)) continue;
      if (text && await spyMessage(sock, m, text)) continue;
      if (text && await animeMessage(sock, m, text)) continue;
      if (text && await xoMessage(sock, m, text)) continue;
      if (text && await guessMessage(sock, m, text)) continue;
      if (text) await commandHandler(sock, m, text);
    } catch (error) { console.error('Message handler:', error); }
  }
}
