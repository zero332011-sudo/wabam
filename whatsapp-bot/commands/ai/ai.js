import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';
import { searchWebFallback, isSearchAllowed, formatFallbackSearchReply } from './webSearchFallback.js';

const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const API_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const groupCooldowns = new Map();
const COOLDOWN_MS = 12_000;

function getOutputText(data) {
  const chunks = [];
  const citations = [];
  for (const step of data?.steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const item of step.content || []) {
      if (item?.type !== 'text' || !item.text) continue;
      chunks.push(item.text);
      for (const annotation of item.annotations || []) {
        if (annotation?.type === 'url_citation' && annotation.url) {
          citations.push({ title: annotation.title || annotation.url, url: annotation.url });
        }
      }
    }
  }
  const unique = [...new Map(citations.map(item => [item.url, item])).values()].slice(0, 5);
  return { text: chunks.join('\n').trim(), citations: unique };
}

async function askGemini(prompt, useSearch = false) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY_MISSING');

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      model: MODEL,
      store: false,
      input: [
        {
          type: 'user_input',
          content: [{
            type: 'text',
            text: [
              'أنت مساعد SON Malek داخل واتساب. أجب بالعربية الواضحة وباختصار مفيد.',
              'التزم بالمحتوى المناسب للمراهقين والعائلات. لا تقدم تعليمات مؤذية أو خطرة أو محتوى جنسيًا صريحًا، ولا تساعد في العثور على خدمات أو مواد خطرة أو غير مناسبة.',
              'إذا لم تكن متأكدًا فقل ذلك بوضوح، ولا تخترع معلومات أو مصادر.',
              'عند استخدام البحث، اكتب إجابة مفيدة ومباشرة كنص كامل أولًا، ثم اذكر أسماء المصادر التي اعتمدت عليها. لا تكتفِ بإرسال روابط أو عناوين صفحات دون تلخيص المعلومة.',
              prompt
            ].join('\n\n')
          }]
        }
      ],
      ...(useSearch ? { tools: [{ type: 'google_search' }] } : {})
    }),
    signal: AbortSignal.timeout(45_000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error?.message || ('HTTP ' + response.status);
    throw new Error('GEMINI_API_ERROR: ' + message);
  }
  const result = getOutputText(data);
  if (!result.text) throw new Error('GEMINI_EMPTY_RESPONSE');
  return result;
}

