import test from 'node:test';
import assert from 'node:assert/strict';
import { DAILY_WHATSAPP_LINK_LIMIT, cairoDayKey, getDailyLinkUsage, recordSuccessfulWhatsAppLink } from '../src/install-account-policy.js';

test('new accounts receive three successful WhatsApp links per Cairo day', () => {
  const account = {};
  assert.deepEqual(getDailyLinkUsage(account, Date.parse('2026-12-24T08:00:00Z')), {
    day: cairoDayKey(Date.parse('2026-12-24T08:00:00Z')), limit: 3, used: 0, remaining: 3
  });
  recordSuccessfulWhatsAppLink(account, '201000000001', Date.parse('2026-12-24T08:00:00Z'));
  recordSuccessfulWhatsAppLink(account, '201000000002', Date.parse('2026-12-24T08:00:00Z'));
  const usage = recordSuccessfulWhatsAppLink(account, '201000000003', Date.parse('2026-12-24T08:00:00Z'));
  assert.equal(usage.used, DAILY_WHATSAPP_LINK_LIMIT);
  assert.equal(usage.remaining, 0);
  assert.throws(() => recordSuccessfulWhatsAppLink(account, '201000000004', Date.parse('2026-12-24T08:00:00Z')), /limit reached/);
});

test('unused daily quota does not accumulate into the next Cairo day', () => {
  const account = {};
  recordSuccessfulWhatsAppLink(account, '201000000001', Date.parse('2026-12-24T08:00:00Z'));
  const nextDay = getDailyLinkUsage(account, Date.parse('2026-12-25T08:00:00Z'));
  assert.equal(nextDay.used, 0);
  assert.equal(nextDay.remaining, 3);
});

test('failed attempts do not consume quota and duplicate account entries do not count twice', () => {
  const account = {};
  assert.equal(getDailyLinkUsage(account).used, 0);
  recordSuccessfulWhatsAppLink(account, '201000000001');
  const duplicate = recordSuccessfulWhatsAppLink(account, '201000000001');
  assert.equal(duplicate.used, 1);
  assert.equal(account.whatsappNumbers.length, 1);
});

test('Cairo day boundary follows Africa/Cairo rather than server UTC', () => {
  assert.notEqual(cairoDayKey(Date.parse('2026-12-24T21:30:00Z')), cairoDayKey(Date.parse('2026-12-24T22:30:00Z')));
});
