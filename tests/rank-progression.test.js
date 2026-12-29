import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GROUP_MESSAGES_PER_AUTO_RANK,
  GROUP_MESSAGES_PER_XP,
  MAX_AUTOMATIC_RANK,
  recordGroupMessageProgress
} from '../whatsapp-bot/commands/ranks/rankProgression.js';

function sendMessages(user, count, options) {
  let result;
  for (let i = 0; i < count; i++) result = recordGroupMessageProgress(user, options);
  return result;
}

test('automatic rank does not advance after the first few group messages', () => {
  const user = { rank: 1, xpMessageCount: 0, xp: 0 };
  sendMessages(user, 2);
  assert.equal(user.rank, 1);
  assert.equal(user.xp, 0);
  assert.equal(user.xpMessageCount, 2);
});

test('ordinary rank advancement requires 100 group messages per rank and keeps XP at ten-message intervals', () => {
  const user = { rank: 1, xpMessageCount: 0, xp: 0 };
  sendMessages(user, GROUP_MESSAGES_PER_AUTO_RANK - 1);
  assert.equal(user.rank, 1);
  assert.equal(user.xp, Math.floor((GROUP_MESSAGES_PER_AUTO_RANK - 1) / GROUP_MESSAGES_PER_XP));
  const firstPromotion = recordGroupMessageProgress(user);
  assert.equal(firstPromotion.promoted, true);
  assert.equal(firstPromotion.rank, 2);

  sendMessages(user, GROUP_MESSAGES_PER_AUTO_RANK - 1);
  assert.equal(user.rank, 2);
  assert.equal(recordGroupMessageProgress(user).rank, 3);
});

test('automatic progress never downgrades legacy/manual ranks and does not alter manually assigned top ranks', () => {
  const legacy = { rank: 7, xpMessageCount: 0 };
  assert.equal(recordGroupMessageProgress(legacy).rank, 7);
  const senior = { rank: 45, xpMessageCount: 0 };
  const seniorResult = sendMessages(senior, 1_000);
  assert.equal(senior.rank, 45);
  assert.equal(seniorResult.promoted, false);

  const developer = { rank: 20, xpMessageCount: 0 };
  sendMessages(developer, 1_000, { allowAutomaticRank: false });
  assert.equal(developer.rank, 20);
  assert.equal(developer.xpMessageCount, 1_000);
});

test('message activity never grants a rank above the non-privileged automatic ceiling', () => {
  const user = { rank: 1, xpMessageCount: 0, xp: 0 };
  const result = sendMessages(user, GROUP_MESSAGES_PER_AUTO_RANK * (MAX_AUTOMATIC_RANK - 1));
  assert.equal(user.rank, MAX_AUTOMATIC_RANK);
  assert.equal(result.promoted, true);
  const afterCeiling = sendMessages(user, GROUP_MESSAGES_PER_AUTO_RANK * 20);
  assert.equal(user.rank, MAX_AUTOMATIC_RANK);
  assert.equal(afterCeiling.promoted, false);
  assert.ok(user.rank < 45, 'message activity cannot reach ranks that have promotion privileges');
});

test('group-message XP increments without overwriting XP earned by other systems', () => {
  const user = { rank: 1, xpMessageCount: 9, xp: 37 };
  const result = recordGroupMessageProgress(user);
  assert.equal(result.xp, 38);
  assert.equal(user.xp, 38);
  assert.equal(user.xpMessageCount, 10);

  recordGroupMessageProgress(user);
  assert.equal(user.xp, 38, 'messages between XP milestones do not add extra XP');
});