function stripSearchLinks(value) {
  return String(value || '')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi, '$1')
    .replace(/https?:\/\/[^\s)\]}>]+/gi, '')
    .replace(/\bwww\.[^\s)\]}>]+/gi, '')
    .replace(/\b[a-z0-9][a-z0-9.-]*\.(?:com|org|net|edu|gov|io|co|uk)\b(?:\/[^\s<>]*)?/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function citationName(item) {
  const title = String(item?.title || '').trim();
  if (title && !/^https?:\/\//i.test(title) && !/^www\./i.test(title)) return stripSearchLinks(title);
  try { return new URL(item?.url || title).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function formatReply(result, useSearch = false) {
  const body = '🌀 SON Malek AI\n\n' + stripSearchLinks(result?.text);
  const names = useSearch && Array.isArray(result?.citations)
    ? [...new Set(result.citations.map(citationName).filter(Boolean))].slice(0, 5)
    : [];
  // Source names are listed without URLs so WhatsApp does not create link previews.
  return (body + (names.length ? '\n\n🔎 المصادر: ' + names.join('، ') : '')).slice(0, 6500);
}

async function sendAI(sock, jid, prompt, useSearch, quoted) {
  await sock.sendMessage(jid, { text: useSearch ? '🔎 جاري البحث وتجهيز الإجابة...' : '🤖 جاري التفكير...' }, quoted ? { quoted } : {});
  try {
    console.log(useSearch ? 'WABAM search request started.' : 'SON Malek AI request started.');
    const result = await askGemini(prompt, useSearch);
    await sock.sendMessage(jid, { text: formatReply(result, useSearch) }, quoted ? { quoted } : {});
    return;
  } catch (error) {
    console.error(useSearch ? 'WABAM Gemini search failed:' : 'WABAM Gemini:', error?.name || 'request failed');
    if (useSearch) {
      try {
        const fallbackResult = await searchWebFallback(prompt);
        await sock.sendMessage(jid, { text: formatFallbackSearchReply(fallbackResult) }, quoted ? { quoted } : {});
        return;
      } catch (fallbackError) {
        console.error('WABAM web search fallback:', fallbackError?.name || 'provider failure');
        const reason = String(fallbackError?.message || fallbackError || 'unknown');
        const userMessage = reason.startsWith('SEARCH_PROVIDERS_FAILED')
          ? '⚠️ محركات البحث غير متاحة حاليًا، ولم أتمكن من الوصول إلى نتائج موثوقة. جرّب صياغة أبسط أو أعد المحاولة لاحقًا.'
          : '⚠️ لم أجد نتائج مناسبة لهذا البحث. جرّب كلمات أوضح أو موضوعًا أكثر تحديدًا.';
        await sock.sendMessage(jid, { text: userMessage }, quoted ? { quoted } : {});
        // The user already received a clear message; do not rethrow and trigger a second generic error reply.
        return;
      }
    }
    const message = error?.message === 'GEMINI_API_KEY_MISSING'
      ? '⚠️ مفتاح Gemini غير مضبوط. أضف GEMINI_API_KEY في Environment Variables على FadeHost ثم أعد تشغيل السيرفر.'
      : error?.message?.startsWith('GEMINI_API_ERROR:')
        ? '❌ Gemini رفض الطلب: ' + error.message.replace('GEMINI_API_ERROR: ', '').slice(0, 350)
        : '❌ تعذر الحصول على رد من الذكاء الاصطناعي الآن. حاول لاحقًا.';
    await sock.sendMessage(jid, { text: message }, quoted ? { quoted } : {});
    throw error;
  }
}

const AI_TASKS = [
  ['.بحث ويب', 'ابحث في الويب عن الموضوع التالي وقدّم خلاصة موثوقة مع أسماء المصادر: ', true],
  ['.لخص رابط', 'حاول الوصول إلى محتوى الرابط التالي وتلخيصه، واذكر بوضوح إن تعذر الوصول: ', true],
  ['.مصادر', 'ابحث عن مصادر موثوقة حول الموضوع التالي، واشرح باختصار ما يدعمه كل مصدر: ', true],
  ['.مساعد برمجة', 'ساعدني في فهم أو تنفيذ المهمة البرمجية التالية مع مراعاة الأمان: ', false],
  ['.اقتراح كود', 'اقترح تحسينات واضحة للكود التالي واشرح سبب كل تحسين: ', false],
  ['.شرح كود', 'اشرح الكود التالي خطوة بخطوة بلغة مبسطة: ', false],
  ['.فحص كود', 'افحص الكود التالي بحثًا عن أخطاء منطقية أو نحوية ومشكلات أمان، ولا تنفذ الكود: ', false],
  ['.سؤال وجواب', 'أنشئ جلسة سؤال وجواب قصيرة حول الموضوع التالي، مع إجابات واضحة: ', false],
  ['.إعادة صياغة', 'أعد صياغة النص التالي مع الحفاظ على المعنى: ', false],
  ['.ترجمة', 'ترجم النص التالي إلى العربية الواضحة، ما لم يحدد المستخدم لغة أخرى: ', false],
  ['.تلخيص', 'لخّص النص التالي في نقاط مركزة: ', false],
  ['.تصحيح', 'صحح النص التالي إملائيًا ونحويًا مع الحفاظ على أسلوبه: ', false],
  ['.اختصار نص', 'اختصر النص التالي مع الحفاظ على أهم المعلومات والأسماء والأرقام: ', false],
  ['.تدقيق لغوي', 'دقق النص التالي لغويًا وإملائيًا ونحويًا مع الحفاظ على المعنى: ', false],
  ['.توليد عنوان', 'اقترح عنوانًا واضحًا وجذابًا ومناسبًا للنص التالي: ', false],
  ['.نقاط رئيسية', 'استخرج النقاط الرئيسية من النص التالي في قائمة مرتبة: ', false],
  ['.جدول من نص', 'حوّل المعلومات الواردة في النص التالي إلى جدول منظم، ولا تخترع بيانات غير موجودة: ', false],
  ['.تنسيق نص', 'نسّق النص التالي بعناوين وفقرات وقوائم مناسبة دون تغيير محتواه: ', false],
  ['.مقارنة', 'قارن بين العناصر التالية وفق معايير واضحة، واذكر حدود المقارنة: ', false],
  ['.حلل نص', 'حلل النص التالي من حيث الفكرة والأسلوب والحجج: ', false],
  ['.شخصية', 'صمم وصفًا أصليًا لشخصية خيالية يتضمن الخلفية والصفات والدوافع: ', false],
  ['.اسماء', 'اقترح مجموعة أسماء مناسبة للطلب التالي: ', false],
  ['.كتابة', 'اكتب نصًا مناسبًا للطلب التالي: ', false],
  ['.فكرة', 'اقترح أفكارًا عملية ومبتكرة للطلب التالي: ', false],
  ['.قصة', 'اكتب قصة أصلية مناسبة للمراهقين والعائلات حول الفكرة التالية: ', false],
  ['.شرح', 'اشرح الموضوع التالي بوضوح مع مثال مناسب: ', false],
  ['.اسأل', 'أجب عن السؤال التالي بدقة ووضوح: ', false]
];

export async function aiCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid;
  const trimmed = text.trim();

  if (trimmed.startsWith('.ذكاء')) {
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '🤖 إعداد الذكاء الاصطناعي متاح داخل المجموعات فقط.' }, { quoted: m });
      return true;
    }
    const action = trimmed.slice('.ذكاء'.length).trim();
    const db = getDB();
    db.groups ||= {};
    db.groups[jid] ||= {};
    if (action === 'تشغيل' || action === 'تفعيل') {
      if (!(await canUseDeveloperTools(sock, m, sender))) {
        await sock.sendMessage(jid, { text: '⛔ تشغيل وضع الذكاء الاصطناعي للمطور أو مشرف الجروب؛ لتجنب استهلاك رصيد API دون إذن.' }, { quoted: m });
        return true;
      }
      if (!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) {
        await sock.sendMessage(jid, { text: '⚠️ أضف GEMINI_API_KEY في Environment Variables على FadeHost أولًا.' }, { quoted: m });
        return true;
      }
      db.groups[jid].aiEnabled = true;
      saveDB(db);
      await sock.sendMessage(jid, { text: '✅ تم تشغيل SON Malek AI في هذه المجموعة. اسأل بكتابة «بوت» قبل السؤال، مثل: بوت من الأب الروحي للأنمي؟ ويمكنك استخدام .ذكاء إيقاف لإيقافه.' }, { quoted: m });
      return true;
    }
    if (action === 'إيقاف' || action === 'ايقاف' || action === 'تعطيل') {
      if (!(await canUseDeveloperTools(sock, m, sender))) {
        await sock.sendMessage(jid, { text: '⛔ إيقاف وضع الذكاء الاصطناعي للمطور أو مشرف الجروب.' }, { quoted: m });
        return true;
      }
      db.groups[jid].aiEnabled = false;
      saveDB(db);
      await sock.sendMessage(jid, { text: '🛑 تم إيقاف SON Malek AI في هذه المجموعة.' }, { quoted: m });
      return true;
    }
    await sock.sendMessage(jid, {
      text: '🤖 حالة SON Malek AI: ' + (db.groups[jid].aiEnabled ? '🟢 يعمل عند كتابة «بوت» قبل السؤال' : '🔴 متوقف') +
        '\nلتشغيله: .ذكاء تشغيل\nلإيقافه: .ذكاء إيقاف\nللبحث المباشر: .بحث سؤالك'
    }, { quoted: m });
    return true;
  }

  if (trimmed === '.إيقاف الذكاء') return aiCommand(sock, m, '.ذكاء إيقاف');
  if (trimmed === '.حالة الذكاء') return aiCommand(sock, m, '.ذكاء');
  // '.كتابة صورة' is an image-editing command (sonMediaCommands), not the AI '.كتابة' task.
  const task = /^\.كتابة صورة(?:\s|$)/.test(trimmed) ? null : AI_TASKS.find(([command]) => trimmed === command || trimmed.startsWith(command + ' '));
  if (task) {
    const [command, instruction, useSearch] = task;
    const prompt = trimmed.slice(command.length).trim();
    if (!prompt) {
      await sock.sendMessage(jid, { text: '✏️ اكتب النص أو السؤال بعد الأمر. مثال: ' + command + ' اشرح لي الفكرة ببساطة.' }, { quoted: m });
      return true;
    }
    if (prompt.length > 1500) {
      await sock.sendMessage(jid, { text: '⚠️ اجعل الطلب أقل من 1500 حرف.' }, { quoted: m });
      return true;
    }
    if (useSearch && !isSearchAllowed(prompt)) {
      await sock.sendMessage(jid, { text: '⛔ لا أستطيع المساعدة في البحث عن هذا النوع من المحتوى.' }, { quoted: m });
      return true;
    }
    if (jid.endsWith('@g.us')) {
      const last = groupCooldowns.get(jid) || 0;
      if (Date.now() - last < COOLDOWN_MS) {
        await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل طلب ذكاء اصطناعي آخر.' }, { quoted: m });
        return true;
      }
      groupCooldowns.set(jid, Date.now());
    }
    await sendAI(sock, jid, instruction + prompt, useSearch, m);
    return true;
  }

  if (trimmed.startsWith('.بحث انمي') || trimmed.startsWith('.بحث شخصية')) return false;

  if (trimmed.startsWith('.بحث')) {
    const query = trimmed.slice('.بحث'.length).trim();
    if (!isSearchAllowed(query)) {
      await sock.sendMessage(jid, { text: '⛔ لا أستطيع المساعدة في البحث عن هذا النوع من المحتوى.' }, { quoted: m });
      return true;
    }
    if (query.length < 3) {
      await sock.sendMessage(jid, { text: '🔎 اكتب ما تريد البحث عنه. مثال: .بحث أحدث أخبار الفضاء' }, { quoted: m });
      return true;
    }
    if (query.length > 700) {
      await sock.sendMessage(jid, { text: '⚠️ اجعل طلب البحث أقل من 700 حرف.' }, { quoted: m });
      return true;
    }
    const last = groupCooldowns.get(jid) || 0;
    if (Date.now() - last < COOLDOWN_MS) {
      await sock.sendMessage(jid, { text: '⏳ انتظر قليلًا قبل طلب بحث آخر.' }, { quoted: m });
      return true;
    }
    groupCooldowns.set(jid, Date.now());
    await sendAI(sock, jid, query, true, m);
    return true;
  }
  return false;
}

