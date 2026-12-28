import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapTubeFormatSelector, getSnapTubeQualityProfile, normalizeSnapTubeQuality } from '../whatsapp-bot/system/snapTubeEngine.js';

test('SnapTube-inspired quality presets normalize Arabic names and resolutions', () => {
  assert.equal(normalizeSnapTubeQuality('عالية'), 'high');
  assert.equal(normalizeSnapTubeQuality('4K'), '2160p');
  assert.equal(normalizeSnapTubeQuality('720p'), '720p');
  assert.equal(normalizeSnapTubeQuality('999p'), null);
  assert.equal(getSnapTubeQualityProfile('720p').maxHeight, 720);
});

test('video format selector respects requested maximum height and bounded file size', () => {
  const result = buildSnapTubeFormatSelector({ kind: 'video', quality: '720p', maxFileSize: '18M' });
  assert.match(result.selector, /height<=720/);
  assert.match(result.selector, /filesize<18M/);
  assert.doesNotMatch(result.selector, /height<=1080/);
});

test('automatic video and audio selection retain safe fallbacks', () => {
  const video = buildSnapTubeFormatSelector({ kind: 'video', quality: 'auto', maxFileSize: '18M' });
  const audio = buildSnapTubeFormatSelector({ kind: 'audio', quality: 'medium', maxFileSize: '12M' });
  assert.match(video.selector, /best\[filesize<18M\]/);
  assert.match(audio.selector, /bestaudio/);
  assert.equal(audio.audioQuality, '5');
  assert.throws(() => buildSnapTubeFormatSelector({ kind: 'image' }), /UNSUPPORTED_MEDIA_KIND/);
});
