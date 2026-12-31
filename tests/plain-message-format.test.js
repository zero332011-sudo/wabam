import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BOT_APPEARANCES, ensureSingleSonFooter, formatTelegramMessage, formatWhatsAppCommandContent, normalizeEgyptianReply, readBotMessageTheme } from '../src/bot-message-theme.js';

test('Telegram messages remove quote markers and keep the message body', () => {
  const formatted = formatTelegramMessage('> Hello');
  assert.match(formatted, /Hello/);
  assert.doesNotMatch(formatted, /^>/m);
  assert.match(formatted, /SON BOT/);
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

test('formatters keep exactly one SON signature and preserve the signature style selected by the command', () => {
  const plain = '_⌬ ULTRA ⏤͟͟͞͞ SON⃝⃕🐉𝆺𝅥_';
  const bold = '_⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_';
  const telegram = formatTelegramMessage('رد\n' + plain + '\n' + bold + '\n' + plain);
  // Every formatter collapses repeated signatures into the single canonical SON footer.
  assert.equal(telegram.split(bold).length - 1, 1);
  assert.equal(telegram.split(plain).length - 1, 0);
  const whatsapp = formatWhatsAppCommandContent({ text: 'رد\n' + plain + '\n' + plain }, {}, true);
  assert.equal(whatsapp.text.split(bold).length - 1, 1);
  assert.equal(whatsapp.text.split(plain).length - 1, 0);
});

test('ensureSingleSonFooter removes duplicates and selects the hub or normal reply style', () => {
  const plain = '⌬ ULTRA ⏤͟͟͞͞ SON⃝⃕🐉𝆺𝅥';
  const bold = '⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥';
  const input = 'رد\\n' + plain + '\\n' + bold + '\\n' + plain;
  const hub = ensureSingleSonFooter(input, 'plain');
  assert.equal(hub.split(plain).length - 1, 1);
  assert.equal(hub.split(bold).length - 1, 0);
  const reply = ensureSingleSonFooter(input, 'bold');
  assert.equal(reply.split(bold).length - 1, 1);
  assert.equal(reply.split(plain).length - 1, 0);
});

test('Egyptian reply normalization handles common bot phrases without changing commands or dynamic values', () => {
  const reply = normalizeEgyptianReply('لا توجد نتيجة. يرجى أرسلها إلى user@example.com. .مساعدة 42');
  assert.equal(reply, 'مفيش نتيجة. من فضلك ابعتها إلى user@example.com. .مساعدة 42');
});

test('WhatsApp formatting applies the Egyptian wording policy to text and captions', () => {
  const formatted = formatWhatsAppCommandContent({ text: 'لا يمكن تنفيذ الأمر حاليًا', caption: 'أرسل صورة' }, {}, true);
  assert.match(formatted.text, /مينفعش تشغيل الأمر دلوقتي/);
  assert.match(formatted.caption, /ابعت صورة/);
});

test('Egyptian policy covers common formal wording across menus and status messages', () => {
  const reply = normalizeEgyptianReply('اختر هذا الخيار فقط. هذه البيانات غير متاحة حاليًا، حاول مرة أخرى لاحقًا.');
  assert.equal(reply, 'اختار الخيار ده بس. البيانات دي مش موجودة دلوقتي، حاول تاني بعد كده.');
});
