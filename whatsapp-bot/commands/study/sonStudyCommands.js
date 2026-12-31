import { randomBytes } from 'node:crypto';
import { getDB, getUser, saveDB } from '../../database/db.js';
import { aiCommand } from '../ai/ai.js';

export const SON_STUDY_COMMANDS = [
  '.مذاكرة', '.خطة مذاكرة', '.جدول مذاكرة', '.جلسة مذاكرة', '.بدء مذاكرة',
  '.إنهاء مذاكرة', '.وقت مذاكرة', '.مواد دراسية', '.إضافة مادة', '.حذف مادة',
  '.قائمة المواد', '.واجباتي', '.واجب جديد', '.تسليم واجب', '.موعد واجب',
  '.اختباراتي', '.اختبار جديد', '.موعد اختبار', '.مراجعة درس', '.بطاقات مراجعة',
  '.بطاقة جديدة', '.اختبرني', '.سؤال دراسي', '.حل مسألة', '.تقدم الدراسة'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 500);
const makeId = prefix => prefix + '-' + Date.now().toString(36) + '-' + randomBytes(3).toString('hex');
const commandOf = text => [...SON_STUDY_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const splitParts = value => String(value || '').split('|').map(part => clean(part));
const dateValue = value => {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime();
};
const dateText = value => value ? new Date(value).toLocaleString('ar-EG') : 'غير محدد';
const dueDate = value => {
  const parsed = dateValue(value);
  return parsed && parsed > 0 ? parsed : null;
};
const ensureStudy = user => {
  user.study ||= {};
  const study = user.study;
  study.subjects = Array.isArray(study.subjects) ? study.subjects : [];
  study.sessions = Array.isArray(study.sessions) ? study.sessions : [];
  study.homework = Array.isArray(study.homework) ? study.homework : [];
  study.tests = Array.isArray(study.tests) ? study.tests : [];
  study.reviews = Array.isArray(study.reviews) ? study.reviews : [];
  study.flashcards = Array.isArray(study.flashcards) ? study.flashcards : [];
  study.totalMinutes = Math.max(0, Number(study.totalMinutes) || 0);
  return study;
};
const formatRows = (items, empty, render) => items.length
  ? items.map((item, index) => (index + 1) + '. ' + render(item)).join('\n')
  : empty;

export function evaluateStudyExpression(rawExpression) {
  const digits = String(rawExpression || '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/[×x]/gi, '*').replace(/÷/g, '/').replace(/,/g, '.').replace(/\s+/g, '');
  if (!digits || digits.length > 100) throw new Error('اكتب مسألة حسابية قصيرة.');
  const tokens = digits.match(/\d+(?:\.\d+)?|[()+\-*/%^]/g) || [];
  if (tokens.join('') !== digits) throw new Error('المسألة تحتوي على رمز غير مدعوم.');
  let index = 0;
  const peek = () => tokens[index];
  const take = () => tokens[index++];
  const primary = () => {
    if (peek() === '(') {
      take();
      const value = expression();
      if (take() !== ')') throw new Error('يوجد قوس غير مغلق.');
      return value;
    }
    const token = take();
    if (!token || !/^\d+(?:\.\d+)?$/.test(token)) throw new Error('صيغة المسألة غير صحيحة.');
    return Number(token);
  };
  const unary = () => {
    if (peek() === '+') { take(); return unary(); }
    if (peek() === '-') { take(); return -unary(); }
    return primary();
  };
  const power = () => {
    const left = unary();
    if (peek() === '^') { take(); return left ** power(); }
    return left;
  };
  const term = () => {
    let value = power();
    while (['*', '/', '%'].includes(peek())) {
      const operator = take(), right = power();
      if ((operator === '/' || operator === '%') && right === 0) throw new Error('لا يمكن القسمة على صفر.');
      value = operator === '*' ? value * right : operator === '/' ? value / right : value % right;
    }
    return value;
  };
  const expression = () => {
    let value = term();
    while (peek() === '+' || peek() === '-') {
      const operator = take(), right = term();
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  };
  const result = expression();
  if (index !== tokens.length || !Number.isFinite(result)) throw new Error('تعذر حساب المسألة بهذه الصيغة.');
  return Number(result.toPrecision(12));
}

export async function sonStudyCommand(sock, message, rawText) {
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
  const study = ensureStudy(user);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };

  if (command === '.سؤال دراسي') {
    if (!args) { await send('اكتب سؤالك الدراسي بعد الأمر. مثال: .سؤال دراسي اشرح قانون نيوتن الثاني'); return true; }
    const handled = await aiCommand(sock, message, '.اسأل ' + args);
    if (!handled) await send('⚠️ خدمة الإجابة الدراسية غير متاحة الآن. يمكنك استخدام .ذكاء أو المحاولة لاحقًا.');
    return true;
  }

  if (command === '.حل مسألة') {
    if (!args) { await send('اكتب المسألة الحسابية. مثال: .حل مسألة (12 + 8) * 3'); return true; }
    try { await send('🧮 نتيجة المسألة: ' + evaluateStudyExpression(args)); }
    catch (error) { await send('⚠️ ' + error.message); }
    return true;
  }

  if (command === '.مذاكرة') {
    const openHomework = study.homework.filter(item => !item.done).length;
    const nextTest = study.tests.filter(item => item.at && item.at >= Date.now()).sort((a, b) => a.at - b.at)[0];
    await send('📚 『 لوحة المذاكرة 』\nالخطة: ' + (study.plan || 'لم تُحدد بعد') +
      '\nالمواد: ' + study.subjects.length + '\nالواجبات المفتوحة: ' + openHomework +
      '\nالاختبارات المسجلة: ' + study.tests.length + '\nإجمالي وقت المذاكرة: ' + study.totalMinutes + ' دقيقة' +
      (study.activeSession ? '\n⏱️ جلسة جارية منذ: ' + dateText(study.activeSession.startedAt) : '') +
      (nextTest ? '\n📝 الاختبار القادم: ' + nextTest.title + ' — ' + dateText(nextTest.at) : '') +
      '\nللمساعدة اكتب .جدول مذاكرة أو .تقدم الدراسة');
    return true;
  }

  if (command === '.خطة مذاكرة') {
    if (!args) { await send('الصيغة: .خطة مذاكرة عدد الساعات | الأيام | ملاحظات'); return true; }
    study.plan = args;
    await persist('✅ تم حفظ خطة المذاكرة الخاصة بك.');
    return true;
  }

  if (command === '.جدول مذاكرة') {
    await send('🗓️ 『 جدول المذاكرة 』\nالخطة: ' + (study.plan || 'لا توجد خطة محفوظة') +
      '\n\nالجلسات الأخيرة:\n' + formatRows([...study.sessions].slice(-8).reverse(), 'لا توجد جلسات مسجلة.', item =>
        (item.subject || 'مذاكرة عامة') + ' — ' + (item.minutes || 0) + ' دقيقة — ' + dateText(item.startedAt)));
    return true;
  }

  if (command === '.جلسة مذاكرة') {
    const [subject, note] = splitParts(args);
    if (!subject) { await send('الصيغة: .جلسة مذاكرة المادة | ملاحظات اختيارية'); return true; }
    const session = { id: makeId('session'), subject, note: note || '', startedAt: Date.now(), endedAt: null, minutes: 0, planned: true };
    study.sessions.push(session);
    await persist('📘 تم تسجيل جلسة مذاكرة مخططة لمادة «' + subject + '». اكتب .بدء مذاكرة عند البدء الفعلي.');
    return true;
  }

  if (command === '.بدء مذاكرة') {
    if (study.activeSession) { await send('⏱️ لديك جلسة مذاكرة جارية بالفعل منذ ' + dateText(study.activeSession.startedAt) + '.'); return true; }
    study.activeSession = { id: makeId('active'), subject: args || 'مذاكرة عامة', startedAt: Date.now() };
    await persist('▶️ بدأت جلسة المذاكرة' + (args ? ' لمادة «' + args + '»' : '') + '. اكتب .إنهاء مذاكرة عند الانتهاء.');
    return true;
  }

  if (command === '.إنهاء مذاكرة') {
    if (!study.activeSession) { await send('ℹ️ لا توجد جلسة مذاكرة جارية.'); return true; }
    const active = study.activeSession;
    const minutes = Math.max(1, Math.round((Date.now() - active.startedAt) / 60000));
    study.totalMinutes += minutes;
    study.sessions.push({ ...active, endedAt: Date.now(), minutes, planned: false });
    study.activeSession = null;
    await persist('✅ انتهت جلسة المذاكرة. المدة: ' + minutes + ' دقيقة. إجمالي وقتك: ' + study.totalMinutes + ' دقيقة.');
    return true;
  }

  if (command === '.وقت مذاكرة') {
    const currentMinutes = study.activeSession ? Math.max(0, Math.floor((Date.now() - study.activeSession.startedAt) / 60000)) : 0;
    await send('⏱️ وقت المذاكرة المسجل: ' + study.totalMinutes + ' دقيقة' +
      (study.activeSession ? '\nالجلسة الحالية: ' + currentMinutes + ' دقيقة حتى الآن.' : ''));
    return true;
  }

  if (command === '.مواد دراسية' || command === '.قائمة المواد') {
    const rows = formatRows(study.subjects, 'لم تضف مواد دراسية بعد.', item =>
      command === '.مواد دراسية' ? item.name + ' — ' + (item.note || 'بدون ملاحظات') : item.name);
    await send('📚 ' + (command === '.مواد دراسية' ? 'المواد وتفاصيلها' : 'قائمة المواد') + '\n' + rows);
    return true;
  }

  if (command === '.إضافة مادة') {
    const [name, note] = splitParts(args);
    if (!name) { await send('الصيغة: .إضافة مادة اسم المادة | ملاحظات اختيارية'); return true; }
    if (study.subjects.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      await send('⚠️ هذه المادة مسجلة بالفعل.'); return true;
    }
    study.subjects.push({ id: makeId('subject'), name, note: note || '', createdAt: Date.now() });
    await persist('✅ تمت إضافة مادة «' + name + '».');
    return true;
  }

  if (command === '.حذف مادة') {
    if (!args) { await send('اكتب اسم المادة التي تريد حذفها.'); return true; }
    const before = study.subjects.length;
    study.subjects = study.subjects.filter(item => item.name.toLocaleLowerCase() !== args.toLocaleLowerCase());
    if (before === study.subjects.length) { await send('ℹ️ لم أجد مادة بهذا الاسم.'); return true; }
    await persist('🗑️ تم حذف المادة «' + args + '».');
    return true;
  }

  if (command === '.واجباتي') {
    await send('📝 『 واجباتي 』\n' + formatRows(study.homework, 'لا توجد واجبات مسجلة.', item =>
      '[' + item.id + '] ' + item.title + (item.subject ? ' — ' + item.subject : '') +
      ' — ' + (item.done ? 'مُسلّم' : 'مفتوح') + ' — الموعد: ' + dateText(item.dueAt)));
    return true;
  }

  if (command === '.واجب جديد') {
    const [title, subject, date] = splitParts(args);
    if (!title) { await send('الصيغة: .واجب جديد عنوان الواجب | المادة | التاريخ'); return true; }
    if (date && !dueDate(date)) { await send('⚠️ التاريخ غير مفهوم. استخدم صيغة مثل 2027-01-15 18:00.'); return true; }
    const item = { id: makeId('hw'), title, subject: subject || '', dueAt: dueDate(date), done: false, createdAt: Date.now() };
    study.homework.push(item);
    await persist('✅ تم تسجيل الواجب «' + title + '». رقمه: ' + item.id);
    return true;
  }

  if (command === '.تسليم واجب') {
    if (!args) { await send('اكتب رقم الواجب أو عنوانه بعد الأمر. استخدم .واجباتي لعرض القائمة.'); return true; }
    const item = study.homework.find(value => value.id === args || value.title.toLocaleLowerCase() === args.toLocaleLowerCase());
    if (!item) { await send('❌ لم أجد واجبًا بهذا الرقم أو العنوان.'); return true; }
    item.done = true;
    item.submittedAt = Date.now();
    await persist('🎉 تم تسجيل تسليم الواجب «' + item.title + '».');
    return true;
  }

  if (command === '.موعد واجب') {
    const [id, date] = splitParts(args);
    if (!id || !date || !dueDate(date)) { await send('الصيغة: .موعد واجب رقم الواجب | 2027-01-15 18:00'); return true; }
    const item = study.homework.find(value => value.id === id || value.title.toLocaleLowerCase() === id.toLocaleLowerCase());
    if (!item) { await send('❌ لم أجد الواجب المطلوب.'); return true; }
    item.dueAt = dueDate(date);
    await persist('📅 تم تحديث موعد الواجب «' + item.title + '» إلى ' + dateText(item.dueAt) + '.');
    return true;
  }

  if (command === '.اختباراتي') {
    await send('🧪 『 اختباراتي 』\n' + formatRows(study.tests, 'لا توجد اختبارات مسجلة.', item =>
      '[' + item.id + '] ' + item.title + (item.subject ? ' — ' + item.subject : '') + ' — ' + dateText(item.at)));
    return true;
  }

  if (command === '.اختبار جديد') {
    const [title, subject, date] = splitParts(args);
    if (!title) { await send('الصيغة: .اختبار جديد اسم الاختبار | المادة | التاريخ'); return true; }
    if (date && !dueDate(date)) { await send('⚠️ التاريخ غير مفهوم. استخدم صيغة مثل 2027-01-15 18:00.'); return true; }
    const item = { id: makeId('exam'), title, subject: subject || '', at: dueDate(date), createdAt: Date.now() };
    study.tests.push(item);
    await persist('✅ تم تسجيل الاختبار «' + title + '». رقمه: ' + item.id);
    return true;
  }

  if (command === '.موعد اختبار') {
    const [id, date] = splitParts(args);
    if (!id || !date || !dueDate(date)) { await send('الصيغة: .موعد اختبار رقم الاختبار | التاريخ'); return true; }
    const item = study.tests.find(value => value.id === id || value.title.toLocaleLowerCase() === id.toLocaleLowerCase());
    if (!item) { await send('❌ لم أجد الاختبار المطلوب.'); return true; }
    item.at = dueDate(date);
    await persist('📅 تم تحديث موعد الاختبار «' + item.title + '» إلى ' + dateText(item.at) + '.');
    return true;
  }

  if (command === '.مراجعة درس') {
    const [title, note] = splitParts(args);
    if (!title || !note) { await send('الصيغة: .مراجعة درس عنوان الدرس | ملخصك أو نقاط المراجعة'); return true; }
    study.reviews.push({ id: makeId('review'), title, note, createdAt: Date.now() });
    await persist('📖 تم حفظ مراجعة درس «' + title + '».');
    return true;
  }

  if (command === '.بطاقات مراجعة') {
    await send('🗂️ 『 بطاقات المراجعة 』\n' + formatRows(study.flashcards, 'لا توجد بطاقات بعد.', item =>
      '[' + item.id + '] ' + item.question + ' — ' + (item.answer.length > 80 ? item.answer.slice(0, 80) + '…' : item.answer)));
    return true;
  }

  if (command === '.بطاقة جديدة') {
    const [question, answer] = splitParts(args);
    if (!question || !answer) { await send('الصيغة: .بطاقة جديدة السؤال | الإجابة'); return true; }
    study.flashcards.push({ id: makeId('card'), question, answer, createdAt: Date.now(), correct: 0, attempts: 0 });
    await persist('✅ تمت إضافة بطاقة مراجعة جديدة.');
    return true;
  }

  if (command === '.اختبرني') {
    if (study.pendingQuiz && args) {
      const pending = study.pendingQuiz;
      study.pendingQuiz = null;
      pending.card.attempts = Number(pending.card.attempts || 0) + 1;
      const correct = clean(args).toLocaleLowerCase() === clean(pending.card.answer).toLocaleLowerCase();
      if (correct) pending.card.correct = Number(pending.card.correct || 0) + 1;
      await persist((correct ? '✅ إجابة صحيحة!' : '❌ ليست الإجابة المطابقة.') + '\nالإجابة: ' + pending.card.answer);
      return true;
    }
    if (!study.flashcards.length) { await send('أضف بطاقة أولًا باستخدام .بطاقة جديدة السؤال | الإجابة'); return true; }
    const card = study.flashcards[Math.floor(Math.random() * study.flashcards.length)];
    study.pendingQuiz = { cardId: card.id, askedAt: Date.now() };
    await persist('🧠 سؤال المراجعة:\n' + card.question + '\n\nأرسل إجابتك باستخدام: .اختبرني إجابتك');
    return true;
  }

  if (command === '.تقدم الدراسة') {
    const submitted = study.homework.filter(item => item.done).length;
    const minutes = study.totalMinutes + (study.activeSession ? Math.floor((Date.now() - study.activeSession.startedAt) / 60000) : 0);
    const attempts = study.flashcards.reduce((sum, item) => sum + Number(item.attempts || 0), 0);
    const correct = study.flashcards.reduce((sum, item) => sum + Number(item.correct || 0), 0);
    await send('📈 『 تقدم الدراسة 』\nالمواد: ' + study.subjects.length +
      '\nالواجبات المسلّمة: ' + submitted + '/' + study.homework.length +
      '\nالاختبارات المسجلة: ' + study.tests.length +
      '\nجلسات المذاكرة: ' + study.sessions.length +
      '\nوقت المذاكرة: ' + minutes + ' دقيقة' +
      '\nبطاقات المراجعة: ' + study.flashcards.length +
      '\nإجابات البطاقات الصحيحة: ' + correct + '/' + attempts);
    return true;
  }

  return false;
}
