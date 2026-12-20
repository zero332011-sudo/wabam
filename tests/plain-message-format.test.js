import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTelegramMessage, formatWhatsAppCommandContent } from '../src/bot-message-theme.js';

test('Telegram messages normalize decorative Unicode letters to ordinary text', () => {
  assert.equal(formatTelegramMessage('Hello'), '𝐇𝐞𝐥𝐥𝐨');
});
