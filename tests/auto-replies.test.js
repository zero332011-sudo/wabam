import test from 'node:test';
import assert from 'node:assert/strict';
import { findSocialReply, normalizeSocialMessage } from '../whatsapp-bot/commands/main/autoReplies.js';

test('normalizes Arabic spelling, diacritics and punctuation', () => {
  assert.equal(normalizeSocialMessage('السَّلَامُ عَلَيْكُمْ!!!'), 'السلام عليكم');
});

test('answers common greetings and religious greetings', () => {
  for (const message of ['السلام عليكم', 'السَّلَامُ عَلَيْكُم', 'صباح الخير', 'مساء الورد', 'أهلاً وسهلاً']) {
    assert.ok(findSocialReply(message), 'expected a reply for: ' + message);
  }
  assert.match(findSocialReply('السلام عليكم').text, /وعليكم السلام/);
});

test('answers thanks, welcome, apologies and polite conversation', () => {
  for (const message of ['شكرا', 'عفوا', 'العفو', 'معلش', 'حقك عليا', 'عامل ايه', 'الحمد لله', 'تصبح على خير', 'مع السلامة']) {
    assert.ok(findSocialReply(message), 'expected a reply for: ' + message);
  }
});

test('answers occasions, encouragement, prayers and condolences', () => {
  for (const message of ['جمعة مباركة', 'آمين', 'مبروك', 'بالتوفيق', 'عيد مبارك', 'رمضان كريم', 'البقاء لله']) {
    assert.ok(findSocialReply(message), 'expected a reply for: ' + message);
  }
});

test('does not answer commands, empty text or unrelated sentences', () => {
  for (const message of ['', '.اوامر', 'ممكن تساعدني في المشروع؟', 'السلام عليكم، عندي سؤال طويل']) {
    assert.equal(findSocialReply(message), null);
  }
});

test('answers Egyptian colloquial phrases without treating commands as greetings', () => {
  for (const message of ['الدنيا ايه؟', 'عاش يا بوت', 'اشطا', 'نورت', 'بالهنا والشفا', 'استنى', 'أنا رجعت']) {
    assert.ok(findSocialReply(message), 'expected a reply for: ' + message);
  }
  assert.equal(findSocialReply('.اشطا'), null);
});

test('answers new Egyptian phrases but never dotted commands', () => {
  for (const phrase of ['أنا وصلت', 'أنا زهقان', 'فينك يا بوت', 'خلصت المذاكرة', 'يلا بينا', 'شكرا يا بوت']) {
    assert.ok(findSocialReply(phrase), phrase);
    assert.equal(findSocialReply('.' + phrase), null);
  }
});
