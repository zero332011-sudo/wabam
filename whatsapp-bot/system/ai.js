import { getDB, saveDB } from '../database/db.js';
import { isDeveloper } from '../utils/permissions.js';

const busy = new Set();
const lastRequestAt = new Map();
const HISTORY_LIMIT = 12;
const COOLDOWN_MS = 8000;

function unwrap(message) {
  let current = message?.message || {};
  const wrappers = ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage'];
  for (let i = 0; i < 8; i++) {
    const key = wrappers.find(name => current[name]?.message);
    if (!key) break;
    current = current[key].message;
  }
  return current;
}

function getContext(message) {
  const body = unwrap(message);
  for (const key of ['extendedTextMessage', 'imageMessage', 'videoMessage', 'documentMessage', 'audioMessage', 'stickerMessage']) {
    if (body[key]?.contextInfo) return body[key].contextInfo;
  }
  return {};
}

function cleanJid(value) {
  return String(value || '').replace(/:\d+(?=@)/, '');
}

function botIdentities(sock) {
  return new Set([sock.user?.id, sock.user?.lid, sock.user?.phoneNumber].filter(Boolean).map(cleanJid));
}

function isBotMentioned(sock, context) {
  const ids = botIdentities(sock);
  return (context.mentionedJid || []).some(id => ids.has(cleanJid(id)));
}

function isReplyToBot(sock, context) {
  if (!context.stanzaId) return false;
  if (context.fromMe === true) return true;
  const ids = botIdentities(sock);
  return [context.participant, context.participantPn, context.participantAlt]
    .filter(Boolean).some(id => ids.has(cleanJid(id)));
}

function getTrigger(sock, message, text) {
  const context = getContext(message);
  const phrase = text.match(/^\s*بوت\s+الموضوع(?=\s|$|[،:!؟-])[\s:،-]*/iu);
  if (phrase) return text.slice(phrase[0].length).trim();
  if (isBotMentioned(sock, context) || isReplyToBot(sock, context)) {
    return text.replace(/@\d{5,16}/g, '').trim();
  }
  return null;
}

function cairoDay() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function limits() {
  return {
    user: Math.max(1, Number(process.env.AI_DAILY_USER_LIMIT) || 20),
    group: Math.max(1, Number(process.env.AI_DAILY_GROUP_LIMIT) || 100)
  };
}

async function generateReply(history) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('AI_NOT_CONFIGURED');
  const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      model,
      store: false,
      system_instruction: 'أنت مساعد WABAM داخل مجموعات واتساب. تحدث بعفوية واحترام باللهجة المصرية عندما يناسب السياق، وافهم العربية الفصحى والأخطاء الإملائية. أجب عن الأسئلة العامة والدراسة والأنمي والألعاب. اجعل الرد واضحًا ومناسبًا للمراهقين. لا تقدم محتوى جنسيًا أو وصفًا تفصيليًا لإيذاء النفس أو العنف، ولا تشجع على تحديات خطرة أو مخالفة القانون. لا تدّع أنك إنسان أو أنك نفذت أفعالًا خارج المحادثة. لا تخترع معلومات عند عدم التأكد.',
      input: history
    }),
    signal: AbortSignal.timeout(25000)
  });

  if (!response.ok) {
    const error = new Error('GEMINI_HTTP_' + response.status);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  const steps = Array.isArray(data.steps) ? data.steps : [];
  const answer = String(data.output_text || steps
    .filter(step => step.type === 'model_output')
    .flatMap(step => step.content || [])
    .filter(part => part.type === 'text')
    .map(part => part.text || '')
    .join('')).trim();
  if (!answer) throw new Error('EMPTY_AI_RESPONSE');
  return { answer: answer.slice(0, 3500), steps };
}

export async function aiCommand(sock, message, text) {
  const parts = text.trim().split(/\s+/);
  if (parts[0] !== '.ذكاء') return false;
  const jid = message.key.remoteJid;
  const sender = message.key.participant || jid;

  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: '🤖 أوامر الذكاء الاصطناعي تعمل داخل المجموعات فقط.' });
    return true;
  }

  const action = parts[1] || 'مساعدة';
  const db = getDB();
  db.groups[jid] ||= {};

  if (action === 'تشغيل' || action === 'ايقاف' || action === 'إيقاف') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ تشغيل وإيقاف الذكاء الاصطناعي للمطورين فقط.' });
      return true;
    }
    if (action === 'تشغيل' && !process.env.GEMINI_API_KEY) {
      await sock.sendMessage(jid, { text: '⚠️ مفتاح Gemini غير مضبوط في متغيرات الاستضافة: GEMINI_API_KEY.' });
      return true;
    }
    db.groups[jid].aiEnabled = action === 'تشغيل';
    saveDB(db);
    await sock.sendMessage(jid, {
      text: action === 'تشغيل'
        ? '✅ تم تشغيل الذكاء الاصطناعي في هذه المجموعة.\n💬 رد على البوت أو اعمله منشن أو اكتب: بوت الموضوع ثم سؤالك.'
        : '🔕 تم إيقاف الذكاء الاصطناعي في هذه المجموعة.'
    });
    return true;
  }

  if (action === 'حالة') {
    await sock.sendMessage(jid, {
      text: db.groups[jid].aiEnabled
        ? '🟢 الذكاء الاصطناعي يعمل في هذه المجموعة.'
        : '🔴 الذكاء الاصطناعي متوقف في هذه المجموعة.'
    });
    return true;
  }

  if (action === 'مسح') {
    const key = jid + ':' + sender;
    delete db.aiConversations[key];
    saveDB(db);
    await sock.sendMessage(jid, { text: '🧹 تم مسح سياق محادثتك مع الذكاء الاصطناعي في هذه المجموعة فقط.' });
    return true;
  }

  await sock.sendMessage(jid, {
    text: '🤖 أوامر الذكاء الاصطناعي\n' +
      '👑 للمطور: .ذكاء تشغيل | .ذكاء إيقاف\n' +
      '📊 .ذكاء حالة — معرفة الحالة\n' +
      '🧹 .ذكاء مسح — مسح سياق محادثتك\n' +
      '💬 للاستدعاء: رد على البوت أو اعمله منشن أو اكتب «بوت الموضوع» ثم سؤالك.'
  });
  return true;
}

