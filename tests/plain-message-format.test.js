import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BOT_APPEARANCES, formatTelegramMessage, readBotMessageTheme } from '../src/bot-message-theme.js';

test('Telegram messages remove quote markers and normalize decorative Unicode letters', () => {
  const formatted = formatTelegramMessage('> 𝐇𝐞𝐥𝐥𝐨');
  assert.match(formatted, /Hello/);
  assert.doesNotMatch(formatted, /𝐇𝐞𝐥𝐥𝐨/);
  assert.doesNotMatch(formatted, />\\s*Hello/);
});


test('bot appearance registry contains only the neutral SON identity', () => {
  assert.deepEqual(Object.keys(BOT_APPEARANCES), ['son']);
  const formatted = formatTelegramMessage('حالة البوت');
  assert.match(formatted, /SON BOT/);
  assert.doesNotMatch(formatted, /DRAGON BALL|NARUTO|JUJUTSU|DEMON SLAYER/i);
});

test('legacy anime appearance settings are normalized to SON', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'son-theme-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'shared'), { recursive: true });
  fs.writeFileSync(path.join(root, 'shared', 'bot-theme.json'), JSON.stringify({
    appearanceId: 'dragon-ball',
    appearanceName: 'DRAGON BALL',
    messageHeader: '🐉 DRAGON BALL',
    messageFooter: '💥 KAMEHAMEHA'
  }));
  const theme = readBotMessageTheme(root);
  assert.equal(theme.appearanceId, 'son');
  assert.equal(theme.messageHeader, BOT_APPEARANCES.son.header);
  assert.equal(theme.messageFooter, BOT_APPEARANCES.son.footer);
});
