import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';

export const SON_KNOWLEDGE_ADMIN_COMMANDS = [
  '.قاعدة المعرفة', '.إضافة مقال', '.تعديل مقال', '.حذف مقال', '.عرض مقال',
  '.بحث المقالات', '.تصنيفات المعرفة', '.تصنيف جديد', '.ربط مقال بتصنيف',
  '.مقالات شائعة', '.مقالات حديثة', '.تقييم مقال', '.مقالات مفيدة',
  '.اقتراح تعديل مقال', '.مراجعة اقتراح مقال', '.اعتماد مقال', '.رفض مقال',
  '.مسودة مقال', '.نشر مقال', '.أرشفة مقال', '.سجل المقالات',
  '.أسئلة متكررة', '.إضافة سؤال شائع', '.تعديل سؤال شائع', '.حذف سؤال شائع'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 3000);
const split = value => String(value || '').split('|').map(clean);
const makeId = prefix => prefix + '-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const articleById = (db, value) => db.sonKnowledgeArticles.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const categoryById = (db, value) => db.sonKnowledgeCategories.find(item =>
  item.id.toLowerCase() === String(value || '').toLowerCase() || item.name.toLowerCase() === String(value || '').toLowerCase());
const faqById = (db, value) => db.sonKnowledgeFaq.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const suggestionById = (db, value) => db.sonKnowledgeSuggestions.find(item => item.id.toLowerCase() === String(value || '').toLowerCase());
const average = article => {
  const ratings = article.ratings || [];
  return ratings.length ? (ratings.reduce((sum, item) => sum + item.rating, 0) / ratings.length).toFixed(1) : 'لا يوجد';
};

