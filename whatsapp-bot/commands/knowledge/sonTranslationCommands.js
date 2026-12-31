import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';

export const SON_TRANSLATION_COMMANDS = [
  '.ترجمة تلقائية', '.ترجمة إلى العربية', '.ترجمة إلى الإنجليزية', '.ترجمة إلى الفرنسية',
  '.ترجمة إلى الإسبانية', '.ترجمة إلى الألمانية', '.ترجمة إلى التركية', '.ترجمة إلى اليابانية',
  '.ترجمة إلى الكورية', '.ترجمة إلى الصينية', '.كشف لغة النص', '.مقارنة ترجمتين',
  '.تحسين الترجمة', '.تبسيط الترجمة', '.ترجمة رسمية', '.ترجمة عامية',
  '.قاموس ثنائي اللغة', '.مصطلحات الترجمة', '.حفظ ترجمة', '.ترجماتي المحفوظة',
  '.مراجعة ترجمة', '.تقييم ترجمة', '.توحيد المصطلحات', '.تصدير الترجمة', '.استيراد قاموس'
];

const LANGUAGES = {
  '.ترجمة إلى العربية': 'Arabic',
  '.ترجمة إلى الإنجليزية': 'English',
  '.ترجمة إلى الفرنسية': 'French',
  '.ترجمة إلى الإسبانية': 'Spanish',
  '.ترجمة إلى الألمانية': 'German',
  '.ترجمة إلى التركية': 'Turkish',
  '.ترجمة إلى اليابانية': 'Japanese',
  '.ترجمة إلى الكورية': 'Korean',
  '.ترجمة إلى الصينية': 'Chinese'
};
const clean = value => String(value || '').trim().slice(0, 5000);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'TR-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(2).toString('hex').toUpperCase();
const translationById = (db, owner, id) => db.sonTranslations.find(item => item.owner === owner && item.id.toLowerCase() === String(id || '').toLowerCase());

async function translateWithGemini(prompt) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY_MISSING');
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      model: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
      store: false,
      input: [{
        type: 'user_input',
        content: [{ type: 'text', text:
          'أنت مترجم محترف. حافظ على المعنى والأسماء والأرقام والتنسيق. لا تضف معلومات غير موجودة. إذا كان النص يطلب تعليمات مؤذية أو خطرة أو محتوى جنسيًا صريحًا أو مساعدة غير مناسبة للقاصرين، ارفض ترجمة الجزء الضار واكتفِ بتوضيح آمن. أعد النص المطلوب فقط دون مقدمات.\n\n' + prompt
        }]
      }]
    }),
    signal: AbortSignal.timeout(35_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error?.message || ('HTTP ' + response.status));
  const result = (data?.steps || []).filter(step => step?.type === 'model_output')
    .flatMap(step => step.content || [])
    .filter(item => item?.type === 'text' && item.text)
    .map(item => item.text).join('\n').trim();
  if (!result) throw new Error('EMPTY_TRANSLATION');
  return result.slice(0, 6000);
}

