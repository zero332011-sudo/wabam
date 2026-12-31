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

  assert.equal(await runStore('.المتجر'), true);
  assert.match(sent.at(-1).payload.text, /متجر SON BOT/);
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
  assert.equal(await runStore('.ممتلكاتي'), true);
  assert.match(sent.at(-1).payload.text, /فيلا/);
  assert.equal(await runStore('.فواتيري'), true);
  assert.match(sent.at(-1).payload.text, /فيلا/);
  assert.equal(await runStore('.إحصائيات مشترياتي'), true);
  assert.match(sent.at(-1).payload.text, /عدد عمليات الشراء: 1/);
  assert.match(sent.at(-1).payload.text, /إجمالي ما أنفقته/);
  assert.equal(await runStore('.فاتورتي'), false);

  assert.equal(await runBank('.سجل المعاملات'), true);
  const history = sent.at(-1).payload.text;
  assert.match(history, /إيداع/);
  assert.match(history, /سحب/);
  assert.match(history, /شراء متجر/);
  assert.match(history, /فيلا/);
});

test('bank overview, rewards, loan lifecycle, and interest all execute', async () => {
  const user = getUser(sender);
  user.wallet = 5000;
  user.bank = 20000;
  user.transactions = [];
  user.dailyClaims = {};
  user.bankInterestAt = 0;
  delete user.loan;
  saveDB(getDB());

  assert.equal(await runBank('.بنك'), true);
  assert.match(sent.at(-1).payload.text, /المحفظة: 5,000/);
  assert.match(sent.at(-1).payload.text, /البنك: 20,000/);
  assert.equal(await runBank('.مكافآتي'), true);
  assert.equal(await runBank('.يومي'), true);
  assert.equal(await runBank('.أسبوعي'), true);
  assert.equal(await runBank('.شهري'), true);
  assert.equal(await runBank('.أعلى رصيد'), true);
  assert.match(sent.at(-1).payload.text, /201555555551/);

  assert.equal(await runBank('.قرض'), true);
  assert.equal(await runBank('.طلب قرض 1000'), true);
  assert.equal(getUser(sender).loan.total, 1050);
  assert.equal(getUser(sender).wallet, 13750);
  assert.equal(await runBank('.قروضي'), true);
  assert.match(sent.at(-1).payload.text, /1,050/);
  assert.equal(await runBank('.سداد قرض 1050'), true);
  assert.equal(getUser(sender).loan, undefined);
  assert.equal(await runBank('.فوائد البنك'), true);
  assert.equal(await runBank('.استلام الفوائد'), true);
  assert.equal(getUser(sender).bank, 20100);
  assert.ok(getUser(sender).transactions.some(item => item.kind === 'bank-interest'));
});


test('job leaderboard, completed-task history, and rejecting an offer are distinct working actions', async () => {
  const user = getUser(sender);
  user.nickname = 'عامل اختبار';
  user.jobProfile = { jobId: 'test-role', name: 'موظف اختبار', completedTasks: 4, xp: 40 };
  user.jobTaskHistory = [{ jobName: 'موظف اختبار', title: 'مراجعة تقرير', reward: 100, xp: 10, at: Date.now() }];
  user.jobInterview = { jobId: 'test-role', passed: true, expiresAt: Date.now() + 60000 };
  user.jobApplication = { jobId: 'test-role', status: 'pending' };
  saveDB(getDB());

  assert.equal(await jobsCommand(sock, message, '.أفضل الموظفين'), true);
  assert.match(sent.at(-1).payload.text, /عامل اختبار/);
  assert.match(sent.at(-1).payload.text, /4 مهمة/);

  assert.equal(await jobsCommand(sock, message, '.سجل مهام الموظف'), true);
  assert.match(sent.at(-1).payload.text, /مراجعة تقرير/);

  delete user.jobProfile;
  saveDB(getDB());
  assert.equal(await jobsCommand(sock, message, '.رفض وظيفة'), true);
  assert.equal(getUser(sender).jobInterview, undefined);
  assert.equal(getUser(sender).jobApplication, undefined);
  assert.match(sent.at(-1).payload.text, /تم رفض عرض الوظيفة/);
});


test('mentioned-member bank transfer updates both wallets and both transaction histories', async () => {
  const recipientJid = '201555555552@s.whatsapp.net';
  const senderUser = getUser(sender);
  const recipientUser = getUser(recipientJid);
  senderUser.wallet = 900;
  recipientUser.wallet = 100;
  saveDB(getDB());
  message.message = { extendedTextMessage: { contextInfo: { mentionedJid: [recipientJid] } } };
  assert.equal(await runBank('.تحويل @201555555552 300'), true);
  assert.equal(getUser(sender).wallet, 600);
  assert.equal(getUser(recipientJid).wallet, 400);
  assert.equal(getUser(sender).transactions.at(-1).kind, 'تحويل صادر');
  assert.equal(getUser(recipientJid).transactions.at(-1).kind, 'تحويل وارد');
  assert.match(sent.at(-1).payload.text, /تم تحويل/);
  message.message = undefined;
});
