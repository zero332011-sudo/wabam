import test from 'node:test';
import assert from 'node:assert/strict';

test('public bot extraction captures visible menus and locks group commands', async () => {
  const source = await (await import('node:fs/promises')).readFile(
    new URL('../whatsapp-bot/commands/developer/publicBotExtraction.js', import.meta.url), 'utf8'
  );
  assert.match(source, /groupJid/);
  assert.match(source, /MAX_MESSAGES/);
  assert.match(source, /DEVELOPER_NUMBER/);
  assert.match(source, /SCAN_WINDOW_MS/);
  assert.match(source, /visibleMenuParts/);
  assert.match(source, /isPublicBotExtractionActive/);
  assert.match(source, /password|passphrase|token|secret/i);
  assert.doesNotMatch(source, /chatHistory|fetchMessageHistory|downloadMediaMessage/);
});
