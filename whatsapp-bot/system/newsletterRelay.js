import fs from 'node:fs/promises';
import { getDB, saveDB } from '../database/db.js';
import { getText } from '../utils/helpers.js';
import { isDeveloper } from '../utils/permissions.js';
import { sendPayload } from './media.js';

const mediaKey = (jid, id) => String(jid) + ':' + String(id);

export function cacheNewsletterPost(message) {
  const jid = message?.key?.remoteJid;
  const id = message?.key?.id;
  if (!jid?.endsWith('@newsletter') || !id || !message?.message) return false;

  const db = getDB();
  db.newsletterRegistry ||= [];
  db.newsletterArchive ||= [];

  let channel = db.newsletterRegistry.find(item => item.jid === jid);
  if (!channel) {
    channel = { jid, name: '', number: db.newsletterRegistry.reduce((max, item) => Math.max(max, Number(item.number) || 0), 0) + 1 };
    db.newsletterRegistry.push(channel);
  }

  if (db.newsletterArchive.some(item => item.channelJid === jid && item.messageId === id)) return true;

  const key = mediaKey(jid, id);
  const media = db.mediaCache?.[key];
  const text = getText(message);
  db.newsletterArchive.push({
    channelJid: jid,
    messageId: id,
    text: text || '',
    mediaKey: media?.filePath ? key : '',
    createdAt: Number(message.messageTimestamp || 0) * 1000 || Date.now()
  });

  // Keep a bounded archive so the persistent host volume cannot grow without limit.
  db.newsletterArchive.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  while (db.newsletterArchive.length > 500) db.newsletterArchive.shift();
  saveDB(db);
  return true;
}

async function refreshChannelNames(sock, db) {
  for (const channel of db.newsletterRegistry || []) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue;
      const metadata = await sock.newsletterMetadata('jid', channel.jid);
      if (metadata?.name) channel.name = metadata.name;
    } catch (error) {
      console.error('Newsletter metadata:', channel.jid, error?.message || error);
    }
  }
}

async function refreshGroups(sock, db) {
  db.relayGroups ||= [];
  let activeGroups = [];
  try {
    if (typeof sock.groupFetchAllParticipating === 'function') {
      const result = await sock.groupFetchAllParticipating();
      activeGroups = Object.entries(result || {}).map(([jid, metadata]) => ({
        jid,
        name: metadata?.subject || metadata?.name || db.groups?.[jid]?.name || ''
      }));
    }
  } catch (error) {
    console.error('Fetch participating groups:', error?.message || error);
  }

  if (!activeGroups.length) {
    for (const jid of Object.keys(db.groups || {})) {
      try {
        const metadata = await sock.groupMetadata(jid);
        activeGroups.push({ jid, name: metadata?.subject || db.groups?.[jid]?.name || '' });
      } catch {}
    }
  }

  for (const group of activeGroups) {
    let saved = db.relayGroups.find(item => item.jid === group.jid);
    if (!saved) {
      saved = {
        jid: group.jid,
        number: db.relayGroups.reduce((max, item) => Math.max(max, Number(item.number) || 0), 0) + 1,
        name: ''
      };
      db.relayGroups.push(saved);
    }
    if (group.name) saved.name = group.name;
    db.groups[group.jid] ||= {};
    if (group.name) db.groups[group.jid].name = group.name;
  }
  saveDB(db);
  return activeGroups.map(group => db.relayGroups.find(item => item.jid === group.jid)).filter(Boolean)
    .sort((a, b) => a.number - b.number);
}

