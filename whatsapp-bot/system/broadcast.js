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
      const state = await readJson(stateFile, { lastBroadcastId: '', completedGroups: [] });
      if (state.lastBroadcastId !== payload.id) {
        state.lastBroadcastId = payload.id;
        state.completedGroups = [];
      }
      const completed = new Set(state.completedGroups || []);
      const groups = await sock.groupFetchAllParticipating();
      const groupIds = Object.keys(groups || {}).filter(id => id.endsWith('@g.us'));
      const selfIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean));
      const selfNumbers = new Set([sock.user?.id, sock.user?.lid].map(value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '')).filter(Boolean));
      const persistState = async () => {
        await fs.mkdir(path.dirname(stateFile), { recursive: true });
        const temp = stateFile + '.tmp';
        await fs.writeFile(temp, JSON.stringify({
          lastBroadcastId: payload.id,
          completedGroups: [...completed],
          sentAt: new Date().toISOString(),
          totalGroups: groupIds.length
        }, null, 2));
        await fs.rename(temp, stateFile);
      };
      let sentNow = 0, failedNow = 0;
      for (const groupId of groupIds) {
        if (stopped || !connected) break;
        if (completed.has(groupId)) continue;
        try {
          const metadata = await sock.groupMetadata(groupId);
          const unique = new Map();
          for (const member of metadata.participants || []) {
            const raw = member.phoneNumber || member.id || member.lid;
            if (!raw) continue;
            const target = String(raw).includes('@') ? String(raw) : String(raw).replace(/\D/g, '') + '@s.whatsapp.net';
            const digits = String(target).split('@')[0].split(':')[0].replace(/\D/g, '');
            if (selfIds.has(target) || (digits && selfNumbers.has(digits))) continue;
            if (digits && !unique.has(digits)) unique.set(digits, target);
          }
          const members = [...unique.values()];
          const mentionLine = members.map(id => '@' + id.split('@')[0].split(':')[0]).join(' ');
          await sock.sendMessage(groupId, {
            text: `📢 إعلان من إدارة WABAM\n━━━━━━━━━━━━━━━━\n\n${payload.message}${mentionLine ? '\n\n' + mentionLine : ''}`,
            ...(members.length ? { mentions: members } : {})
          });
          completed.add(groupId);
          sentNow++;
          await persistState();
          await delay(350);
        } catch (error) {
          failedNow++;
          console.error('Broadcast failed for group', groupId, error?.stack || error?.message || error);
        }
      }

      if (!connected || stopped) return;
      await persistState();
      const remaining = groupIds.filter(id => !completed.has(id));
      console.log(`📢 النشر ${payload.id}: نجح الآن ${sentNow}، فشل الآن ${failedNow}، مكتمل ${completed.size}/${groupIds.length} للرقم ${number}`);
      if (remaining.length) console.warn('Broadcast will retry failed groups on next poll:', remaining.join(', '));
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
