import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTelegramMessage } from '../src/bot-message-theme.js';

test('Telegram messages normalize decorative Unicode letters to ordinary text', () => {
  const formatted = formatTelegramMessage('𝐇𝐞𝐥𝐥𝐨');
  assert.match(formatted, /Hello/);
  assert.doesNotMatch(formatted, /𝐇𝐞𝐥𝐥𝐨/);
});
