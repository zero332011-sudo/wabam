import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCodeEntries, isRootCodeDeveloper, normalizeDeveloperNumber, normalizeCodeKey, resolveCodeEntry } from '../whatsapp-bot/commands/developer/sourceCode.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('source code catalog only points to existing allowlisted project files', () => {
  const entries = getCodeEntries();
  assert.ok(entries.length >= 15);
  for (const entry of entries) {
    assert.ok(entry.files.length > 0);
    for (const file of entry.files) {
      assert.equal(file.includes('..'), false);
      assert.ok(fs.statSync(path.join(root, file)).isFile(), file);
      assert.equal(/(^|\/)(\.env|sessions?|auth|credentials?)(\/|\.|$)/i.test(file), false);
    }
  }
});

test('chess source command resolves the HTML page and chess engine files', () => {
  const chess = resolveCodeEntry('شطرنج');
  assert.ok(chess);
  assert.ok(chess.files.includes('games-app/public/chess.html'));
  assert.ok(chess.files.includes('whatsapp-bot/games/chess.js'));
});

test('command aliases normalize Arabic spelling and spaces', () => {
  assert.equal(normalizeCodeKey('الأنمي'), normalizeCodeKey('الانمي'));
  assert.equal(resolveCodeEntry('خمن'), resolveCodeEntry('خمن شخصية'));
  assert.equal(resolveCodeEntry('غير موجود'), null);
});

test('only the configured original developer can export source files', () => {
  assert.equal(isRootCodeDeveloper('201001234567@s.whatsapp.net', '01001234567'), true);
  assert.equal(isRootCodeDeveloper('201009999999@s.whatsapp.net', '01001234567'), false);
  assert.equal(isRootCodeDeveloper('201001234567@s.whatsapp.net', ''), false);
  assert.equal(normalizeDeveloperNumber('00201001234567'), '201001234567');
});

test('Arabic game code shortcuts resolve to the correct dedicated source sections', () => {
  assert.equal(resolveCodeEntry('الألعاب').key, 'الألعاب');
  assert.equal(resolveCodeEntry('شطرنج').key, 'شطرنج');
  assert.equal(resolveCodeEntry('يوغي').key, 'يوغي');
  assert.ok(resolveCodeEntry('يوغي').files.includes('whatsapp-bot/games/html/yugioh-whatsapp.html'));
  assert.ok(getCodeEntries().every(entry => /[\u0600-\u06FF]/.test(entry.title)));
});
