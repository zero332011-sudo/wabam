import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 15 * 60_000;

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
    source: meta.source || '',
    targetGroup: meta.targetGroup || '',
    targetInstanceNumber: String(meta.targetInstanceNumber || '').replace(/\D/g, '')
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
  async function persist(state) {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    const temp = stateFile + '.tmp';
    await fs.writeFile(temp, JSON.stringify(state, null, 2), 'utf8');
    await fs.rename(temp, stateFile);
  }
  function isRateLimit(error) {
    const value = String(error?.message || error || '').toLowerCase();
    return /rate.?overlimit|rate.?limit|too many|slow down|429|throttl/.test(value);
  }

  async function poll() {
    if (stopped || busy || !connected) return;
    busy = true;
    try {
      const payload = await readJson(broadcastFile, null);
      if (!payload?.id || !payload?.message) return;
      let state = await readJson(stateFile, { lastBroadcastId: '', completedGroups: [], failures: {}, nextRetryAt: 0 });
      if (state.lastBroadcastId !== payload.id) {
        state = { lastBroadcastId: payload.id, completedGroups: [], failures: {}, nextRetryAt: 0 };
        await persist(state);
      }
      if (state.completedAt) return;
      if (Date.now() < Number(state.nextRetryAt || 0)) return;

      let groups;
      try {
        groups = await sock.groupFetchAllParticipating();
        state.fetchFailures = 0;
      } catch (error) {
        // Group-list fetch failures happen before the per-group retry loop, so
        // persist their backoff here instead of polling every 30 seconds forever.
        state.fetchFailures = Number(state.fetchFailures || 0) + 1;
        const rateLimited = isRateLimit(error);
        const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * (2 ** Math.min(state.fetchFailures - 1, 4)));
        state.lastAttemptAt = new Date().toISOString();
        state.nextRetryAt = Date.now() + (rateLimited ? Math.max(backoff, 3 * RETRY_BASE_MS) : backoff);
        await persist(state);
        console.warn('Broadcast group-list fetch failed; retry scheduled:', {
          number,
          rateLimited,
          failures: state.fetchFailures,
          nextRetryAt: new Date(state.nextRetryAt).toISOString(),
          error: error?.message || String(error)
        });
        return;
      }
      const ownNumber = String(number).replace(/\D/g, '');
      const targetNumber = String(payload.targetInstanceNumber || '').replace(/\D/g, '');
      if (targetNumber && ownNumber !== targetNumber) return;
      const groupIds = payload.targetGroup
        ? (Object.prototype.hasOwnProperty.call(groups || {}, payload.targetGroup) ? [payload.targetGroup] : [])
        : Object.keys(groups || {}).filter(id => id.endsWith('@g.us'));
      if (payload.targetGroup && !groupIds.length) {
        state.completedAt = new Date().toISOString();
        state.lastError = 'target-group-not-joined-by-selected-instance';
        await persist(state);
        return;
      }
      const completed = new Set(state.completedGroups || []);
      const selfIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean));
      const selfNumbers = new Set([sock.user?.id, sock.user?.lid]
        .map(value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '')).filter(Boolean));
      let sentNow = 0, failedNow = 0, rateLimited = false;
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
          state.completedGroups = [...completed];
          state.totalGroups = groupIds.length;
          state.failures ||= {};
          delete state.failures[groupId];
          await persist(state);
          await delay(5_500);
        } catch (error) {
          failedNow++;
          state.failures ||= {};
          state.failures[groupId] = Number(state.failures[groupId] || 0) + 1;
          if (isRateLimit(error)) rateLimited = true;
          console.error('Broadcast failed for group', groupId, error?.stack || error?.message || error);
          if (rateLimited) break;
          await delay(1_500);
        }
      }
      if (!connected || stopped) return;
      const remaining = groupIds.filter(id => !completed.has(id));
      state.completedGroups = [...completed];
      state.totalGroups = groupIds.length;
      state.lastAttemptAt = new Date().toISOString();
      if (!remaining.length) {
        state.completedAt = new Date().toISOString();
        state.nextRetryAt = 0;
      } else {
        const maxFailures = Math.max(1, ...remaining.map(id => Number(state.failures?.[id] || 1)));
        const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * (2 ** Math.min(maxFailures - 1, 4)));
        state.nextRetryAt = Date.now() + (rateLimited ? Math.max(backoff, 3 * RETRY_BASE_MS) : backoff);
      }
      await persist(state);
      console.log(`📢 النشر ${payload.id}: نجح الآن ${sentNow}، فشل الآن ${failedNow}، مكتمل ${completed.size}/${groupIds.length} للرقم ${number}`);
      if (remaining.length) console.warn('Broadcast pending retry after backoff:', remaining.join(', '), 'nextRetryAt=', new Date(state.nextRetryAt).toISOString());
      else console.log('Broadcast completed; polling stopped for this broadcast:', payload.id);
    } catch (error) {
      if (connected && !stopped) console.error('Broadcast receiver:', error?.stack || error?.message || error);
    } finally {
      busy = false;
    }
  }

  const onConnectionUpdate = ({ connection }) => {
    connected = connection === 'open';
    if (connected) poll();
  };
  sock.ev.on('connection.update', onConnectionUpdate);
  const timer = setInterval(poll, 30_000);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
    sock.ev.off?.('connection.update', onConnectionUpdate);
  };
}
