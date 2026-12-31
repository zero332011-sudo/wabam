import { getDB, getUser, saveDB } from '../../database/db.js';
import { aiCommand } from '../ai/ai.js';

export const SON_KNOWLEDGE_COMMANDS = [
  '.موسوعة', '.تعريف مصطلح', '.شرح مصطلح', '.مرادفات', '.أضداد',
  '.أصل كلمة', '.نطق كلمة', '.مثال كلمة', '.معلومة علمية',
  '.معلومة تاريخية', '.حدث تاريخي', '.شخصية تاريخية', '.اختراع',
  '.مكتشف اختراع', '.مصطلح علمي', '.وحدة علمية', '.قانون علمي',
  '.شرح قانون', '.سؤال علمي', '.اختبار معلومات', '.مصادر موثوقة',
  '.تلخيص موضوع', '.خريطة مفاهيم', '.بطاقة معلومة', '.معلومة عشوائية'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
const commandOf = text => [...SON_KNOWLEDGE_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};

const QUIZ_BANK = [
  { question: 'ما الرمز الكيميائي للماء؟', answer: 'h2o', aliases: ['h₂o', 'اتش تو او', 'ماء'], fact: 'يتكون جزيء الماء من ذرتي هيدروجين وذرة أكسجين.' },
  { question: 'ما أكبر كواكب المجموعة الشمسية؟', answer: 'المشتري', aliases: ['jupiter'], fact: 'المشتري هو أكبر كواكب المجموعة الشمسية.' },
  { question: 'ما اسم العملية التي تصنع بها النباتات غذاءها باستخدام الضوء؟', answer: 'البناء الضوئي', aliases: ['التمثيل الضوئي', 'photosynthesis'], fact: 'البناء الضوئي يحول الطاقة الضوئية إلى طاقة كيميائية مخزنة.' },
  { question: 'ما الكوكب المعروف بالكوكب الأحمر؟', answer: 'المريخ', aliases: ['mars'], fact: 'يظهر المريخ بلون أحمر بسبب أكاسيد الحديد على سطحه.' },
  { question: 'ما الغاز الذي تمتصه النباتات من الهواء في البناء الضوئي؟', answer: 'ثاني أكسيد الكربون', aliases: ['co2', 'ثاني اكسيد الكربون'], fact: 'تستخدم النباتات ثاني أكسيد الكربون والماء والضوء لصنع السكريات.' },
  { question: 'ما الوحدة الأساسية لقياس شدة التيار الكهربائي في النظام الدولي؟', answer: 'الأمبير', aliases: ['امبير', 'ampere', 'amp'], fact: 'الأمبير هو وحدة قياس شدة التيار الكهربائي.' },
  { question: 'ما اسم القمر الطبيعي للأرض؟', answer: 'القمر', aliases: ['moon'], fact: 'القمر هو التابع الطبيعي الوحيد للأرض.' },
  { question: 'ما الجزيء الذي يحمل المعلومات الوراثية في معظم الكائنات الحية؟', answer: 'dna', aliases: ['الحمض النووي', 'الحمض النووي الريبوزي منقوص الأكسجين'], fact: 'يحمل DNA التعليمات الوراثية اللازمة لنمو الكائن الحي ووظائفه.' },
  { question: 'كم عدد أضلاع المثلث؟', answer: '3', aliases: ['ثلاثة', 'ثلاث'], fact: 'المثلث شكل هندسي له ثلاثة أضلاع وثلاث زوايا.' },
  { question: 'ما أقرب نجم إلى الأرض؟', answer: 'الشمس', aliases: ['sun'], fact: 'الشمس هي النجم الأقرب إلى الأرض ومصدر رئيسي للطاقة عليها.' }
];
const normalizeAnswer = value => clean(value).toLocaleLowerCase()
  .replace(/[أإآ]/g, 'ا').replace(/[ًٌٍَُِّْـ]/g, '').replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));

