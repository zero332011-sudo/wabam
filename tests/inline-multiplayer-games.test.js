import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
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


test('WhatsApp inline command opens the selected game immediately and keeps Yu-Gi-Oh embedded', () => {
  const app = read('games-app/public/play.html');
  const yugioh = read('games-app/public/yugioh.html');
  assert.match(app, /window\.SON_INLINE_GAME \|\|/);
  assert.match(app, /yugioh\.html\?embedded=1/);
  assert.match(yugioh, /get\('embedded'\)==='1'.*backGames/s);
});
