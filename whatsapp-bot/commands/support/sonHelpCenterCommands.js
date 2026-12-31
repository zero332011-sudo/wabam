import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';

export const SON_HELP_CENTER_COMMANDS = [
  '.عرض مركز المساعدة', '.إنشاء مركز المساعدة', '.تعديل مركز المساعدة',
  '.حذف مركز المساعدة', '.بحث مركز المساعدة', '.استعراض مركز المساعدة',
  '.تفاصيل مركز المساعدة', '.تفعيل مركز المساعدة', '.تعطيل مركز المساعدة',
  '.اعتماد مركز المساعدة', '.رفض مركز المساعدة', '.أرشفة مركز المساعدة',
  '.استعادة مركز المساعدة', '.تصدير مركز المساعدة', '.استيراد مركز المساعدة',
  '.نسخ مركز المساعدة', '.معاينة مركز المساعدة', '.تقييم مركز المساعدة',
  '.سجل مركز المساعدة', '.تقرير مركز المساعدة', '.إعدادات مركز المساعدة',
  '.صلاحيات مركز المساعدة', '.مشاركة مركز المساعدة',
  '.إلغاء مشاركة مركز المساعدة', '.تحديث مركز المساعدة'
];

const clean = value => String(value || '').trim().slice(0, 3000);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'HC-' + randomBytes(4).toString('hex').toUpperCase();
const commandOf = text => [...SON_HELP_CENTER_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const ensureHelpCenter = db => {
  db.sonHelpCenter ||= {};
  const data = db.sonHelpCenter;
  data.articles = Array.isArray(data.articles) ? data.articles : [];
  data.log = Array.isArray(data.log) ? data.log : [];
  data.settings = { approvalRequired: true, ...(data.settings || {}) };
  return data;
};
const articleBy = (data, key) => data.articles.find(item =>
  item.id.toLowerCase() === String(key || '').toLowerCase() ||
  item.title.toLocaleLowerCase() === String(key || '').toLocaleLowerCase());
const visibleTo = (item, admin) => admin || (item.shared && item.status === 'active');
const statusText = status => ({
  draft: 'مسودة', approved: 'معتمد', active: 'نشط',
  disabled: 'معطل', rejected: 'مرفوض', archived: 'مؤرشف'
}[status] || status);
const logAction = (data, item, sender, action, detail = '') => {
  data.log.push({ id: makeId(), articleId: item?.id || null, sender, action, detail, at: Date.now() });
  if (data.log.length > 1000) data.log.splice(0, data.log.length - 1000);
};

export function getPublicHelpArticles(db, category = null) {
  const articles = db.sonHelpCenter?.articles || [];
  return articles.filter(item => item.status === 'active' && item.shared &&
    (!category || String(item.category || '').toLocaleLowerCase() === String(category).toLocaleLowerCase()));
}

export async function sonHelpCenterCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = String(rawText || '').trim();
  const command = commandOf(text);
  if (!command) return false;
  const args = text.slice(command.length).trim();
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  const db = getDB();
  const data = ensureHelpCenter(db);
  const admin = isDeveloper(sender);
  const persist = async body => { saveDB(db); await send(body); };
  const requireAdmin = async () => {
    if (admin) return true;
    await send('⛔ إدارة مركز المساعدة للمطورين المعتمدين فقط.');
    return false;
  };
  const article = articleBy(data, split(args)[0]);
  const visible = item => visibleTo(item, admin);
  const list = items => items.map((item, index) =>
    (index + 1) + '. [' + item.id + '] ' + item.title + ' — ' + statusText(item.status)).join('\n');

  if (command === '.عرض مركز المساعدة' || command === '.استعراض مركز المساعدة') {
    const items = data.articles.filter(item => visible(item) && item.status !== 'archived');
    await send('📚 『 مركز مساعدة SON 』\n' +
      (items.length ? list(items.slice(-40).reverse()) : 'لا توجد مقالات منشورة حاليًا.'));
    return true;
  }

  if (command === '.بحث مركز المساعدة') {
    if (!args) { await send('اكتب كلمة للبحث في عنوان المقال أو محتواه.'); return true; }
    const query = args.toLocaleLowerCase();
    const results = data.articles.filter(item => visible(item) && item.status !== 'archived' &&
      [item.title, item.category, item.content].some(value => String(value || '').toLocaleLowerCase().includes(query))).slice(0, 20);
    await send('🔎 نتائج البحث (' + results.length + ')\n' + (results.length ? list(results) : 'لا توجد نتائج.'));
    return true;
  }

  if (command === '.إنشاء مركز المساعدة' || command === '.استيراد مركز المساعدة') {
    if (!await requireAdmin()) return true;
    const [title, category, content] = split(args);
    if (!title || !category || !content) {
      await send('الصيغة: ' + command + ' عنوان المقال | التصنيف | محتوى المقال');
      return true;
    }
    const item = {
      id: makeId(), title, category, content, createdBy: sender,
      createdAt: Date.now(), updatedAt: Date.now(), status: 'draft',
      shared: false, ratings: [], rejectionReason: ''
    };
    data.articles.push(item);
    logAction(data, item, sender, command === '.استيراد مركز المساعدة' ? 'import' : 'create');
    await persist('✅ تم حفظ المقال كمسودة. رقمه: ' + item.id);
    return true;
  }

  if (command === '.سجل مركز المساعدة') {
    if (!await requireAdmin()) return true;
    await send('📜 『 سجل مركز المساعدة 』\n' + (data.log.length ? data.log.slice(-40).reverse().map((row, index) =>
      (index + 1) + '. ' + row.action + ' — ' + row.articleId + ' — ' +
      new Date(row.at).toLocaleString('ar-EG')).join('\n') : 'السجل فارغ.'));
    return true;
  }

  if (command === '.تقرير مركز المساعدة') {
    if (!await requireAdmin()) return true;
    const count = status => data.articles.filter(item => item.status === status).length;
    const ratings = data.articles.flatMap(item => item.ratings || []).map(item => item.score);
    const average = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2) : 'لا يوجد';
    await send('📊 『 تقرير مركز المساعدة 』\nالإجمالي: ' + data.articles.length +
      '\nالمسودات: ' + count('draft') + '\nالمعتمدة: ' + count('approved') +
      '\nالنشطة: ' + count('active') + '\nالمعطلة: ' + count('disabled') +
      '\nالمرفوضة: ' + count('rejected') + '\nالمؤرشفة: ' + count('archived') +
      '\nمتوسط التقييم: ' + average);
    return true;
  }

  if (command === '.إعدادات مركز المساعدة') {
    await send('⚙️ 『 إعدادات مركز المساعدة 』\nاعتماد قبل التفعيل: ' +
      (data.settings.approvalRequired ? 'مطلوب' : 'غير مطلوب') +
      '\nعدد المقالات: ' + data.articles.length);
    return true;
  }

  if (command === '.صلاحيات مركز المساعدة') {
    await send('🔐 『 صلاحيات مركز المساعدة 』\nإنشاء وتعديل واعتماد وحذف ومشاركة المقالات: المطورون المعتمدون فقط.\nعرض المقالات: جميع المستخدمين للمقالات المنشورة والمشاركة.');
    return true;
  }

  if (!article) { await send('❌ مقال مركز المساعدة غير موجود. استخدم .عرض مركز المساعدة.'); return true; }
  if (!visible(article)) { await send('⛔ لا تملك صلاحية الوصول إلى هذا المقال.'); return true; }

  if (command === '.تفاصيل مركز المساعدة' || command === '.معاينة مركز المساعدة') {
    await send('📖 『 ' + article.title + ' 』\nالتصنيف: ' + article.category +
      '\nالحالة: ' + statusText(article.status) +
      '\nالتقييمات: ' + article.ratings.length +
      '\n\n' + article.content);
    return true;
  }

  if (command === '.تعديل مركز المساعدة' || command === '.تحديث مركز المساعدة') {
    if (!await requireAdmin()) return true;
    const [id, title, category, content] = split(args);
    if (!title || !category || !content) {
      await send('الصيغة: ' + command + ' رقم المقال | العنوان الجديد | التصنيف | المحتوى');
      return true;
    }
    article.title = title;
    article.category = category;
    article.content = content;
    article.status = 'draft';
    article.shared = false;
    article.approvedAt = null;
    article.updatedAt = Date.now();
    logAction(data, article, sender, 'update');
    await persist('✏️ تم تحديث المقال وإعادته للمراجعة كمسودة.');
    return true;
  }

  if (command === '.حذف مركز المساعدة') {
    if (!await requireAdmin()) return true;
    data.articles = data.articles.filter(item => item.id !== article.id);
    logAction(data, article, sender, 'delete');
    await persist('🗑️ تم حذف المقال نهائيًا.');
    return true;
  }

  if (command === '.اعتماد مركز المساعدة' || command === '.رفض مركز المساعدة') {
    if (!await requireAdmin()) return true;
    article.status = command === '.اعتماد مركز المساعدة' ? 'approved' : 'rejected';
    article.approvedAt = article.status === 'approved' ? Date.now() : null;
    article.rejectionReason = article.status === 'rejected' ? split(args)[1] || 'لم يذكر سبب' : '';
    article.reviewedBy = sender;
    article.reviewedAt = Date.now();
    logAction(data, article, sender, article.status, article.rejectionReason);
    await persist(article.status === 'approved' ? '✅ تمت الموافقة على المقال.' : '❌ تم رفض المقال.');
    return true;
  }

  if (command === '.تفعيل مركز المساعدة' || command === '.تعطيل مركز المساعدة') {
    if (!await requireAdmin()) return true;
    if (command === '.تفعيل مركز المساعدة' && data.settings.approvalRequired &&
        article.status !== 'approved' &&
        !(article.status === 'disabled' && ['approved', 'active'].includes(article.disabledFromStatus))) {
      await send('⚠️ يجب اعتماد المقال قبل تفعيله.'); return true;
    }
    if (command === '.تفعيل مركز المساعدة') {
      if (article.status === 'active') { await send('ℹ️ المقال نشط بالفعل.'); return true; }
      article.status = 'active';
      delete article.disabledFromStatus;
    } else {
      if (article.status === 'disabled') { await send('ℹ️ المقال معطل بالفعل.'); return true; }
      article.disabledFromStatus = article.status;
      article.status = 'disabled';
      article.shared = false;
    }
    article.updatedAt = Date.now();
    logAction(data, article, sender, article.status);
    await persist(article.status === 'active' ? '🟢 تم تفعيل المقال.' : '⏸️ تم تعطيل المقال.');
    return true;
  }

  if (command === '.أرشفة مركز المساعدة') {
    if (!await requireAdmin()) return true;
    article.status = 'archived';
    article.shared = false;
    article.archivedAt = Date.now();
    logAction(data, article, sender, 'archive');
    await persist('🗄️ تمت أرشفة المقال.');
    return true;
  }

  if (command === '.استعادة مركز المساعدة') {
    if (!await requireAdmin()) return true;
    article.status = 'draft';
    article.shared = false;
    article.restoredAt = Date.now();
    logAction(data, article, sender, 'restore');
    await persist('♻️ تمت استعادة المقال كمسودة.');
    return true;
  }

  if (command === '.نسخ مركز المساعدة') {
    if (!await requireAdmin()) return true;
    const [id, title] = split(args);
    if (!title) { await send('الصيغة: .نسخ مركز المساعدة رقم المقال | العنوان الجديد'); return true; }
    const copy = {
      ...article, id: makeId(), title, createdBy: sender, createdAt: Date.now(),
      updatedAt: Date.now(), status: 'draft', shared: false, ratings: [],
      approvedAt: null, disabledFromStatus: undefined
    };
    data.articles.push(copy);
    logAction(data, copy, sender, 'copy', article.id);
    await persist('📑 تم نسخ المقال كمسودة. رقمه: ' + copy.id);
    return true;
  }

  if (command === '.تقييم مركز المساعدة') {
    const [id, scoreText] = split(args);
    if (!visible(article) || article.status !== 'active' || !article.shared) {
      await send('يمكن تقييم المقالات المنشورة والنشطة فقط.'); return true;
    }
    const score = Number(scoreText);
    if (!Number.isInteger(score) || score < 1 || score > 5) {
      await send('الصيغة: .تقييم مركز المساعدة رقم المقال | تقييم من 1 إلى 5'); return true;
    }
    article.ratings ||= [];
    const previous = article.ratings.find(item => item.user === sender);
    if (previous) previous.score = score;
    else article.ratings.push({ user: sender, score, at: Date.now() });
    logAction(data, article, sender, 'rate', String(score));
    await persist('⭐ تم تسجيل تقييمك: ' + score + '/5.');
    return true;
  }

  if (command === '.مشاركة مركز المساعدة' || command === '.إلغاء مشاركة مركز المساعدة') {
    if (!await requireAdmin()) return true;
    if (command === '.مشاركة مركز المساعدة' && !['approved', 'active'].includes(article.status)) {
      await send('⚠️ يجب اعتماد المقال قبل مشاركته.'); return true;
    }
    article.shared = command === '.مشاركة مركز المساعدة';
    article.updatedAt = Date.now();
    logAction(data, article, sender, article.shared ? 'share' : 'unshare');
    await persist(article.shared ? '🔗 تمت مشاركة المقال.' : '🔒 تم إلغاء مشاركة المقال.');
    return true;
  }

  if (command === '.تصدير مركز المساعدة') {
    if (!admin) { await send('⛔ تصدير مقالات مركز المساعدة للمطورين المعتمدين فقط.'); return true; }
    const body = ['SON Help Center', article.title, 'Category: ' + article.category,
      'Status: ' + article.status, '', article.content].join('\n');
    await sock.sendMessage(jid, { document: Buffer.from(body, 'utf8'),
      mimetype: 'text/plain', fileName: 'help-' + article.id + '.txt' }, { quoted: message });
    return true;
  }

  return false;
}
