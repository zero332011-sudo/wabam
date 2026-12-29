import fs from 'node:fs/promises';
import path from 'node:path';

// A persistent per-number five-minute cooldown prevents rapid repeated pairing-code requests.
// It is a safety backoff, not a ban bypass.
export const PAIRING_COOLDOWN_MS = 5 * 60 * 1000;
const PAIRING_COOLDOWN_STATE_VERSION = 2;

// Remove cooldown files created by the old 60-minute implementation.
// New files carry a version marker and are preserved.
async function clearLegacyPairingCooldowns(directory) {
  let names;
  try {
    names = await fs.readdir(directory);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }

  await Promise.all(names.filter(name => /^\d{7,15}\.json$/.test(name)).map(async name => {
    const filePath = path.join(directory, name);
    try {
      const state = JSON.parse(await fs.readFile(filePath, 'utf8'));
      if (state?.version !== PAIRING_COOLDOWN_STATE_VERSION) {
        await fs.unlink(filePath);
      }
    } catch (error) {
      if (error?.code === 'ENOENT') return;
      if (error instanceof SyntaxError) {
        await fs.unlink(filePath).catch(unlinkError => {
          if (unlinkError?.code !== 'ENOENT') throw unlinkError;
        });
        return;
      }
      throw error;
    }
  }));
}

export function pairingGuardPath(dataRoot, number) {
  const digits = String(number || '').replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(digits)) {
    throw new Error('Invalid WhatsApp number for pairing cooldown state.');
  }
  return path.join(path.resolve(dataRoot), 'pairing-guard', `${digits}.json`);
}

export async function getPairingCooldownRemaining(filePath, now = Date.now()) {
  await clearLegacyPairingCooldowns(path.dirname(filePath));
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
  await clearLegacyPairingCooldowns(path.dirname(filePath));

  // Never shorten an active cooldown: a shorter retry keeps the later deadline.
  const remaining = await getPairingCooldownRemaining(filePath, now);
  const nextAllowedAt = Math.max(now + cooldownMs, now + remaining);
  const tempPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const state = {
    version: PAIRING_COOLDOWN_STATE_VERSION,
    nextAllowedAt,
    updatedAt: now,
    reason: String(reason || 'pairing-attempt').slice(0, 40)
  };
  await fs.writeFile(tempPath, JSON.stringify(state), { mode: 0o600 });
  await fs.rename(tempPath, filePath);
  return nextAllowedAt;
}