export async function sonKnowledgeAdminCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_KNOWLEDGE_ADMIN_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonKnowledgeArticles ||= [];
  db.sonKnowledgeCategories ||= [];
  db.sonKnowledgeSuggestions ||= [];
  db.sonKnowledgeFaq ||= [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const admin = isDeveloper(sender) || isOwner(sender);
  const needAdmin = async () => {
    if (admin) return true;
    await send('⛔ إدارة قاعدة المعرفة متاحة للمطور فقط.');
    return false;
  };

  if (command === '.قاعدة المعرفة' || command === '.مقالات حديثة' || command === '.مقالات شائعة' || command === '.مقالات مفيدة') {
    const published = db.sonKnowledgeArticles.filter(item => item.status === 'published');
    let rows = [...published];
    if (command === '.مقالات حديثة') rows.sort((a, b) => b.createdAt - a.createdAt);
    else if (command === '.مقالات شائعة') rows.sort((a, b) => Number(b.views || 0) - Number(a.views || 0));
    else if (command === '.مقالات مفيدة') rows = rows.filter(item => {
      const rating = Number(average(item));
      return Number.isFinite(rating) && rating >= 4;
    }).sort((a, b) => Number(average(b)) - Number(average(a)));
    else rows.sort((a, b) => b.updatedAt - a.updatedAt);
    await send('📚 『 ' + command.slice(1) + ' 』\n' + (rows.length
      ? rows.slice(0, 25).map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.title +
        ' — المشاهدات: ' + (item.views || 0) + ' — التقييم: ' + average(item)).join('\n')
      : 'لا توجد مقالات منشورة في هذه القائمة.'));
    return true;
  }

  if (command === '.إضافة مقال' || command === '.مسودة مقال') {
    if (!(await needAdmin())) return true;
    const [title, categoryName, content] = split(args);
    if (!title || !content) { await send('استخدم: ' + command + ' عنوان المقال|التصنيف (اختياري)|المحتوى'); return true; }
    const category = categoryName ? categoryById(db, categoryName) : null;
    if (categoryName && !category) { await send('❌ التصنيف غير موجود. راجع .تصنيفات المعرفة أو أنشئه أولًا.'); return true; }
    const status = command === '.مسودة مقال' ? 'draft' : 'pending';
    const article = { id: makeId('KB'), title, content, categoryId: category?.id || null,
      status, author: sender, views: 0, ratings: [], suggestions: [], createdAt: Date.now(), updatedAt: Date.now() };
    db.sonKnowledgeArticles.push(article);
    await persist('✅ تم حفظ المقال.\nالمعرّف: ' + article.id + '\nالحالة: ' + status);
    return true;
  }

  if (command === '.تصنيفات المعرفة') {
    await send('🗂️ 『 تصنيفات المعرفة 』\n' + (db.sonKnowledgeCategories.length
      ? db.sonKnowledgeCategories.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.name).join('\n')
      : 'لا توجد تصنيفات بعد.'));
    return true;
  }

  if (command === '.تصنيف جديد') {
    if (!(await needAdmin())) return true;
    if (!args) { await send('استخدم: .تصنيف جديد اسم التصنيف'); return true; }
    if (db.sonKnowledgeCategories.some(item => item.name.toLowerCase() === args.toLowerCase())) {
      await send('هذا التصنيف موجود بالفعل.'); return true;
    }
    const category = { id: makeId('CAT'), name: args, createdBy: sender, createdAt: Date.now() };
    db.sonKnowledgeCategories.push(category);
    await persist('✅ تم إنشاء التصنيف ' + category.name + '. المعرّف: ' + category.id);
    return true;
  }

  if (command === '.بحث المقالات') {
    const query = args.toLowerCase();
    if (!query) { await send('استخدم: .بحث المقالات كلمة البحث'); return true; }
    const rows = db.sonKnowledgeArticles.filter(item => item.status === 'published' &&
      (item.title.toLowerCase().includes(query) || item.content.toLowerCase().includes(query)));
    await send('🔎 نتائج البحث\n' + (rows.length
      ? rows.slice(0, 20).map(item => '[' + item.id + '] ' + item.title).join('\n')
      : 'لا توجد مقالات مطابقة.'));
    return true;
  }

  if (command === '.عرض مقال') {
    const article = articleById(db, args);
    if (!article || (article.status !== 'published' && !admin)) { await send('❌ المقال غير موجود أو غير منشور.'); return true; }
    article.views = Number(article.views || 0) + 1;
    saveDB(db);
    const category = db.sonKnowledgeCategories.find(item => item.id === article.categoryId);
    await send('📖 『 ' + article.title + ' 』\nالمعرّف: ' + article.id +
      '\nالتصنيف: ' + (category?.name || 'عام') + '\nالتقييم: ' + average(article) +
      '\n\n' + article.content);
    return true;
  }

  if (command === '.تعديل مقال') {
    if (!(await needAdmin())) return true;
    const [articleId, title, content] = split(args);
    const article = articleById(db, articleId);
    if (!article || !title || !content) { await send('استخدم: .تعديل مقال KB-ID|العنوان الجديد|المحتوى الجديد'); return true; }
    article.title = title;
    article.content = content;
    article.updatedAt = Date.now();
    await persist('✏️ تم تعديل المقال.');
    return true;
  }

  if (command === '.حذف مقال') {
    if (!(await needAdmin())) return true;
    const article = articleById(db, args);
    if (!article) { await send('المقال غير موجود.'); return true; }
    db.sonKnowledgeArticles = db.sonKnowledgeArticles.filter(item => item.id !== article.id);
    await persist('🗑️ تم حذف المقال.');
    return true;
  }

  if (command === '.ربط مقال بتصنيف') {
    if (!(await needAdmin())) return true;
    const [articleId, categoryName] = split(args);
    const article = articleById(db, articleId);
    const category = categoryById(db, categoryName);
    if (!article || !category) { await send('استخدم: .ربط مقال بتصنيف KB-ID|CAT-ID'); return true; }
    article.categoryId = category.id;
    article.updatedAt = Date.now();
    await persist('🔗 تم ربط المقال بالتصنيف ' + category.name + '.');
    return true;
  }

  if (command === '.تقييم مقال') {
    const [articleId, ratingText, comment] = split(args);
    const article = articleById(db, articleId);
    const rating = Number(ratingText);
    if (!article || article.status !== 'published' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      await send('استخدم: .تقييم مقال KB-ID|1-5|تعليق اختياري، للمقالات المنشورة.');
      return true;
    }
    article.ratings ||= [];
    const existing = article.ratings.find(item => item.user === sender);
    if (existing) { existing.rating = rating; existing.comment = comment || ''; }
    else article.ratings.push({ user: sender, rating, comment: comment || '', createdAt: Date.now() });
    await persist('⭐ تم حفظ تقييمك للمقال.');
    return true;
  }

  if (command === '.اقتراح تعديل مقال') {
    const [articleId, suggestionText] = split(args);
    const article = articleById(db, articleId);
    if (!article || article.status !== 'published' || !suggestionText) {
      await send('استخدم: .اقتراح تعديل مقال KB-ID|النص المقترح');
      return true;
    }
    const suggestion = { id: makeId('SUG'), articleId, user: sender, text: suggestionText, status: 'pending', createdAt: Date.now() };
    db.sonKnowledgeSuggestions.push(suggestion);
    await persist('📩 تم إرسال اقتراح التعديل للمراجعة. المعرّف: ' + suggestion.id);
    return true;
  }

  if (command === '.مراجعة اقتراح مقال') {
    if (!(await needAdmin())) return true;
    const [suggestionId, decision] = split(args);
    const suggestion = suggestionById(db, suggestionId);
    if (!suggestion || !['قبول', 'رفض'].includes(decision)) {
      await send('استخدم: .مراجعة اقتراح مقال SUG-ID|قبول أو رفض');
      return true;
    }
    suggestion.status = decision === 'قبول' ? 'approved' : 'rejected';
    suggestion.reviewedBy = sender;
    suggestion.reviewedAt = Date.now();
    const article = articleById(db, suggestion.articleId);
    if (article && decision === 'قبول') {
      article.suggestions ||= [];
      article.suggestions.push({ text: suggestion.text, by: suggestion.user, at: suggestion.createdAt });
    }
    await persist('تمت مراجعة اقتراح المقال: ' + suggestion.status + '.');
    return true;
  }

  if (command === '.اعتماد مقال' || command === '.رفض مقال' || command === '.نشر مقال' || command === '.أرشفة مقال') {
    if (!(await needAdmin())) return true;
    const article = articleById(db, args);
    if (!article) { await send('المقال غير موجود.'); return true; }
    const status = command === '.اعتماد مقال' ? 'approved' :
      command === '.رفض مقال' ? 'rejected' : command === '.نشر مقال' ? 'published' : 'archived';
    if (command === '.نشر مقال' && article.status !== 'approved') {
      await send('لا يمكن نشر المقال من حالته الحالية.'); return true;
    }
    if (command === '.أرشفة مقال' && article.status !== 'published') { await send('لا يمكن أرشفة مقال غير منشور.'); return true; }
    article.status = status;
    article.updatedAt = Date.now();
    await persist('تم تحديث حالة المقال ' + article.id + ' إلى ' + status + '.');
    return true;
  }

  if (command === '.سجل المقالات') {
    const rows = db.sonKnowledgeArticles.filter(item => admin || item.status === 'published')
      .sort((a, b) => b.updatedAt - a.updatedAt);
    await send('📚 『 سجل المقالات 』\n' + (rows.length
      ? rows.map(item => '[' + item.id + '] ' + item.title + ' — ' + item.status).join('\n')
      : 'لا توجد مقالات في السجل.'));
    return true;
  }

  if (command === '.أسئلة متكررة') {
    const rows = db.sonKnowledgeFaq.filter(item => item.active !== false);
    await send('❓ 『 الأسئلة المتكررة 』\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.question + '\n   ' + item.answer).join('\n')
      : 'لا توجد أسئلة شائعة منشورة.'));
    return true;
  }

  if (command === '.إضافة سؤال شائع') {
    if (!(await needAdmin())) return true;
    const [question, answer] = split(args);
    if (!question || !answer) { await send('استخدم: .إضافة سؤال شائع السؤال|الإجابة'); return true; }
    const faq = { id: makeId('FAQ'), question, answer, active: true, createdBy: sender, createdAt: Date.now() };
    db.sonKnowledgeFaq.push(faq);
    await persist('✅ تمت إضافة السؤال الشائع. المعرّف: ' + faq.id);
    return true;
  }

  if (command === '.تعديل سؤال شائع') {
    if (!(await needAdmin())) return true;
    const [faqId, question, answer] = split(args);
    const faq = faqById(db, faqId);
    if (!faq || !question || !answer) { await send('استخدم: .تعديل سؤال شائع FAQ-ID|السؤال الجديد|الإجابة الجديدة'); return true; }
    faq.question = question;
    faq.answer = answer;
    faq.updatedAt = Date.now();
    await persist('✏️ تم تعديل السؤال الشائع.');
    return true;
  }

  if (command === '.حذف سؤال شائع') {
    if (!(await needAdmin())) return true;
    const faq = faqById(db, args);
    if (!faq) { await send('السؤال الشائع غير موجود.'); return true; }
    db.sonKnowledgeFaq = db.sonKnowledgeFaq.filter(item => item.id !== faq.id);
    await persist('🗑️ تم حذف السؤال الشائع.');
    return true;
  }

  return false;
}