function channelPosts(db, channelJid) {
  return (db.newsletterArchive || [])
    .filter(item => item.channelJid === channelJid)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

function channelLabel(channel) {
  return channel.name || channel.jid;
}

export async function newsletterRelayCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = message.key.participant || jid;
  const args = text.trim().split(/\s+/).slice(1);

  if (!text.trim().startsWith('.ملصق')) return false;
  if (!isDeveloper(sender)) {
    await sock.sendMessage(jid, { text: '⛔ أمر نقل منشورات القنوات للمطورين فقط.' });
    return true;
  }
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) {
    await sock.sendMessage(jid, { text: '📩 افتح محادثة خاصة مع البوت واستخدم الأمر .ملصق هناك.' });
    return true;
  }

  const db = getDB();
  db.newsletterRegistry ||= [];
  db.newsletterArchive ||= [];
  db.relayGroups ||= [];
  await refreshChannelNames(sock, db);
  const groups = await refreshGroups(sock, db);
  const channels = [...db.newsletterRegistry].sort((a, b) => a.number - b.number);

  if (args.length === 0) {
    const channelLines = channels.length
      ? channels.map(channel => {
          const count = channelPosts(db, channel.jid).length;
          return `📡 ${channel.number}. ${channelLabel(channel)} — ${count} منشور محفوظ`;
        })
      : ['لا توجد قنوات محفوظة حتى الآن. يجب أن تصل منشورات القناة إلى البوت أولًا.'];
    const groupLines = groups.length
      ? groups.map(group => `👥 ${group.number}. ${group.name || 'مجموعة بدون اسم'}`)
      : ['لا توجد مجموعات نشطة تمكّن البوت من الوصول إليها.'];
    await sock.sendMessage(jid, {
      text: [
        '🎴 WABAM — نقل منشورات القنوات',
        '',
        '📡 القنوات التي وصلت منها منشورات:',
        ...channelLines,
        '',
        '📬 المجموعات المتاح الإرسال إليها:',
        ...groupLines,
        '',
        '📌 عرض منشورات قناة: .ملصق رقم-القناة',
        '📤 إرسال منشور: .ملصق رقم-القناة رقم-المنشور رقم-المجموعة',
        'مثال: .ملصق 1 2 3'
      ].join('\n')
    });
    return true;
  }

  const channelNumber = Number(args[0]);
  if (!Number.isInteger(channelNumber) || channelNumber < 1) {
    await sock.sendMessage(jid, { text: '⚠️ اكتب رقم القناة الظاهر في القائمة. مثال: .ملصق 1' });
    return true;
  }
  const channel = channels.find(item => Number(item.number) === channelNumber);
  if (!channel) {
    await sock.sendMessage(jid, { text: '❌ رقم القناة غير موجود. اكتب .ملصق لعرض القائمة.' });
    return true;
  }

  const posts = channelPosts(db, channel.jid);
  if (args.length === 1) {
    if (!posts.length) {
      await sock.sendMessage(jid, { text: '📭 لا توجد منشورات محفوظة لهذه القناة حتى الآن.' });
      return true;
    }
    const lines = posts.slice(0, 20).map((post, index) => {
      const media = post.mediaKey ? db.mediaCache?.[post.mediaKey] : null;
      const type = media?.kind === 'sticker' ? '🎴 ملصق' : media ? '📎 وسائط' : '📝 نص';
      const preview = (post.text || '').replace(/\s+/g, ' ').slice(0, 65);
      return `${index + 1}. ${type}${preview ? ' — ' + preview : ''}`;
    });
    await sock.sendMessage(jid, {
      text: `📡 منشورات قناة: ${channelLabel(channel)}\n\n${lines.join('\n')}\n\n📤 للإرسال: .ملصق ${channel.number} رقم-المنشور رقم-المجموعة`
    });
    return true;
  }

  if (args.length !== 3 || !/^\d+$/.test(args[1]) || !/^\d+$/.test(args[2])) {
    await sock.sendMessage(jid, { text: '⚠️ الصيغة: .ملصق رقم-القناة رقم-المنشور رقم-المجموعة' });
    return true;
  }
  const postNumber = Number(args[1]);
  const groupNumber = Number(args[2]);
  const post = posts[postNumber - 1];
  const group = groups.find(item => Number(item.number) === groupNumber);
  if (!post) {
    await sock.sendMessage(jid, { text: '❌ رقم المنشور غير موجود. اعرض منشورات القناة بالأمر .ملصق ' + channel.number });
    return true;
  }
  if (!group) {
    await sock.sendMessage(jid, { text: '❌ رقم المجموعة غير موجود أو أن البوت لم يعد عضوًا فيها. اكتب .ملصق لتحديث القائمة.' });
    return true;
  }

  try {
    const media = post.mediaKey ? db.mediaCache?.[post.mediaKey] : null;
    if (media?.filePath) {
      const buffer = await fs.readFile(media.filePath);
      const sent = await sendPayload(sock, group.jid, { ...media, caption: post.text || media.caption || '' }, buffer);
      if (!sent) throw new Error('نوع الوسائط غير مدعوم');
    } else if (post.text) {
      await sock.sendMessage(group.jid, { text: post.text });
    } else {
      await sock.sendMessage(jid, { text: '⚠️ المنشور محفوظ لكن محتواه غير مدعوم أو لم تعد وسائطه متاحة.' });
      return true;
    }
    await sock.sendMessage(jid, {
      text: `✅ تم نسخ المنشور وإرساله إلى المجموعة.\n📡 القناة: ${channelLabel(channel)}\n📬 المجموعة: ${group.name || group.jid}\n🔢 المنشور: ${postNumber}`
    });
  } catch (error) {
    console.error('Newsletter relay:', error?.message || error);
    await sock.sendMessage(jid, { text: '❌ تعذر إرسال المنشور. قد تكون وسائطه غير متاحة أو نوعه غير مدعوم.' });
  }
  return true;
}
