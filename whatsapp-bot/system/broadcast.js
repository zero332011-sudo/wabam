import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function createBroadcast(message, meta = {}) {
  const text = String(message || '').trim();
  if (!text) throw new Error('رسالة النشر فارغة.');
  const dataDir = path.resolve(process.env.DATA_DIR || '.');
  const sharedDir = path.join(dataDir, 'shared');
  await fs.mkdir(sharedDir, { recursive: true });
  const file = path.join(sharedDir, 'broadcast.json');
  const payload = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    message: text,
    sender: meta.sender || '',
    source: meta.source || ''
  };
  const temp = file + '.tmp';
  await fs.writeFile(temp, JSON.stringify(payload, null, 2), 'utf8');
  await fs.rename(temp, file);
  return payload.id;
}

export function startBroadcastReceiver(sock, options = {}) {
  const dataDir = path.resolve(options.dataDir || process.env.DATA_DIR || '.');
  const number = String(options.instanceNumber || process.env.INSTANCE_NUMBER || 'default').replace(/\D/g, '') || 'default';
  const broadcastFile = path.join(dataDir, 'shared', 'broadcast.json');
  const stateFile = path.join(dataDir, 'instances', number, 'broadcast-state.json');
  let stopped = false;
  let busy = false;
  let connected = false;

  async function readJson(file, fallback) {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); }
    catch { return fallback; }
  }

  async function poll() {
    if (stopped || busy || !connected) return;
    busy = true;
    try {
      const payload = await readJson(broadcastFile, null);
      if (!payload?.id || !payload?.message) return;
      const state = await readJson(stateFile, { lastBroadcastId: '' });
      if (state.lastBroadcastId === payload.id) return;

      const groups = await sock.groupFetchAllParticipating();
      const groupIds = Object.keys(groups || {}).filter(id => id.endsWith('@g.us'));
      for (const groupId of groupIds) {
        if (stopped || !connected) break;
        try {
          const metadata = await sock.groupMetadata(groupId);
          const members = [...new Set((metadata.participants || []).map(member => member.id || member.lid).filter(Boolean))];
          const mentionLine = members.map(id => '@' + id.split('@')[0].split(':')[0]).join(' ');
          await sock.sendMessage(groupId, {
            text: `📢 إعلان من إدارة WABAM — @الكل\\n━━━━━━━━━━━━━━━━\\n\\n${payload.message}${mentionLine ? '\\n\\n' + mentionLine : ''}`,
            ...(members.length ? { mentions: members } : {})
          });
          await delay(350);
        } catch (error) {
          console.error('Broadcast failed for group', groupId, error?.message || error);
        }
      }

      if (!connected || stopped) return;
      await fs.mkdir(path.dirname(stateFile), { recursive: true });
      const temp = stateFile + '.tmp';
      await fs.writeFile(temp, JSON.stringify({ lastBroadcastId: payload.id, sentAt: new Date().toISOString(), groups: groupIds.length }, null, 2));
      await fs.rename(temp, stateFile);
      console.log(`📢 تم تنفيذ النشر ${payload.id} على ${groupIds.length} مجموعة للرقم ${number}`);
    } catch (error) {
      if (connected && !stopped) console.error('Broadcast receiver:', error?.message || error);
    } finally {
      busy = false;
    }
  }

  const onConnectionUpdate = ({ connection }) => {
    connected = connection === 'open';
    if (connected) poll();
  };
  sock.ev.on('connection.update', onConnectionUpdate);

  const timer = setInterval(poll, 4000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
    sock.ev.off?.('connection.update', onConnectionUpdate);
  };
}
