import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTelegramMessage } from '../src/bot-message-theme.js';

test('Telegram messages remove quote markers and normalize decorative Unicode letters', () => {
  const formatted = formatTelegramMessage('> 𝐇𝐞𝐥𝐥𝐨');
  assert.match(formatted, /Hello/);
  assert.doesNotMatch(formatted, /𝐇𝐞𝐥𝐥𝐨/);
  assert.doesNotMatch(formatted, />\\s*Hello/);
});
