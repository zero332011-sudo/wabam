import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGamesInlineHtml } from '../whatsapp-bot/games/chess.js';

test('inline game HTML resolves app resources against the hosted SON Games origin', () => {
  const html = buildGamesInlineHtml('<!doctype html><html><head><title>Games</title></head><body></body></html>', 'chess');
  assert.match(html, /<base href="https:\/\/son\.fadehost\.app\/">/);
  assert.match(html, /window\.SON_INLINE_GAME="chess"/);
  assert.match(html, /SON_INLINE_MODE=true/);
  assert.match(html, /<title>Games<\/title>/);
});

test('inline game HTML only accepts synchronized room game identifiers', () => {
  assert.match(buildGamesInlineHtml('<html><head></head><body></body></html>', 'yugioh'), /window\.SON_INLINE_GAME="yugioh"/);
  assert.match(buildGamesInlineHtml('<html><head></head><body></body></html>', 'yugioh'), /SON_INLINE_MODE=true/);
  assert.throws(() => buildGamesInlineHtml('<html><head></head><body></body></html>', 'not-a-game'), /غير مدعومة/);
  assert.throws(() => buildGamesInlineHtml('<html><body></body></html>', 'chess'), /head صالح/);
});

