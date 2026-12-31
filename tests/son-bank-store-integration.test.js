import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-bank-store-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, getUser, saveDB } = await import('../whatsapp-bot/database/db.js');
const { catalogCommand } = await import('../whatsapp-bot/commands/main/catalogCommands.js');
const { storeCommand } = await import('../whatsapp-bot/commands/economy/store.js');
const { jobsCommand } = await import('../whatsapp-bot/commands/economy/jobs.js');

const sender = '201555555551@s.whatsapp.net';
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return { key: { id: 'BANK-' + sent.length } }; } };
const message = { key: { remoteJid: sender, id: 'bank-store-test' } };
const runBank = command => catalogCommand(sock, message, command);
const runStore = command => storeCommand(sock, message, command);

test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('bank deposits and withdrawals fund store purchases and every action appears in transaction history', async () => {
  const user = getUser(sender);
  user.wallet = 1000;
  user.bank = 500000;
  saveDB(getDB());

  assert.equal(await runBank('.إيداع 500'), true);
  assert.equal(getUser(sender).wallet, 500);
  assert.equal(getUser(sender).bank, 500500);

  assert.equal(await runBank('.سحب 1000'), true);
  assert.equal(getUser(sender).wallet, 1500);
  assert.equal(getUser(sender).bank, 499500);

  assert.equal(await runStore('.شراء villa'), true);
  assert.equal(getUser(sender).pendingStorePurchase?.id, 'villa');
  assert.equal(await runStore('store:yes:villa'), true);
  assert.equal(getUser(sender).properties.villa, 1);
  assert.equal(getUser(sender).wallet, 0);
  assert.equal(getUser(sender).bank, 51000);

  assert.equal(await runBank('.سجل المعاملات'), true);
  const history = sent.at(-1).payload.text;
  assert.match(history, /إيداع/);
  assert.match(history, /سحب/);
  assert.match(history, /شراء متجر/);
  assert.match(history, /فيلا/);
});


test('missing store catalogue commands show purchase history and inventory summary', async () => {
  const user = getUser(sender);
  user.purchaseHistory = [{ itemId: 'car', price: 350000, at: Date.now() }];
  user.properties = { car: 2, villa: 1 };
  saveDB(getDB());
  assert.equal(await runStore('.مشتريات'), true);
  assert.match(sent.at(-1).payload.text, /سيارة رياضية/);
  assert.match(sent.at(-1).payload.text, /350,000/);
  assert.equal(await runStore('.مخزني'), true);
  assert.match(sent.at(-1).payload.text, /مركبات: 2 قطعة/);
  assert.match(sent.at(-1).payload.text, /عقارات: 1 قطعة/);
  assert.match(sent.at(-1).payload.text, /إجمالي القطع: 3/);
});

test('فرص العمل lists only roles unlocked by the member rank', async () => {
  const user = getUser(sender);
  user.rank = 3;
  saveDB(getDB());
  assert.equal(await jobsCommand(sock, message, '.فرص العمل'), true);
  const output = sent.at(-1).payload.text;
  assert.match(output, /موظف مكتبي/);
  assert.match(output, /محاسب/);
  assert.match(output, /مهندس/);
  assert.doesNotMatch(output, /مدير شركة/);
});