export async function aiMessage(sock, m, text) {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith('@g.us') || !text?.trim() || text.trim().startsWith('.')) return false;
  const db = getDB();
  if (!db.groups?.[jid]?.aiEnabled) return false;
  const prompt = extractBotAiPrompt(text);
  if (!prompt) return false;
  if (prompt.length > 1600) {
    await sock.sendMessage(jid, { text: '⚠️ رسالة طويلة جدًا لوضع الذكاء الاصطناعي. اختصرها إلى 1600 حرف.' }, { quoted: m });
    return true;
  }
  const last = groupCooldowns.get(jid) || 0;
  if (Date.now() - last < COOLDOWN_MS) return true;
  groupCooldowns.set(jid, Date.now());
  await sendAI(sock, jid, prompt, false, m);
  return true;
}

export function extractBotAiPrompt(value) {
  const match = String(value || '').trim().match(/^بوت(?:[\s،,:؛-]+)([\s\S]*?)\s*$/u);
  return match?.[1]?.trim() || '';
}


// AI gate for bounded public bot extraction. Unknown or ambiguous actions are rejected.
export async function classifyPublicExtractionActions(actions) {
  if (!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)) return [];
  const bounded = (Array.isArray(actions) ? actions : []).slice(0, 24).map((item, index) => ({
    index, type: String(item?.type || ''), label: String(item?.label || '').slice(0, 180)
  }));
  if (!bounded.length) return [];
  const prompt = [
    'صنّف عناصر قائمة بوت واتساب عامة لاختبارها أثناء تدقيق محدود.',
    'أعد JSON فقط بالشكل {"safe_indices":[0,2]}. لا تضف شرحًا أو markdown.',
    'أدرج فقط القراءة والعرض العام البحت مثل المساعدة والمعلومات العامة وعرض الأقسام.',
    'استبعد أي شيء يرسل رسائل لأشخاص أو ينشر أو يحذف أو يعدّل أو يغيّر صلاحيات أو يدير أعضاء أو يشتري أو يبيع أو يحوّل رصيدًا أو يربط حسابًا أو يحمّل/يرفع ملفات أو يكشف بيانات خاصة أو يطلب أرقامًا أو كلمات مرور أو رموزًا.',
    'إذا كان المعنى غامضًا أو غير مؤكد فاستبعده. لا تفترض أن الزر آمن من اسمه.',
    JSON.stringify(bounded)
  ].join('\n');
  const result = await askGemini(prompt, false);
  const raw = result.text.match(/\{[\s\S]*\}/)?.[0];
  if (!raw) return [];
  let parsed; try { parsed = JSON.parse(raw); } catch { return []; }
  return [...new Set((Array.isArray(parsed.safe_indices) ? parsed.safe_indices : [])
    .filter(i => Number.isInteger(i) && i >= 0 && i < bounded.length))];
}
