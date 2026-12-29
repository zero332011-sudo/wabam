import test from 'node:test';
import assert from 'node:assert/strict';
import { SON_FIRST_100, resolveSonFirst100Command } from '../whatsapp-bot/commands/main/first100.js';

test('SON BOT first command batch contains exactly the requested first 100 unique commands', () => {
  assert.equal(SON_FIRST_100.length, 100);
  assert.equal(new Set(SON_FIRST_100).size, 100);
  assert.equal(SON_FIRST_100[0], '.اوامر');
  assert.equal(SON_FIRST_100[24], '.نسخة الأوامر');
  assert.equal(SON_FIRST_100[25], '.بروفايل');
  assert.equal(SON_FIRST_100[49], '.حذف بياناتي');
  assert.equal(SON_FIRST_100[50], '.رتب');
  assert.equal(SON_FIRST_100[74], '.إحصائيات الرتب');
  assert.equal(SON_FIRST_100[75], '.محفظة');
  assert.equal(SON_FIRST_100[99], '.كشف حساب');
  assert.ok(SON_FIRST_100.every(command => command.startsWith('.')));
});

test('SON command resolver matches multiword commands before parsing arguments', () => {
  assert.equal(resolveSonFirst100Command('.طلب قرض 1500'), '.طلب قرض');
  assert.equal(resolveSonFirst100Command('.معلومات الحساب'), '.معلومات الحساب');
  assert.equal(resolveSonFirst100Command('.تصفير خبرة'), '.تصفير خبرة');
  assert.equal(resolveSonFirst100Command('.تأكيد حذف بياناتي'), '.تأكيد حذف بياناتي');
});
