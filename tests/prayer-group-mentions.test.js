import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGroupMentionData } from '../whatsapp-bot/commands/prayer/prayer.js';

test('group prayer mention payload includes each member once and excludes the bot', () => {
  const payload = buildGroupMentionData([
    { id: '10001@lid', phoneNumber: '201000000001' },
    { id: '201000000002@s.whatsapp.net' },
    { id: '201000000001@s.whatsapp.net', lid: '10001@lid' },
    { id: '10004@lid' },
    { id: '10003@lid', phoneNumber: '201000000003' }
  ], ['201000000003@s.whatsapp.net', '10003@lid']);
  assert.deepEqual(payload.mentions, ['201000000001@s.whatsapp.net', '201000000002@s.whatsapp.net', '10004@lid']);
  assert.match(payload.suffix, /@201000000001/);
  assert.match(payload.suffix, /@201000000002/);
  assert.match(payload.suffix, /@10004/);
  assert.doesNotMatch(payload.suffix, /@10001\b|@10003\b|@201000000003/);
});
