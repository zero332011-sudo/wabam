export const GROUP_MESSAGES_PER_AUTO_RANK = 100;
export const GROUP_MESSAGES_PER_XP = 10;
// Ranks 43+ carry manual promotion privileges; activity alone must never grant them.
export const MAX_AUTOMATIC_RANK = 42;

/** Count one non-bot group message and update XP/rank without downgrading existing ranks. */
export function recordGroupMessageProgress(user, { allowAutomaticRank = true } = {}) {
  if (!user || typeof user !== 'object') throw new TypeError('user must be an object');
  const previousRank = Math.max(1, Math.min(50, Math.floor(Number(user.rank) || 1)));
  const oldCount = Math.max(0, Math.floor(Number(user.xpMessageCount) || 0));
  const currentXp = Math.max(0, Math.floor(Number(user.xp) || 0));
  const xpMessageCount = oldCount + 1;
  user.xpMessageCount = xpMessageCount;
  // Preserve XP earned by other systems; group activity adds one point per interval.
  user.xp = currentXp + (Math.floor(xpMessageCount / GROUP_MESSAGES_PER_XP) > Math.floor(oldCount / GROUP_MESSAGES_PER_XP) ? 1 : 0);

  let rank = previousRank;
  if (allowAutomaticRank && previousRank < 45) {
    const earnedRank = Math.min(MAX_AUTOMATIC_RANK,
      1 + Math.floor(xpMessageCount / GROUP_MESSAGES_PER_AUTO_RANK));
    rank = Math.max(previousRank, earnedRank);
  }
  user.rank = rank;
  return { previousRank, rank, xp: user.xp, xpMessageCount, promoted: rank > previousRank };
}
