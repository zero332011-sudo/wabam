import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Yu-Gi-Oh is registered as a two-player synchronized room game', () => {
  const server = read('games-app/server.js');
  const app = read('games-app/public/play.html');
  const bot = read('whatsapp-bot/games/chess.js');
  const commands = read('whatsapp-bot/commands/games/games.js');
  assert.match(server, /ROOM_GAMES = new Set\(\[[^\]]*'yugioh'/);
  assert.match(server, /\['chess', 'xo', 'duel', 'yugioh'\]\.includes\(game\)/);
  assert.match(server, /body\.action === 'yugioh-deck'/);
  assert.match(server, /body\.action === 'yugioh-rematch'/);
  assert.match(server, /yugioh-summon/);
  assert.match(server, /yugioh-attack/);
  assert.match(server, /yugioh-end-turn/);
  assert.match(app, /<option value="yugioh">/);
  assert.match(app, /son-yugioh-room/);
  assert.match(bot, /'spy', 'yugioh'/);
  assert.match(commands, /includes\(cmd\).*sendGamesHtmlApp\(sock, jid, m, 'yugioh', gameOptions\(opponent, '\.يوغي'\)\)/s);
});

test('embedded Yu-Gi-Oh client keeps deck builder and uses room-authoritative actions', () => {
  const html = read('games-app/public/yugioh.html');
  assert.match(html, /window\.SON_YUGIOH_DECK=deck/);
  assert.match(html, /son-yugioh-room/);
  assert.match(html, /yugioh-deck/);
  assert.match(html, /yugioh-summon/);
  assert.match(html, /yugioh-set/);
  assert.match(html, /yugioh-attack/);
  assert.match(html, /yugioh-end-turn/);
  assert.match(html, /yugioh-rematch/);
  assert.match(html, /بطاقة من يدك/);
});