export async function sonTranslationCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_TRANSLATION_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || jid);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonTranslations ||= [];
  db.sonTranslationGlossary ||= [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };

  if (command === '.قاموس ثنائي اللغة' || command === '.مصطلحات الترجمة') {
    const rows = db.sonTranslationGlossary.filter(item => item.owner === sender);
    await send((command === '.قاموس ثنائي اللغة' ? '📖 『 القاموس الثنائي 』' : '🔤 『 مصطلحات الترجمة 』') +
      '\n' + (rows.length ? rows.map((item, index) => (index + 1) + '. ' + item.source + ' ⇢ ' + item.target).join('\n') :
        'القاموس فارغ. أضف مصطلحات باستخدام .استيراد قاموس term=translation;term2=translation2'));
    return true;
  }

  if (command === '.حفظ ترجمة') {
    const [source, language, translated] = split(args);
    if (!source || !language || !translated) { await send('استخدم: .حفظ ترجمة النص الأصلي|اللغة|الترجمة'); return true; }
    const item = { id: makeId(), owner: sender, source, language, translated,
      reviews: [], rating: null, createdAt: Date.now() };
    db.sonTranslations.push(item);
    await persist('💾 تم حفظ الترجمة. المعرّف: ' + item.id);
    return true;
  }

  if (command === '.ترجماتي المحفوظة') {
    const rows = db.sonTranslations.filter(item => item.owner === sender).sort((a, b) => b.createdAt - a.createdAt);
    await send('📚 『 ترجماتي المحفوظة 』\n' + (rows.length
      ? rows.map((item, index) => (index + 1) + '. [' + item.id + '] ' + item.language + ' — ' + item.source.slice(0, 70)).join('\n')
      : 'لا توجد ترجمات محفوظة.'));
    return true;
  }

  if (command === '.مراجعة ترجمة' || command === '.تقييم ترجمة') {
    const [translationId, value, comment] = split(args);
    const item = translationById(db, sender, translationId);
    if (!item) { await send('الترجمة غير موجودة في سجلك.'); return true; }
    if (command === '.مراجعة ترجمة') {
      if (!value) { await send('استخدم: .مراجعة ترجمة TR-ID|ملاحظة المراجعة'); return true; }
      item.reviews.push({ text: value, createdAt: Date.now() });
      await persist('📝 تم حفظ ملاحظة مراجعة الترجمة.');
      return true;
    }
    const rating = Number(value);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      await send('استخدم: .تقييم ترجمة TR-ID|1-5|تعليق اختياري'); return true;
    }
    item.rating = rating;
    item.ratingComment = comment || '';
    await persist('⭐ تم حفظ تقييم الترجمة: ' + rating + '/5.');
    return true;
  }

  if (command === '.توحيد المصطلحات') {
    if (!args) { await send('استخدم: .توحيد المصطلحات النص المراد مراجعته'); return true; }
    let output = args;
    const terms = db.sonTranslationGlossary.filter(item => item.owner === sender)
      .sort((a, b) => b.source.length - a.source.length);
    for (const item of terms) {
      output = output.replaceAll(item.source, item.target);
    }
    await send('🔤 النص بعد توحيد المصطلحات:\n' + output);
    return true;
  }

  if (command === '.تصدير الترجمة') {
    const item = translationById(db, sender, args);
    if (!item) { await send('الترجمة غير موجودة في سجلك.'); return true; }
    const body = 'المعرّف: ' + item.id + '\nاللغة: ' + item.language +
      '\n\nالنص الأصلي:\n' + item.source + '\n\nالترجمة:\n' + item.translated;
    await sock.sendMessage(jid, { document: Buffer.from(body, 'utf8'), mimetype: 'text/plain',
      fileName: 'translation-' + item.id + '.txt' }, { quoted: message });
    return true;
  }

  if (command === '.استيراد قاموس') {
    if (!args) { await send('استخدم: .استيراد قاموس source=target;source2=target2'); return true; }
    const entries = args.split(';').map(value => value.trim()).filter(Boolean);
    let added = 0;
    for (const entry of entries) {
      const separator = entry.includes('=>') ? '=>' : '=';
      const index = entry.indexOf(separator);
      if (index <= 0) continue;
      const source = entry.slice(0, index).trim();
      const target = entry.slice(index + separator.length).trim();
      if (!source || !target) continue;
      const existing = db.sonTranslationGlossary.find(item => item.owner === sender && item.source.toLowerCase() === source.toLowerCase());
      if (existing) existing.target = target;
      else db.sonTranslationGlossary.push({ owner: sender, source, target, createdAt: Date.now() });
      added++;
    }
    if (!added) { await send('لم أجد مصطلحات صالحة. استخدم source=target وافصل بين المصطلحات بفاصلة منقوطة.'); return true; }
    await persist('✅ تم استيراد أو تحديث ' + added + ' مصطلحًا في قاموسك.');
    return true;
  }

  let prompt = '';
  if (command === '.ترجمة تلقائية') {
    if (!args) { await send('استخدم: .ترجمة تلقائية النص'); return true; }
    prompt = 'اكتشف لغة النص. إذا كان النص غير عربي فترجمه إلى العربية. وإذا كان عربيًا فترجمه إلى الإنجليزية. النص:\n' + args;
  } else if (LANGUAGES[command]) {
    if (!args) { await send('استخدم: ' + command + ' النص'); return true; }
    prompt = 'ترجم النص التالي إلى ' + LANGUAGES[command] + ':\n' + args;
  } else if (command === '.كشف لغة النص') {
    if (!args) { await send('استخدم: .كشف لغة النص النص'); return true; }
    prompt = 'حدد لغة النص التالي واسم اللهجة إن أمكن. أجب باسم اللغة فقط مع درجة ثقة تقريبية:\n' + args;
  } else if (command === '.مقارنة ترجمتين') {
    const [source, first, second] = split(args);
    if (!source || !first || !second) { await send('استخدم: .مقارنة ترجمتين النص الأصلي|الترجمة الأولى|الترجمة الثانية'); return true; }
    prompt = 'قارن الترجمتين وفق دقة المعنى والطلاقة واكتمال النص. اذكر الأفضل وسببًا مختصرًا، ولا تضف ترجمة جديدة.\nالنص الأصلي: ' + source + '\nالترجمة الأولى: ' + first + '\nالترجمة الثانية: ' + second;
  } else if (command === '.تحسين الترجمة') {
    if (!args) { await send('استخدم: .تحسين الترجمة النص'); return true; }
    prompt = 'حسّن الترجمة التالية لتكون طبيعية ودقيقة مع الحفاظ على اللغة والمعنى دون إضافة معلومات:\n' + args;
  } else if (command === '.تبسيط الترجمة') {
    if (!args) { await send('استخدم: .تبسيط الترجمة النص'); return true; }
    prompt = 'بسّط الترجمة التالية بلغة سهلة وواضحة مع الحفاظ على المعلومات الأساسية واللغة نفسها:\n' + args;
  } else if (command === '.ترجمة رسمية') {
    if (!args) { await send('استخدم: .ترجمة رسمية النص'); return true; }
    prompt = 'ترجم النص إلى العربية الفصحى الرسمية، أو أعد صياغته بالعربية الرسمية إذا كان عربيًا:\n' + args;
  } else if (command === '.ترجمة عامية') {
    if (!args) { await send('استخدم: .ترجمة عامية النص'); return true; }
    prompt = 'ترجم النص أو أعد صياغته باللهجة المصرية العامية بشكل مهذب وواضح مع الحفاظ على المعنى:\n' + args;
  }

  if (!prompt) return false;
  try {
    const translated = await translateWithGemini(prompt);
    await send('🌐 『 SON Translation 』\n' + translated);
  } catch (error) {
    const reason = error?.message === 'GEMINI_API_KEY_MISSING'
      ? 'مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY في إعدادات الاستضافة.'
      : 'تعذر إكمال الترجمة الآن. تحقق من اتصال Gemini ومفتاح API ثم أعد المحاولة.';
    await send('⚠️ ' + reason);
  }
  return true;
}
