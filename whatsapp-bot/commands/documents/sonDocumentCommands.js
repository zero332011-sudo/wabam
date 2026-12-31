import { randomBytes } from 'node:crypto';
import { getDB, getUser, saveDB } from '../../database/db.js';

export const SON_DOCUMENT_COMMANDS = [
  '.دفتر', '.دفتر جديد', '.دفاتري', '.فتح دفتر', '.إغلاق دفتر',
  '.صفحة جديدة', '.صفحاتي', '.إضافة صفحة', '.حذف صفحة', '.بحث في الدفتر',
  '.تصدير دفتر', '.استيراد دفتر', '.مسودة جديدة', '.مسوداتي', '.فتح مسودة',
  '.حفظ مسودة', '.حذف مسودة', '.قائمة المجلدات', '.مجلد جديد', '.نقل ملف',
  '.نسخ ملف', '.إعادة تسمية ملف', '.وصف ملف', '.وسوم الملف', '.بحث ملف'
];

const clean = value => String(value || '').trim().slice(0, 1200);
const id = prefix => prefix + '-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
const commandOf = text => [...SON_DOCUMENT_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const parts = value => String(value || '').split('|').map(clean);
const ensureDocuments = user => {
  user.documents ||= {};
  const docs = user.documents;
  docs.notebooks = Array.isArray(docs.notebooks) ? docs.notebooks : [];
  docs.drafts = Array.isArray(docs.drafts) ? docs.drafts : [];
  docs.folders = Array.isArray(docs.folders) ? docs.folders : [];
  docs.files = Array.isArray(docs.files) ? docs.files : [];
  docs.activeNotebookId ||= null;
  return docs;
};
const notebookBy = (docs, value) => docs.notebooks.find(item => item.id === value || item.name.toLocaleLowerCase() === String(value || '').toLocaleLowerCase());
const activeNotebook = docs => docs.notebooks.find(item => item.id === docs.activeNotebookId) || null;
const fileBy = (docs, value) => docs.files.find(item => item.id === value || item.title.toLocaleLowerCase() === String(value || '').toLocaleLowerCase());
const draftBy = (docs, value) => docs.drafts.find(item => item.id === value || item.title.toLocaleLowerCase() === String(value || '').toLocaleLowerCase());
const formatDate = value => value ? new Date(value).toLocaleString('ar-EG') : 'غير محدد';
const rowList = (items, render, empty) => items.length ? items.map((item, i) => (i + 1) + '. ' + render(item)).join('\n') : empty;

export function parseImportedNotebookContent(raw) {
  return String(raw || '').split(/\n\s*---\s*\n/).map(value => value.trim()).filter(Boolean).map((chunk, index) => {
    const [first, ...rest] = chunk.split('\n');
    return { title: first.replace(/^#+\s*/, '').replace(/\s+/g, ' ').slice(0, 120) || 'صفحة ' + (index + 1), content: rest.join('\n').trim() || chunk };
  });
}

export async function sonDocumentCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  const docs = ensureDocuments(user);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const notebook = activeNotebook(docs);
  const createPage = (target, title, content) => {
    const file = { id: id('file'), notebookId: target.id, folderId: null, type: 'page', title, content: content || '', description: '', tags: [], createdAt: Date.now(), updatedAt: Date.now() };
    docs.files.push(file);
    target.fileIds ||= [];
    target.fileIds.push(file.id);
    return file;
  };
  const sendLong = async body => {
    const value = String(body || '');
    for (let offset = 0; offset < value.length; offset += 3200) await send(value.slice(offset, offset + 3200));
  };

  if (command === '.دفاتري') {
    await send('📚 『 دفاتري 』\n' + rowList(docs.notebooks, item =>
      item.name + ' — ' + (item.fileIds?.length || 0) + ' صفحة' + (docs.activeNotebookId === item.id ? ' (مفتوح)' : ''),
      'لم تنشئ أي دفتر بعد. استخدم .دفتر جديد اسم الدفتر'));
    return true;
  }

  if (command === '.دفتر جديد') {
    if (!args) { await send('اكتب اسم الدفتر. مثال: .دفتر جديد ملاحظات العلوم'); return true; }
    if (notebookBy(docs, args)) { await send('⚠️ يوجد دفتر بهذا الاسم بالفعل.'); return true; }
    const created = { id: id('book'), name: args, fileIds: [], createdAt: Date.now(), updatedAt: Date.now() };
    docs.notebooks.push(created);
    docs.activeNotebookId = created.id;
    await persist('✅ تم إنشاء دفتر «' + args + '» وفتحه. أضف صفحة باستخدام .إضافة صفحة عنوان | المحتوى');
    return true;
  }

  if (command === '.فتح دفتر') {
    if (!args) { await send('اكتب اسم الدفتر أو رقمه. استخدم .دفاتري لعرض دفاترك.'); return true; }
    const found = notebookBy(docs, args);
    if (!found) { await send('❌ لم أجد دفترًا بهذا الاسم أو الرقم.'); return true; }
    docs.activeNotebookId = found.id;
    await persist('📖 تم فتح دفتر «' + found.name + '». عدد صفحاته: ' + (found.fileIds?.length || 0));
    return true;
  }

  if (command === '.إغلاق دفتر') {
    if (!notebook) { await send('ℹ️ لا يوجد دفتر مفتوح حاليًا.'); return true; }
    const name = notebook.name;
    docs.activeNotebookId = null;
    await persist('🔒 تم إغلاق دفتر «' + name + '».');
    return true;
  }

  if (command === '.دفتر') {
    if (!notebook) {
      await send('📚 لا يوجد دفتر مفتوح. اكتب .دفاتري لعرض دفاترك أو .دفتر جديد لإنشاء دفتر.');
      return true;
    }
    const pages = docs.files.filter(item => item.notebookId === notebook.id && item.type === 'page');
    await send('📖 『 ' + notebook.name + ' 』\nعدد الصفحات: ' + pages.length + '\n' +
      rowList(pages, item => '[' + item.id + '] ' + item.title, 'الدفتر فارغ. استخدم .صفحة جديدة عنوان الصفحة'));
    return true;
  }

  if (command === '.صفحة جديدة' || command === '.إضافة صفحة') {
    if (!notebook) { await send('⚠️ افتح دفترًا أولًا باستخدام .فتح دفتر أو أنشئ واحدًا باستخدام .دفتر جديد.'); return true; }
    const [title, content] = parts(args);
    if (!title) { await send(command === '.صفحة جديدة' ? 'اكتب عنوان الصفحة الجديدة.' : 'الصيغة: .إضافة صفحة عنوان الصفحة | محتوى الصفحة'); return true; }
    if (command === '.إضافة صفحة' && !content) { await send('أضف محتوى الصفحة بعد علامة |.'); return true; }
    const page = createPage(notebook, title, content || '');
    notebook.updatedAt = Date.now();
    await persist('✅ تمت إضافة صفحة «' + title + '». رقمها: ' + page.id);
    return true;
  }

  if (command === '.صفحاتي') {
    if (!notebook) { await send('⚠️ افتح دفترًا أولًا لعرض صفحاته.'); return true; }
    const pages = docs.files.filter(item => item.notebookId === notebook.id && item.type === 'page');
    await send('📄 صفحات دفتر «' + notebook.name + '»\n' +
      rowList(pages, item => '[' + item.id + '] ' + item.title + ' — آخر تعديل: ' + formatDate(item.updatedAt), 'لا توجد صفحات.'));
    return true;
  }

  if (command === '.حذف صفحة') {
    if (!notebook) { await send('⚠️ افتح دفترًا أولًا.'); return true; }
    if (!args) { await send('اكتب رقم الصفحة أو عنوانها.'); return true; }
    const page = docs.files.find(item => item.notebookId === notebook.id && item.type === 'page' &&
      (item.id === args || item.title.toLocaleLowerCase() === args.toLocaleLowerCase()));
    if (!page) { await send('❌ الصفحة غير موجودة في الدفتر المفتوح.'); return true; }
    docs.files = docs.files.filter(item => item.id !== page.id);
    notebook.fileIds = (notebook.fileIds || []).filter(value => value !== page.id);
    await persist('🗑️ تم حذف الصفحة «' + page.title + '».');
    return true;
  }

  if (command === '.بحث في الدفتر') {
    if (!args) { await send('اكتب كلمة أو عبارة للبحث في صفحات دفاترك.'); return true; }
    const query = args.toLocaleLowerCase();
    const found = docs.files.filter(item => item.type === 'page' &&
      (item.title.toLocaleLowerCase().includes(query) || item.content.toLocaleLowerCase().includes(query))).slice(0, 20);
    await send('🔎 نتائج البحث في الدفاتر (' + found.length + ')\n' +
      rowList(found, item => item.title + ' — ' + (notebookBy(docs, item.notebookId)?.name || 'دفتر') + '\n  ' + item.content.slice(0, 100), 'لا توجد صفحات مطابقة.'));
    return true;
  }

  if (command === '.تصدير دفتر') {
    const target = args ? notebookBy(docs, args) : notebook;
    if (!target) { await send('⚠️ افتح دفترًا أو اكتب اسمه بعد الأمر.'); return true; }
    const pages = docs.files.filter(item => item.notebookId === target.id && item.type === 'page');
    const output = ['# ' + target.name, ...pages.flatMap(item => ['\n## ' + item.title, item.content])].join('\n');
    await sendLong(output);
    return true;
  }

  if (command === '.استيراد دفتر') {
    const [name, rawContent] = parts(args);
    if (!name || !rawContent) { await send('الصيغة: .استيراد دفتر اسم الدفتر | محتوى الصفحات. افصل بين الصفحات بسطر يحتوي على ---'); return true; }
    if (notebookBy(docs, name)) { await send('⚠️ يوجد دفتر بهذا الاسم بالفعل.'); return true; }
    const created = { id: id('book'), name, fileIds: [], createdAt: Date.now(), updatedAt: Date.now() };
    docs.notebooks.push(created);
    const chunks = parseImportedNotebookContent(rawContent);
    for (const page of chunks) createPage(created, page.title, page.content);
    docs.activeNotebookId = created.id;
    await persist('📥 تم استيراد دفتر «' + name + '» بعدد ' + chunks.length + ' صفحة وفتحه.');
    return true;
  }

  if (command === '.مسودة جديدة') {
    const [title, content] = parts(args);
    if (!title || !content) { await send('الصيغة: .مسودة جديدة عنوان المسودة | محتواها'); return true; }
    const draft = { id: id('draft'), title, content, createdAt: Date.now(), updatedAt: Date.now() };
    docs.drafts.push(draft);
    await persist('📝 تم إنشاء المسودة «' + title + '». رقمها: ' + draft.id);
    return true;
  }

  if (command === '.مسوداتي') {
    await send('📝 『 مسوداتي 』\n' + rowList(docs.drafts, item => '[' + item.id + '] ' + item.title + ' — ' + formatDate(item.updatedAt), 'لا توجد مسودات.'));
    return true;
  }

  if (command === '.فتح مسودة') {
    if (!args) { await send('اكتب رقم المسودة أو عنوانها.'); return true; }
    const draft = draftBy(docs, args);
    if (!draft) { await send('❌ المسودة غير موجودة.'); return true; }
    await send('📝 『 ' + draft.title + ' 』\n' + draft.content);
    return true;
  }

  if (command === '.حفظ مسودة') {
    if (!notebook) { await send('⚠️ افتح دفترًا أولًا لحفظ المسودة كصفحة.'); return true; }
    if (!args) { await send('اكتب رقم المسودة أو عنوانها.'); return true; }
    const draft = draftBy(docs, args);
    if (!draft) { await send('❌ المسودة غير موجودة.'); return true; }
    const page = createPage(notebook, draft.title, draft.content);
    docs.drafts = docs.drafts.filter(item => item.id !== draft.id);
    await persist('✅ تم حفظ المسودة كصفحة «' + page.title + '» في دفتر «' + notebook.name + '».');
    return true;
  }

  if (command === '.حذف مسودة') {
    if (!args) { await send('اكتب رقم المسودة أو عنوانها.'); return true; }
    const draft = draftBy(docs, args);
    if (!draft) { await send('❌ المسودة غير موجودة.'); return true; }
    docs.drafts = docs.drafts.filter(item => item.id !== draft.id);
    await persist('🗑️ تم حذف المسودة «' + draft.title + '».');
    return true;
  }

  if (command === '.قائمة المجلدات') {
    await send('📁 『 مجلداتي 』\n' + rowList(docs.folders, item =>
      item.name + ' — ' + docs.files.filter(file => file.folderId === item.id).length + ' ملف', 'لا توجد مجلدات.'));
    return true;
  }

  if (command === '.مجلد جديد') {
    if (!args) { await send('اكتب اسم المجلد الجديد.'); return true; }
    if (docs.folders.some(item => item.name.toLocaleLowerCase() === args.toLocaleLowerCase())) {
      await send('⚠️ يوجد مجلد بهذا الاسم بالفعل.'); return true;
    }
    docs.folders.push({ id: id('folder'), name: args, createdAt: Date.now() });
    await persist('✅ تم إنشاء المجلد «' + args + '».');
    return true;
  }

  if (command === '.نقل ملف') {
    const [fileKey, folderName] = parts(args);
    if (!fileKey || !folderName) { await send('الصيغة: .نقل ملف رقم الملف | اسم المجلد'); return true; }
    const file = fileBy(docs, fileKey);
    const folder = docs.folders.find(item => item.name.toLocaleLowerCase() === folderName.toLocaleLowerCase());
    if (!file || !folder) { await send('❌ تأكد من رقم الملف واسم المجلد.'); return true; }
    file.folderId = folder.id;
    file.updatedAt = Date.now();
    await persist('📁 تم نقل «' + file.title + '» إلى مجلد «' + folder.name + '».');
    return true;
  }

  if (command === '.نسخ ملف') {
    const [fileKey, newTitle] = parts(args);
    if (!fileKey || !newTitle) { await send('الصيغة: .نسخ ملف رقم الملف | اسم النسخة'); return true; }
    const file = fileBy(docs, fileKey);
    if (!file) { await send('❌ الملف غير موجود.'); return true; }
    const copy = { ...file, id: id('file'), title: newTitle, tags: [...(file.tags || [])], createdAt: Date.now(), updatedAt: Date.now() };
    docs.files.push(copy);
    const targetBook = docs.notebooks.find(item => item.id === copy.notebookId);
    if (targetBook) { targetBook.fileIds ||= []; targetBook.fileIds.push(copy.id); }
    await persist('📄 تم نسخ الملف إلى «' + newTitle + '». الرقم الجديد: ' + copy.id);
    return true;
  }

  if (command === '.إعادة تسمية ملف') {
    const [fileKey, newTitle] = parts(args);
    if (!fileKey || !newTitle) { await send('الصيغة: .إعادة تسمية ملف رقم الملف | الاسم الجديد'); return true; }
    const file = fileBy(docs, fileKey);
    if (!file) { await send('❌ الملف غير موجود.'); return true; }
    file.title = newTitle;
    file.updatedAt = Date.now();
    await persist('✏️ تم تغيير اسم الملف إلى «' + newTitle + '».');
    return true;
  }

  if (command === '.وصف ملف') {
    const [fileKey, description] = parts(args);
    if (!fileKey || !description) { await send('الصيغة: .وصف ملف رقم الملف | الوصف'); return true; }
    const file = fileBy(docs, fileKey);
    if (!file) { await send('❌ الملف غير موجود.'); return true; }
    file.description = description;
    file.updatedAt = Date.now();
    await persist('📝 تم حفظ وصف الملف «' + file.title + '».');
    return true;
  }

  if (command === '.وسوم الملف') {
    const [fileKey, rawTags] = parts(args);
    if (!fileKey || !rawTags) { await send('الصيغة: .وسوم الملف رقم الملف | وسم1، وسم2'); return true; }
    const file = fileBy(docs, fileKey);
    if (!file) { await send('❌ الملف غير موجود.'); return true; }
    file.tags = [...new Set(rawTags.split(/[،,]/).map(clean).filter(Boolean))].slice(0, 20);
    file.updatedAt = Date.now();
    await persist('🏷️ تم تحديث وسوم الملف «' + file.title + '»: ' + file.tags.join('، '));
    return true;
  }

  if (command === '.بحث ملف') {
    if (!args) { await send('اكتب اسم الملف أو كلمة من محتواه للبحث.'); return true; }
    const query = args.toLocaleLowerCase();
    const found = docs.files.filter(item =>
      item.title.toLocaleLowerCase().includes(query) ||
      item.content.toLocaleLowerCase().includes(query) ||
      String(item.description || '').toLocaleLowerCase().includes(query) ||
      (item.tags || []).some(tag => tag.toLocaleLowerCase().includes(query))).slice(0, 20);
    await send('🔎 نتائج البحث عن الملفات (' + found.length + ')\n' +
      rowList(found, item => '[' + item.id + '] ' + item.title + ' — ' + (notebookBy(docs, item.notebookId)?.name || 'بدون دفتر'), 'لم يتم العثور على ملفات مطابقة.'));
    return true;
  }

  return false;
}
