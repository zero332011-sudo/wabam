import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SON_COMMAND_CATALOG, SON_COMMAND_COUNT } from '../whatsapp-bot/commands/main/commandCatalog.js';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'son-knowledge-'));
process.env.DATA_DIR = temp;
process.env.DB_FILE = path.join(temp, 'data.json');
const { getDB, saveDB } = await import('../whatsapp-bot/database/db.js');
const { SON_IMPLEMENTED_COMMANDS } = await import('../whatsapp-bot/commands/main/general.js');
const { SON_KNOWLEDGE_ADMIN_COMMANDS, sonKnowledgeAdminCommand } =
  await import('../whatsapp-bot/commands/knowledge/sonKnowledgeAdminCommands.js');

const admin = '202000000001@s.whatsapp.net';
const user = '202000000002@s.whatsapp.net';
getDB().ownerJids.push(admin);
saveDB(getDB());
const sent = [];
const sock = { sendMessage: async (jid, payload) => { sent.push({ jid, payload }); return {}; } };
async function run(sender, command) {
  const handled = await sonKnowledgeAdminCommand(sock, { key: { remoteJid: sender } }, command);
  assert.equal(handled, true, command + ' should be handled');
  return sent.at(-1).payload.text;
}
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));

test('all 25 section 38 knowledge commands are registered and routed', () => {
  const section = SON_COMMAND_CATALOG.find(item => item.id === 'section-38');
  assert.ok(section);
  assert.equal(section.commands.length, 25);
  assert.equal(SON_KNOWLEDGE_ADMIN_COMMANDS.length, 25);
  for (const command of section.commands) {
    assert.ok(SON_KNOWLEDGE_ADMIN_COMMANDS.includes(command), command + ' must have a knowledge implementation');
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command + ' must be registered as implemented');
  }
  assert.equal(SON_COMMAND_COUNT, 2027);
});

test('ordinary members cannot create, edit, delete, approve, publish, archive, or review knowledge content', async () => {
  const beforeArticles = getDB().sonKnowledgeArticles.length;
  const beforeCategories = getDB().sonKnowledgeCategories.length;
  const commands = [
    '.إضافة مقال محاولة||محتوى',
    '.مسودة مقال محاولة||محتوى',
    '.تعديل مقال KB-NOT-FOUND|عنوان|محتوى',
    '.حذف مقال KB-NOT-FOUND',
    '.تصنيف جديد تصنيف غير مصرح',
    '.ربط مقال بتصنيف KB-NOT-FOUND|CAT-NOT-FOUND',
    '.مراجعة اقتراح مقال SUG-NOT-FOUND|قبول',
    '.اعتماد مقال KB-NOT-FOUND',
    '.رفض مقال KB-NOT-FOUND',
    '.نشر مقال KB-NOT-FOUND',
    '.أرشفة مقال KB-NOT-FOUND',
    '.إضافة سؤال شائع سؤال؟|إجابة'
  ];
  for (const command of commands) {
    assert.match(await run(user, command), /إدارة قاعدة المعرفة متاحة للمطور فقط/);
  }
  assert.equal(getDB().sonKnowledgeArticles.length, beforeArticles);
  assert.equal(getDB().sonKnowledgeCategories.length, beforeCategories);
});

test('knowledge articles support drafts, approval, publishing, search, ratings, and suggestions', async () => {
  await run(admin, '.تصنيف جديد التقنية');
  const categoryId = getDB().sonKnowledgeCategories[0].id;
  assert.match(await run(admin, '.تصنيفات المعرفة'), /التقنية/);

  const draft = await run(admin, '.إضافة مقال أساسيات JavaScript|' + categoryId + '|مقدمة عن البرمجة والجافاسكربت');
  const articleId = draft.match(/KB-[A-Z0-9-]+/)?.[0];
  assert.ok(articleId);
  assert.match(await run(user, '.قاعدة المعرفة'), /لا توجد مقالات منشورة/);
  await run(admin, '.اعتماد مقال ' + articleId);
  await run(admin, '.نشر مقال ' + articleId);

  assert.match(await run(user, '.عرض مقال ' + articleId), /مقدمة عن البرمجة/);
  assert.match(await run(user, '.بحث المقالات JavaScript'), /أساسيات JavaScript/);
  assert.match(await run(user, '.مقالات حديثة'), /أساسيات JavaScript/);
  assert.match(await run(user, '.مقالات شائعة'), /أساسيات JavaScript/);
  await run(user, '.تقييم مقال ' + articleId + '|5|شرح واضح');
  assert.match(await run(user, '.مقالات مفيدة'), /أساسيات JavaScript/);

  const suggestion = await run(user, '.اقتراح تعديل مقال ' + articleId + '|إضافة مثال تطبيقي');
  const suggestionId = suggestion.match(/SUG-[A-Z0-9-]+/)?.[0];
  assert.ok(suggestionId);
  await run(admin, '.مراجعة اقتراح مقال ' + suggestionId + '|قبول');
  assert.equal(getDB().sonKnowledgeArticles[0].suggestions.length, 1);

  await run(admin, '.تعديل مقال ' + articleId + '|أساسيات JavaScript المحدثة|محتوى محدث عن البرمجة');
  assert.match(await run(user, '.عرض مقال ' + articleId), /محتوى محدث/);
  await run(admin, '.ربط مقال بتصنيف ' + articleId + '|' + categoryId);
  assert.equal(getDB().sonKnowledgeArticles[0].categoryId, categoryId);
  assert.match(await run(admin, '.سجل المقالات'), /أساسيات JavaScript المحدثة/);

  const unpublished = await run(admin, '.مسودة مقال مقال تجريبي|' + categoryId + '|محتوى تجريبي');
  const draftId = unpublished.match(/KB-[A-Z0-9-]+/)?.[0];
  assert.ok(draftId);
  await run(admin, '.اعتماد مقال ' + draftId);
  await run(admin, '.نشر مقال ' + draftId);
  await run(admin, '.أرشفة مقال ' + draftId);
  assert.equal(getDB().sonKnowledgeArticles.find(item => item.id === draftId).status, 'archived');

  const rejected = await run(admin, '.إضافة مقال مقال مرفوض||محتوى');
  const rejectedId = rejected.match(/KB-[A-Z0-9-]+/)?.[0];
  assert.ok(rejectedId);
  await run(admin, '.رفض مقال ' + rejectedId);
  assert.equal(getDB().sonKnowledgeArticles.find(item => item.id === rejectedId).status, 'rejected');
  await run(admin, '.حذف مقال ' + rejectedId);
  assert.equal(getDB().sonKnowledgeArticles.some(item => item.id === rejectedId), false);
});

test('frequently asked questions can be created, edited, listed, and deleted', async () => {
  const added = await run(admin, '.إضافة سؤال شائع كيف أستخدم البوت؟|اكتب .اوامر لعرض القائمة.');
  const faqId = added.match(/FAQ-[A-Z0-9-]+/)?.[0];
  assert.ok(faqId);
  assert.match(await run(user, '.أسئلة متكررة'), /كيف أستخدم البوت/);
  await run(admin, '.تعديل سؤال شائع ' + faqId + '|كيف أفتح الأقسام؟|اكتب .اقسام.');
  assert.match(await run(user, '.أسئلة متكررة'), /كيف أفتح الأقسام/);
  await run(admin, '.حذف سؤال شائع ' + faqId);
  assert.doesNotMatch(await run(user, '.أسئلة متكررة'), /كيف أفتح الأقسام/);
});