const PROMPTS = {
  '.موسوعة': topic => 'اكتب مدخلًا موسوعيًا مبسطًا ومنظمًا عن: ' + topic + '. استخدم عناوين قصيرة، وميّز الحقائق المؤكدة عن المعلومات المختلف عليها.',
  '.تعريف مصطلح': topic => 'عرّف المصطلح التالي بدقة وبعبارات عربية بسيطة، ثم اذكر مجاله ومثالًا واحدًا: ' + topic,
  '.شرح مصطلح': topic => 'اشرح المصطلح التالي خطوة بخطوة مع مثال يوضح استخدامه: ' + topic,
  '.مرادفات': topic => 'اذكر مرادفات الكلمة التالية، ووضّح اختلاف السياق عند الحاجة: ' + topic,
  '.أضداد': topic => 'اذكر أضداد الكلمة التالية مع توضيح المعنى: ' + topic,
  '.أصل كلمة': topic => 'اشرح أصل الكلمة وتطور معناها إن توفرت معلومات موثوقة. لا تخمّن أصلًا لغويًا غير مؤكد: ' + topic,
  '.نطق كلمة': topic => 'اشرح نطق الكلمة التالية بالعربية مع تقسيم المقاطع وكتابة تقريب صوتي، واذكر اختلاف اللهجات إن وجد: ' + topic,
  '.مثال كلمة': topic => 'استخدم الكلمة التالية في ثلاثة أمثلة قصيرة، مع شرح اختلاف المعنى حسب السياق: ' + topic,
  '.معلومة علمية': topic => 'قدّم معلومة علمية دقيقة ومبسطة عن الموضوع التالي، واذكر أي حدود أو شروط مهمة: ' + topic,
  '.معلومة تاريخية': topic => 'قدّم معلومة تاريخية موثوقة عن الموضوع التالي مع تحديد الحقبة والمكان عند الإمكان: ' + topic,
  '.حدث تاريخي': topic => 'اشرح الحدث التاريخي التالي وأسبابه ونتائجه بإيجاز، مع التنبيه إلى اختلاف الروايات إن وجد: ' + topic,
  '.شخصية تاريخية': topic => 'قدّم نبذة متوازنة عن الشخصية التاريخية التالية وأهم أعمالها وسياق عصرها: ' + topic,
  '.اختراع': topic => 'اشرح الاختراع التالي ومبدأ عمله وتطوره وأثره، وميّز بين المخترعين والمساهمين: ' + topic,
  '.مكتشف اختراع': topic => 'من ارتبط باكتشاف أو اختراع الموضوع التالي؟ اشرح المساهمات التاريخية المتعددة وتجنب نسبة العمل لشخص واحد إذا كان ذلك غير دقيق: ' + topic,
  '.مصطلح علمي': topic => 'عرّف المصطلح العلمي التالي واذكر وحدته أو مجاله وأمثلة تطبيقية إن وجدت: ' + topic,
  '.وحدة علمية': topic => 'اشرح وحدة القياس التالية ورمزها وما الذي تقيسه وهل هي أساسية أم مشتقة في النظام الدولي: ' + topic,
  '.قانون علمي': topic => 'اذكر القانون العلمي المرتبط بالموضوع التالي وصيغته وشروط استخدامه: ' + topic,
  '.شرح قانون': topic => 'اشرح القانون التالي ورموز معادلته ووحداتها ومثالًا حسابيًا مبسطًا: ' + topic,
  '.سؤال علمي': topic => 'أجب عن السؤال العلمي التالي بدقة وبأسلوب تعليمي مناسب، واذكر سبب الإجابة: ' + topic,
  '.مصادر موثوقة': topic => 'اقترح أنواعًا وأسماء مصادر أولية أو مؤسسات علمية موثوقة للبحث في الموضوع التالي. لا تخترع روابط أو عناوين؛ اذكر بوضوح أن الروابط تحتاج إلى تحقق مباشر: ' + topic,
  '.تلخيص موضوع': topic => 'لخّص الموضوع التالي في نقاط رئيسية، ثم اذكر أهم المصطلحات والخلاصة: ' + topic,
  '.خريطة مفاهيم': topic => 'أنشئ خريطة مفاهيم نصية للموضوع التالي باستخدام أسهم وعلاقات واضحة بين المفاهيم: ' + topic,
  '.بطاقة معلومة': topic => 'أنشئ بطاقة تعليمية قصيرة عن الموضوع التالي تتضمن سؤالًا وإجابة وحقيقة أساسية: ' + topic
};

export async function sonKnowledgeCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const user = getUser(sender);
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });

  if (command === '.معلومة عشوائية') {
    const facts = [
      'الأخطبوط له ثلاثة قلوب، ويتغير لون دمه بسبب بروتين الهيموسيانين.',
      'تستغرق أشعة الشمس نحو 8 دقائق و20 ثانية للوصول إلى الأرض.',
      'النحل يتواصل مع أفراد خليته بحركات تُعرف برقصة الاهتزاز.',
      'توجد المياه في الطبيعة في حالات صلبة وسائلة وغازية.',
      'تتكون قشرة الأرض من صفائح تكتونية تتحرك ببطء شديد.',
      'الضوء في الفراغ أسرع من أي جسم ذي كتلة وفق النسبية الخاصة.',
      'بعض أنواع البكتيريا تعيش في بيئات شديدة الحرارة أو الملوحة.'
    ];
    const fact = facts[Math.floor(Math.random() * facts.length)];
    await send('💡 『 معلومة عشوائية 』\n' + fact);
    return true;
  }

  if (command === '.اختبار معلومات') {
    user.sonKnowledgeQuiz ||= null;
    if (args && user.sonKnowledgeQuiz) {
      const quiz = user.sonKnowledgeQuiz;
      user.sonKnowledgeQuiz = null;
      const answer = normalizeAnswer(args);
      const correct = [quiz.answer, ...(quiz.aliases || [])].some(value => normalizeAnswer(value) === answer);
      user.sonKnowledgeQuizHistory ||= [];
      user.sonKnowledgeQuizHistory.push({ correct, at: Date.now(), question: quiz.question });
      if (user.sonKnowledgeQuizHistory.length > 100) user.sonKnowledgeQuizHistory.shift();
      saveDB(db);
      await send((correct ? '✅ إجابة صحيحة!' : '❌ ليست الإجابة الصحيحة.') +
        '\nالإجابة: ' + quiz.answer + '\n💡 ' + quiz.fact +
        '\nاكتب .اختبار معلومات للحصول على سؤال جديد.');
      return true;
    }
    const question = QUIZ_BANK[Math.floor(Math.random() * QUIZ_BANK.length)];
    user.sonKnowledgeQuiz = { ...question, askedAt: Date.now() };
    saveDB(db);
    await send('🧠 『 اختبار معلومات 』\n' + question.question +
      '\n\nأرسل إجابتك هكذا: .اختبار معلومات إجابتك');
    return true;
  }

  const prompt = PROMPTS[command];
  if (!prompt) return false;
  if (!args) {
    await send('اكتب الموضوع أو المصطلح بعد الأمر. مثال: ' + command + ' الطاقة المتجددة');
    return true;
  }
  try {
    const handled = await aiCommand(sock, message, '.اسأل ' + prompt(args));
    if (!handled) await send('⚠️ خدمة المعرفة بالذكاء الاصطناعي غير متاحة الآن.');
  } catch {}
  return true;
}