export async function aiMessage(sock, message, text) {
  const jid = message.key.remoteJid;
  if (!jid?.endsWith('@g.us') || !text || text.startsWith('.')) return false;

  const db = getDB();
  if (!db.groups[jid]?.aiEnabled) return false;

  const prompt = getTrigger(sock, message, text);
  if (prompt === null) return false;
  if (!prompt) {
    await sock.sendMessage(jid, { text: '💬 اكتب سؤالك بعد منشن البوت أو عبارة «بوت الموضوع».' }, { quoted: message });
    return true;
  }
  if (!process.env.GEMINI_API_KEY) {
    await sock.sendMessage(jid, { text: '⚠️ الذكاء الاصطناعي غير مضبوط بعد. أضف GEMINI_API_KEY في متغيرات الاستضافة.' }, { quoted: message });
    return true;
  }

  const sender = message.key.participant || jid;
  const conversationKey = jid + ':' + sender;
  if (busy.has(conversationKey)) return true;

  const now = Date.now();
  const previous = lastRequestAt.get(conversationKey) || 0;
  if (now - previous < COOLDOWN_MS) {
    await sock.sendMessage(jid, { text: '⏳ استنى شوية قبل ما تبعت سؤال تاني.' }, { quoted: message });
    return true;
  }

  const day = cairoDay();
  db.aiUsage ||= {};
  db.aiUsage[day] ||= { total: 0, users: {} };
  const usage = db.aiUsage[day];
  const cap = limits();
  const userCount = Number(usage.users[conversationKey] || 0);
  if (Number(usage.total || 0) >= cap.group || userCount >= cap.user) {
    await sock.sendMessage(jid, { text: '📊 تم الوصول لحد الاستخدام اليومي للذكاء الاصطناعي. جرّب بكرة.' }, { quoted: message });
    return true;
  }

  busy.add(conversationKey);
  lastRequestAt.set(conversationKey, now);
  usage.total = Number(usage.total || 0) + 1;
  usage.users[conversationKey] = userCount + 1;
  for (const oldDay of Object.keys(db.aiUsage)) {
    if (oldDay < day) delete db.aiUsage[oldDay];
  }
  saveDB(db);

  try {
    const turns = Array.isArray(db.aiConversations[conversationKey])
      ? db.aiConversations[conversationKey].slice(-(HISTORY_LIMIT / 2))
      : [];
    const userStep = { type: 'user_input', content: prompt };
    const requestHistory = [
      ...turns.flatMap(turn => [turn.user, ...(turn.steps || [])]),
      userStep
    ];
    const result = await generateReply(requestHistory);
    db.aiConversations[conversationKey] = [
      ...turns,
      { user: userStep, steps: result.steps }
    ].slice(-(HISTORY_LIMIT / 2));
    saveDB(db);
    await sock.sendMessage(jid, { text: result.answer }, { quoted: message });
  } catch (error) {
    console.error('WABAM Gemini:', error?.message || error);
    let reply = '❌ حصلت مشكلة أثناء الاتصال بالذكاء الاصطناعي. حاول مرة تانية بعد قليل.';
    if (error.message === 'AI_NOT_CONFIGURED') reply = '⚠️ مفتاح Gemini غير موجود في متغيرات الاستضافة.';
    else if (error.status === 429) reply = '⏳ وصلت لحصة Gemini أو حد الطلبات مؤقتًا. جرّب لاحقًا.';
    else if (error.status === 403) reply = '🔒 مفتاح Gemini أو صلاحيات المشروع لا تسمح بالطلب.';
    else if (error.status === 404) reply = '⚠️ اسم نموذج Gemini غير متاح لهذا المفتاح. راجع GEMINI_MODEL في الاستضافة.';
    await sock.sendMessage(jid, { text: reply }, { quoted: message });
  } finally {
    busy.delete(conversationKey);
  }
}
