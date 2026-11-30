import fs from 'node:fs/promises';
import { getDB, saveDB } from '../database/db.js';
import { isDeveloper } from '../utils/permissions.js';
import { sendPayload } from './media.js';

function stickerEntries(db) {
  const byPath = new Map();
  for (const item of db.stickerArchive || []) {
    const sourceJid = item.sourceJid || item.channelJid || '';
    if (!item.filePath || !sourceJid) continue;
    byPath.set(item.filePath, { sourceJid, filePath: item.filePath, createdAt: Number(item.createdAt || 0), messageId: item.messageId || '' });
  }
  for (const [key, record] of Object.entries(db.mediaCache || {})) {
    if (record?.kind !== 'sticker' || !record.filePath) continue;
    const sourceJid = record.sourceJid || key.slice(0, key.indexOf(':'));
    if (!sourceJid) continue;
    byPath.set(record.filePath, { sourceJid, filePath: record.filePath, createdAt: Number(record.createdAt || 0), messageId: record.messageId || '' });
  }
  return [...byPath.values()].sort((a, b) => a.createdAt - b.createdAt);
}

async function refreshGroups(sock, db) {
  db.relayGroups ||= [];
  let active = [];
  try {
    if (typeof sock.groupFetchAllParticipating === 'function') {
      const result = await sock.groupFetchAllParticipating();
      active = Object.entries(result || {}).map(([jid, meta]) => ({ jid, name: meta?.subject || meta?.name || db.groups?.[jid]?.name || '' }));
    }
  } catch (error) { console.error('Fetch participating groups:', error?.message || error); }
  if (!active.length) {
    for (const jid of Object.keys(db.groups || {})) {
      try {
        const meta = await sock.groupMetadata(jid);
        active.push({ jid, name: meta?.subject || db.groups?.[jid]?.name || '' });
      } catch {}
    }
  }
  for (const item of active) {
    let saved = db.relayGroups.find(x => x.jid === item.jid);
    if (!saved) {
      saved = { jid: item.jid, number: db.relayGroups.reduce((max, x) => Math.max(max, Number(x.number) || 0), 0) + 1, name: '' };
      db.relayGroups.push(saved);
    }
    if (item.name) saved.name = item.name;
    db.groups[item.jid] ||= {};
    if (item.name) db.groups[item.jid].name = item.name;
  }
  saveDB(db);
  return active.map(item => db.relayGroups.find(x => x.jid === item.jid)).filter(Boolean).sort((a, b) => a.number - b.number);
}

async function refreshChannelNames(sock, db) {
  for (const channel of db.newsletterRegistry || []) {
    try {
      if (typeof sock.newsletterMetadata !== 'function') continue;
      const meta = await sock.newsletterMetadata('jid', channel.jid);
      if (meta?.name) channel.name = meta.name;
    } catch (error) { console.error('Newsletter metadata:', error?.message || error); }
  }
}

function sourceName(jid, db, groups) {
  if (jid.endsWith('@g.us')) return groups.find(x => x.jid === jid)?.name || db.groups?.[jid]?.name || 'مجموعة بدون اسم';
  const channel = (db.newsletterRegistry || []).find(x => x.jid === jid);
  return channel?.name || 'قناة بث بدون اسم';
}

const STICKER_CHANNEL_INVITE = '0029VbEShqs7NoZwiRpuvk37';

export async function followStickerSourceChannel(sock) {
  if (typeof sock.newsletterMetadata !== 'function' ||
      typeof sock.newsletterFollow !== 'function') {
    console.error('Channel sticker archive: this Baileys socket does not expose newsletter methods.');
    return false;
  }

  try {
    const metadata = await sock.newsletterMetadata('invite', STICKER_CHANNEL_INVITE);
    const channelJid = metadata?.id || metadata?.jid;
    if (typeof channelJid !== 'string' || !channelJid.endsWith('@newsletter')) {
      throw new Error('تعذر استخراج معرّف قناة الملصقات من رابط الدعوة.');
    }

    const db = getDB();
    db.newsletterRegistry ||= [];
    let channel = db.newsletterRegistry.find(item => item.jid === channelJid);
    if (!channel) {
      channel = {
        jid: channelJid,
        name: metadata?.name || 'TTSTICKERS PRO - AMÉRICA NORTE',
        number: db.newsletterRegistry.reduce((max, item) => Math.max(max, Number(item.number) || 0), 0) + 1
      };
      db.newsletterRegistry.push(channel);
    } else if (metadata?.name) {
      channel.name = metadata.name;
    }
    saveDB(db);

    // Following is idempotent from the bot's perspective; WhatsApp may report
    // that the account already follows the channel, which should not stop live updates.
    try {
      await sock.newsletterFollow(channelJid);
    } catch (error) {
      console.warn('Channel follow (possibly already followed):', error?.message || error);
    }

    if (typeof sock.subscribeNewsletterUpdates === 'function') {
      await sock.subscribeNewsletterUpdates(channelJid);
    }

    console.log('✅ Sticker channel is configured for new posts:', channel.name, channelJid);
    return true;
  } catch (error) {
    console.error('❌ Could not follow sticker channel:', error?.stack || error?.message || error);
    return false;
  }
}

