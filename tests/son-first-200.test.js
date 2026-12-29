import test from 'node:test';
import assert from 'node:assert/strict';
import { SON_FIRST_100 } from '../whatsapp-bot/commands/main/first100.js';
import { SON_SECOND_100, resolveSonSecond100Command } from '../whatsapp-bot/commands/main/second100.js';

test('SON BOT first 200 requested commands are exactly 200 unique entries in order', () => {
  assert.equal(SON_FIRST_100.length, 100);
  assert.equal(SON_SECOND_100.length, 100);
  const all = [...SON_FIRST_100, ...SON_SECOND_100];
  assert.equal(all.length, 200);
  assert.equal(new Set(all).size, 200);
  assert.equal(SON_SECOND_100[0], '.المتجر');
  assert.equal(SON_SECOND_100[24], '.مخزني');
  assert.equal(SON_SECOND_100[25], '.وظائف');
  assert.equal(SON_SECOND_100[49], '.فرص العمل');
  assert.equal(SON_SECOND_100[50], '.المزرعة');
  assert.equal(SON_SECOND_100[74], '.سجل المزرعة');
  assert.equal(SON_SECOND_100[75], '.الالعاب');
  assert.equal(SON_SECOND_100[99], '.قواعد اللعبة');
});

test('SON BOT second-100 resolver handles multi-word commands and arguments', () => {
  assert.equal(resolveSonSecond100Command('.شراء بذور قمح 3'), '.شراء بذور');
  assert.equal(resolveSonSecond100Command('.شراء من لاعب 123'), '.شراء من لاعب');
  assert.equal(resolveSonSecond100Command('.مقابلة عمل مهندس'), '.مقابلة عمل');
  assert.equal(resolveSonSecond100Command('.حجر ورقة مقص حجر'), '.حجر ورقة مقص');
});
