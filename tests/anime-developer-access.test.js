import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../whatsapp-bot/commands/anime/anime.js', import.meta.url), 'utf8');

test('root developer opens anime publishing without publisher password', () => {
  assert.match(source, /if \(isDeveloper\(sender\)\)\s*\{[\s\S]*?animePublisherSessions\.set\(String\(sender\), Date\.now\(\) \+ 30 \* 60 \* 1000\)/);
  assert.match(source, /selections\.set\(jid \+ ':' \+ sender, \{ step: 'anime-publisher-password' \}\)/);
  assert.match(source, /const expected = readAnimePublisherPassword\(\)/);
});
