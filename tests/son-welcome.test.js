import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSonWelcomeMessage } from '../src/son-welcome.js';

test('SON welcome uses the real dynamic command count, developer name and uptime', () => {
  const message = buildSonWelcomeMessage({
    displayName: 'Player One',
    date: new Date('2026-12-23T08:00:00.000Z'),
    uptimeSeconds: 3661,
    commandCount: 501,
    developerName: 'SON DEV',
    developerContactNumber: '01000000000',
    developerContactMessage: 'Welcome to SON'
  });
  assert.match(message, /SON BOT/);
  assert.match(message, /أهلاً بيك يا Player One/);
  assert.match(message, /عدد الأوامر.*501/);
  assert.match(message, /المطور.*SON DEV/);
  assert.match(message, /مدة التشغيل.*01:01:01/);
  assert.match(message, /01000000000/);
});

test('SON welcome sanitizes names and omits an empty contact number', () => {
  const message = buildSonWelcomeMessage({ displayName: 'Name\n@evil', developerName: 'Dev\nName', developerContactNumber: '' });
  assert.doesNotMatch(message, /@evil/);
  assert.match(message, /المطور.*Dev Name/);
  assert.doesNotMatch(message, /📞 المطور:/);
});