export async function cacheNewsletterPost(message) {
  const jid = message?.key?.remoteJid;
  const id = message?.key?.id;
  if (!jid?.endsWith('@newsletter') || !id || !message?.message) return false;
  const db = getDB();
  db.newsletterRegistry ||= [];
  if (!db.newsletterRegistry.some(x => x.jid === jid)) {
    db.newsletterRegistry.push({ jid, name: '', number: db.newsletterRegistry.reduce((max, x) => Math.max(max, Number(x.number) || 0), 0) + 1 });
    saveDB(db);
  }
  return true;
}

export async function newsletterRelayCommand(sock, message, text) {
  const jid = message.key.remoteJid;
  const sender = message.key.participant || jid;
  const args = text.trim().split(/\s+/).slice(1);
  if (!text.trim().startsWith('.ملصق')) return false;
  if (!isDeveloper(sender)) {
    await sock.sendMessage(jid, { text: '⛔ أمر تجميع الملصقات للمطورين فقط.' });
    return true;
  }
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@lid')) {
    await sock.sendMessage(jid, { text: '📩 افتح محادثة خاصة مع البوت واستخدم الأمر .ملصق هناك.' });
    return true;
  }

  const db = getDB();
  db.stickerArchive ||= [];
  db.newsletterRegistry ||= [];
  db.relayGroups ||= [];
  await refreshChannelNames(sock, db);
  const groups = await refreshGroups(sock, db);
  const stickers = stickerEntries(db);
  const counts = new Map();
  for (const item of stickers) counts.set(item.sourceJid, (counts.get(item.sourceJid) || 0) + 1);

  if (args.length === 0 || args[0] === 'تحديث') {
    const sourceJids = [...new Set(stickers.map(x => x.sourceJid))];
    const sourceLines = sourceJids.length
      ? sourceJids.map((source, index) => '📥 ' + (index + 1) + '. ' + sourceName(source, db, groups) + ' — ' + counts.get(source) + ' ملصق')
      : ['لا توجد ملصقات محفوظة حاليًا.'];
    const groupLines = groups.length
      ? groups.map(group => '👥 ' + group.number + '. ' + (group.name || 'مجموعة بدون اسم'))
      : ['لا توجد مجموعات نشطة يمكن الإرسال إليها.'];
    await sock.sendMessage(jid, { text: [
      '🎴 WABAM — جامع الملصقات', '',
      '📦 إجمالي الملصقات المحفوظة: ' + stickers.length,
      '📥 مصادر الملصقات:', ...sourceLines, '',
      '📬 اختر مجموعة الإرسال:', ...groupLines, '',
      '📤 لإرسال كل الملصقات إلى مجموعة: .ملصق رقم-المجموعة',
      'مثال: .ملصق 2',
      '🔄 لتحديث القوائم: .ملصق تحديث'
    ].join('\n') });
    return true;
  }

  if (args.length !== 1 || !/^\d+$/.test(args[0])) {
    await sock.sendMessage(jid, { text: '⚠️ الصيغة: .ملصق رقم-المجموعة — لإرسال كل الملصقات المحفوظة.' });
    return true;
  }
  const group = groups.find(x => Number(x.number) === Number(args[0]));
  if (!group) {
    await sock.sendMessage(jid, { text: '❌ رقم المجموعة غير موجود أو أن البوت لم يعد عضوًا فيها. اكتب .ملصق لتحديث القائمة.' });
    return true;
  }
  if (!stickers.length) {
    await sock.sendMessage(jid, { text: '📭 لا توجد ملصقات محفوظة للإرسال.' });
    return true;
  }

  let sent = 0;
  let skipped = 0;
  for (const item of stickers) {
    try {
      const buffer = await fs.readFile(item.filePath);
      await sendPayload(sock, group.jid, { kind: 'sticker' }, buffer);
      sent++;
      await new Promise(resolve => setTimeout(resolve, 250));
    } catch (error) {
      skipped++;
      console.error('Sticker relay:', item.filePath, error?.message || error);
    }
  }
  await sock.sendMessage(jid, { text: [
    '✅ انتهى إرسال الملصقات.',
    '📬 المجموعة: ' + (group.name || group.jid),
    '🎴 تم الإرسال: ' + sent,
    '⚠️ تعذر إرسالها: ' + skipped,
    '📦 إجمالي المحفوظ: ' + stickers.length
  ].join('\n') });
  return true;
}
