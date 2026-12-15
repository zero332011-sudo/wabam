import fs from 'node:fs/promises';
import path from 'node:path';

// A persistent per-number cooldown prevents reconnects/restarts from repeatedly
// asking WhatsApp for new pairing codes. It is a safety backoff, not a ban bypass.
export const PAIRING_COOLDOWN_MS = 60 * 60 * 1000;

export function pairingGuardPath(dataRoot, number) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(digits)) {
    throw new Error('Invalid WhatsApp number for pairing cooldown state.');
  }
  return path.join(path.resolve(dataRoot), 'pairing-guard', `${digits}.json`);
}

export async function getPairingCooldownRemaining(filePath, now = Date.now()) {
  try {
    const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const nextAllowedAt = Number(state?.nextAllowedAt);
    if (!Number.isSafeInteger(nextAllowedAt) || nextAllowedAt < 0) {
      return PAIRING_COOLDOWN_MS;
    }
    return Math.max(0, nextAllowedAt - now);
  } catch (error) {
    if (error?.code === 'ENOENT') return 0;
    if (error instanceof SyntaxError) return PAIRING_COOLDOWN_MS;
    throw error;
  }
}

export async function extendPairingCooldown(
  filePath,
  cooldownMs = PAIRING_COOLDOWN_MS,
  now = Date.now(),
  reason = 'pairing-attempt'
) {
  if (!Number.isSafeInteger(cooldownMs) || cooldownMs <= 0 || !Number.isSafeInteger(now)) {
    throw new Error('Invalid WhatsApp pairing cooldown duration.');
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  let existingNextAllowedAt = 0;
  try {
    const existing = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const value = Number(existing?.nextAllowedAt);
    if (Number.isSafeInteger(value) && value >= 0) existingNextAllowedAt = value;
  } catch (error) {
    if (error?.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }

  const nextAllowedAt = Math.max(existingNextAllowedAt, now + cooldownMs);
  const tempPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const state = {
    nextAllowedAt,
    updatedAt: now,
    reason: String(reason || 'pairing-attempt').slice(0, 40)
  };
  await fs.writeFile(tempPath, JSON.stringify(state), { mode: 0o600 });
  await fs.rename(tempPath, filePath);
  return nextAllowedAt;
}
