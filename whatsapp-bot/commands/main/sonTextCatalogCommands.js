import { aiCommand } from '../ai/ai.js';

export const SON_TEXT_CATALOG_COMMANDS = [
  '.عد الكلمات', '.عد الحروف', '.عد الأسطر', '.إضافة التشكيل',
  '.تحويل إلى أحرف كبيرة', '.تحويل إلى أحرف صغيرة', '.دمج النصوص',
  '.استخراج البريد', '.إخفاء بيانات النص', '.تنسيق جدول',
  '.تحويل تاريخ نصي', '.تحويل أرقام عربية', '.تحويل أرقام إنجليزية',
  '.كشف اللغة', '.قاموس'
];

const clean = value => String(value || '').trim();
const normalizeDigits = value => String(value || '')
  .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
  .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
const toArabicDigits = value => String(value || '').replace(/[0-9]/g, digit => '٠١٢٣٤٥٦٧٨٩'[Number(digit)]);
const toEnglishDigits = value => normalizeDigits(value);
const wordCount = value => clean(value).split(/\\s+/u).filter(Boolean).length;

function parseDateText(value) {
  const raw = normalizeDigits(clean(value));
  let year, month, day;
  let match = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (match) [, year, month, day] = match.map(Number);
  else {
    match = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (match) [, day, month, year] = match.map(Number);
  }
  if (!match) {
    const parsed = new Date(raw);
    if (!Number.isFinite(parsed.getTime())) return null;
    year = parsed.getFullYear(); month = parsed.getMonth() + 1; day = parsed.getDate();
  }
  const date = new Date(year, month - 1, day, 12, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function detectLanguage(value) {
  const scripts = [
    ['العربية', /\p{Script=Arabic}/gu],
    ['الإنجليزية/اللاتينية', /\p{Script=Latin}/gu],
    ['السيريلية', /\p{Script=Cyrillic}/gu],
    ['الصينية', /\p{Script=Han}/gu],
    ['اليابانية', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
    ['الكورية', /\p{Script=Hangul}/gu]
  ];
  const counts = scripts.map(([name, regex]) => [name, (value.match(regex) || []).length]).filter(([, count]) => count > 0);
  if (!counts.length) return 'لم أتمكن من تحديد نظام الكتابة من النص.';
  counts.sort((a, b) => b[1] - a[1]);
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  const primary = counts[0][0];
  const other = counts.filter(([name]) => name !== primary).map(([name]) => name);
  return 'نظام الكتابة الغالب: ' + primary + (other.length ? '\nيحتوي النص أيضًا على: ' + other.join('، ') : '') +
    '\nنسبة الحروف من النظام الغالب: ' + Math.round(counts[0][1] / total * 100) + '%.' +
    '\nملاحظة: هذا كشف لنظام الكتابة وليس تحديدًا مؤكدًا للغة.';
}

function formatTable(value) {
  const rows = value.split(/\r?\n/).map(line => line.split('|').map(cell => cell.trim()));
  if (rows.length < 2 || rows[0].length < 2) throw new Error('أرسل صف العناوين ثم صف بيانات، وافصل الأعمدة بعلامة |.');
  if (rows.length > 21 || rows[0].length > 8) throw new Error('الحد الأقصى 20 صف بيانات و8 أعمدة.');
  const width = Math.max(...rows.map(row => row.length));
  const normalized = rows.map(row => Array.from({ length: width }, (_, index) =>
    String(row[index] || '').replace(/\|/g, '\\|')));
  return [
    '| ' + normalized[0].join(' | ') + ' |',
    '| ' + normalized[0].map(() => '---').join(' | ') + ' |',
    ...normalized.slice(1).map(row => '| ' + row.join(' | ') + ' |')
  ].join('\n');
}

function maskSensitive(value) {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, email => {
      const [local, domain] = email.split('@');
      return local.slice(0, 1) + '***@' + domain;
    })
    .replace(/(?<!\w)\+?\d[\d\s().-]{5,}\d(?!\w)/g, phone => {
      const digits = phone.replace(/\D/g, '');
      if (digits.length < 7) return phone;
      return '•'.repeat(Math.max(4, digits.length - 4)) + digits.slice(-4);
    });
}

function extractMailDomains(value) {
  const emails = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  const counts = new Map();
  for (const email of emails) {
    const domain = email.split('@')[1].toLowerCase();
    counts.set(domain, (counts.get(domain) || 0) + 1);
  }
  return counts.size
    ? [...counts].sort((a, b) => b[1] - a[1]).map(([domain, count]) => domain + ' — ' + count).join('\n')
    : 'لم يتم العثور على نطاقات بريد إلكتروني.';
}

export async function sonTextCatalogCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const text = clean(rawText);
  const command = [...SON_TEXT_CATALOG_COMMANDS].sort((a, b) => b.length - a.length)
    .find(item => text === item || text.startsWith(item + ' '));
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const reply = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  if (!args) {
    await reply('اكتب البيانات بعد الأمر. مثال: ' + command + ' النص المطلوب.');
    return true;
  }

  if (command === '.عد الكلمات') {
    await reply('📝 عدد الكلمات: ' + wordCount(args));
    return true;
  }
  if (command === '.عد الحروف') {
    await reply('🔤 عدد الحروف مع المسافات: ' + Array.from(args).length);
    return true;
  }
  if (command === '.عد الأسطر') {
    const lines = args.split(/\r?\n/).filter(line => line.trim());
    await reply('📄 عدد الأسطر غير الفارغة: ' + lines.length);
    return true;
  }
  if (command === '.تحويل إلى أحرف كبيرة') {
    await reply(args.toLocaleUpperCase('en'));
    return true;
  }
  if (command === '.تحويل إلى أحرف صغيرة') {
    await reply(args.toLocaleLowerCase('en'));
    return true;
  }
  if (command === '.دمج النصوص') {
    const parts = args.split('|').map(clean);
    if (parts.length < 2) { await reply('الصيغة: .دمج النصوص فاصل | نص أول | نص ثانٍ. الفواصل: مسافة، سطر، فاصلة، شرطة.'); return true; }
    const separators = { 'مسافة': ' ', 'سطر': '\n', 'فاصلة': '، ', 'فاصلة إنجليزية': ', ', 'شرطة': ' - ' };
    const separator = separators[parts[0]];
    if (separator !== undefined) {
      if (parts.length < 3) { await reply('أضف نصين على الأقل بعد الفاصل.'); return true; }
      await reply(parts.slice(1).filter(Boolean).join(separator));
    } else {
      await reply(parts.filter(Boolean).join(' '));
    }
    return true;
  }
  if (command === '.استخراج البريد') {
    await reply('📧 نطاقات البريد الإلكتروني:\n' + extractMailDomains(args));
    return true;
  }
  if (command === '.إخفاء بيانات النص') {
    await reply(maskSensitive(args).slice(0, 3500));
    return true;
  }
  if (command === '.تنسيق جدول') {
    try { await reply(formatTable(args).slice(0, 3500)); }
    catch (error) { await reply('⚠️ ' + error.message); }
    return true;
  }
  if (command === '.تحويل تاريخ نصي') {
    const date = parseDateText(args);
    if (!date) { await reply('⚠️ تاريخ غير صالح. أمثلة: 2027-01-15 أو 15/01/2027.'); return true; }
    await reply('📅 التاريخ: ' + date.toLocaleDateString('ar-EG', { dateStyle: 'full' }) +
      '\nISO: ' + [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')].join('-'));
    return true;
  }
  if (command === '.تحويل أرقام عربية') {
    await reply(toArabicDigits(args));
    return true;
  }
  if (command === '.تحويل أرقام إنجليزية') {
    await reply(toEnglishDigits(args));
    return true;
  }
  if (command === '.كشف اللغة') {
    await reply(detectLanguage(args));
    return true;
  }
  if (command === '.إضافة التشكيل') {
    try {
      const handled = await aiCommand(sock, message,
        '.اسأل ضع التشكيل العربي المناسب للنص التالي، وأعد النص بعد التشكيل فقط دون شرح أو تغيير الكلمات: ' + args);
      if (!handled) await reply('⚠️ خدمة التشكيل بالذكاء الاصطناعي غير متاحة الآن.');
    } catch {}
    return true;
  }
  if (command === '.قاموس') {
    try {
      const handled = await aiCommand(sock, message,
        '.اسأل اشرح معنى الكلمة أو العبارة التالية بالعربية المبسطة، واذكر نوعها ومثالًا قصيرًا مناسبًا: ' + args);
      if (!handled) await reply('⚠️ خدمة القاموس غير متاحة الآن.');
    } catch {}
    return true;
  }
  return false;
}
