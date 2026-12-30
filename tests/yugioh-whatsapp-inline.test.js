import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('WhatsApp Yu-Gi-Oh board is self-contained and has no SON website/API dependency', () => {
  const html = read('whatsapp-bot/games/html/yugioh-whatsapp.html');
  assert.match(html, /SON — لوحة يوغي أوه/);
  for (const preset of ['yugi', 'kaiba', 'joey', 'bakura', 'darkbakura']) {
    assert.match(html, new RegExp('data-preset="' + preset + '"'));
  }
  assert.match(html, /ابدأ ضد الكمبيوتر/);
  assert.doesNotMatch(html, /son\.fadehost\.app|api\/yugioh|fetch\s*\(|postMessage|parent\.|canonical|play\.html|index\.html/i);
  const script = html.match(/<script>([\s\S]*?)<\/script>/i)?.[1];
  assert.ok(script, 'inline game script exists');
  assert.doesNotThrow(() => new vm.Script(script), 'inline game script parses');
});

test('WhatsApp .يوغي command supports solo and mentioned-opponent room modes', () => {
  const commands = read('whatsapp-bot/commands/games/games.js');
  const commandModule = read('whatsapp-bot/commands/games/yugioh.js');
  const sender = read('whatsapp-bot/games/chess.js');
  assert.match(commands, /sendGamesHtmlApp\(sock, jid, m, 'yugioh', gameOptions\(opponent, '\.يوغي'\)\)/);
  assert.match(commands, /isYugiohCommand\(cmd, trimmed\)/);
  assert.match(commandModule, /export function isYugiohCommand/);
  assert.match(sender, /GAME_APP_PATH/);
  assert.match(sender, /selected === 'site'/);
  assert.match(sender, /SON_INLINE_MULTIPLAYER/);
  assert.match(sender, /son-challenge/);
});

test('WhatsApp Yu-Gi-Oh board contains the compact five-zone duel mat layout', () => {
  const html = read('whatsapp-bot/games/html/yugioh-whatsapp.html');
  assert.match(html, /id="son-whatsapp-arena-v2"/);
  assert.match(html, /grid-template-columns:minmax\(22px,0\.55fr\).*minmax\(0,5fr\)/);
  assert.match(html, /content:'DP → SP → M1 → BP → M2 → EP'/);
  assert.match(html, /overflow-x:auto!important/);
  assert.match(html, /clamp\(48px,15vw,68px\)/);
  for (const zone of ['enemyMonster', 'enemySpell', 'myMonster', 'mySpell']) assert.match(html, new RegExp('id="' + zone + '"'));
  assert.match(html, /وحوش الخصم/);
  assert.match(html, /سحر \/ فخ الخصم/);
  assert.match(html, /خانات وحوشك/);
  assert.match(html, /سحر \/ فخك/);
});
