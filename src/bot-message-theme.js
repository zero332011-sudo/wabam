import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const commandReplyContext = new AsyncLocalStorage();
const TELEGRAM_BORDER = '╭━━━━━━━━━━━━━━━━━━━━━━╮';
export const SON_SIGNATURE = '> _⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_';
export const SON_PLAIN_SIGNATURE = '⌬ ULTRA ⏤͟͟͞͞ SON⃝⃕🐉𝆺𝅥';
export const SON_BOLD_SIGNATURE_TEXT = '⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥';

export function ensureSingleSonFooter(value, style = 'bold') {
  const body = String(value ?? '').split('\\n')
    .filter(line => !/⌬.*🐉/i.test(line.normalize('NFKC')))
    .join('\\n').trim();
  const signature = style === 'plain' ? SON_PLAIN_SIGNATURE : SON_BOLD_SIGNATURE_TEXT;
  return body ? body + '\\n\\n' + signature : signature;
}
const TELEGRAM_FOOTER = SON_SIGNATURE;
const TELEGRAM_FOOTER_PLAIN = SON_PLAIN_SIGNATURE;
const TELEGRAM_FOOTERS = [TELEGRAM_FOOTER, TELEGRAM_FOOTER_PLAIN];
const SON_HEADER = '🌀 SON BOT • SMART WHATSAPP';

// توحيد محافظ لعبارات الرد فقط؛ أسماء الأوامر والروابط والقيم الديناميكية لا تتغير.
const EGYPTIAN_REPLY_REPLACEMENTS = Object.freeze([
  ['لا يوجد أي', 'مفيش أي'],
  ['لا توجد أي', 'مفيش أي'],
  ['هذا الخيار', 'الخيار ده'],
  ['هذه البيانات', 'البيانات دي'],
  ['هذا الرقم', 'الرقم ده'],
  ['هذه المجموعة', 'المجموعة دي'],
  ['لا توجد', 'مفيش'],
  ['لا يوجد', 'مفيش'],
  ['لا يمكن', 'مينفعش'],
  ['يرجى', 'من فضلك'],
  ['تعذر', 'مش قادر'],
  ['يمكنك', 'تقدر'],
  ['سيتم', 'هيتم'],
  ['أدخل', 'اكتب'],
  ['أرسل', 'ابعت'],
  ['حاليًا', 'دلوقتي'],
  ['لاحقًا', 'بعد كده'],
  ['مرة أخرى', 'تاني'],
  ['غير متاح', 'مش متاح'],
  ['غير متاحة', 'مش موجودة'],
  ['غير متوفرة', 'مش موجودة'],
  ['غير متوفر', 'مش موجود'],
  ['متاح', 'موجود'],
  ['متاحة', 'موجودة'],
  ['المتاح', 'الموجود'],
  ['جميع', 'كل'],
  ['فقط', 'بس'],
  ['أيضًا', 'كمان'],
  ['لكن', 'بس'],
  ['لذلك', 'عشان كده'],
  ['الذي', 'اللي'],
  ['التي', 'اللي'],
  ['الذين', 'اللي'],
  ['هذه', 'دي'],
  ['هذا', 'ده'],
  ['تلك', 'دي'],
  ['ذلك', 'ده'],
  ['اختر', 'اختار'],
  ['اختاروا', 'اختاروا'],
  ['ينبغي', 'لازم'],
  ['يجب', 'لازم'],
  ['غير صحيح', 'غلط'],
  ['صحيح', 'صح'],
  ['أثناء', 'وقت'],
  ['حتى', 'لحد'],
  ['محفوظة', 'متخزنة'],
  ['محفوظ', 'متخزن'],
  ['التحقق', 'التأكد'],
  ['أذونات', 'صلاحيات'],
  ['تنفيذ', 'تشغيل'],
  ['مطلوب', 'محتاج'],
  ['المطلوب', 'المحتاج'],
  ['رسميًا', 'رسمي'],
  ['بنجاح', 'بنجاح']
]);

export function normalizeEgyptianReply(value) {
  if (typeof value !== 'string' || !value) return value;
  return EGYPTIAN_REPLY_REPLACEMENTS.reduce((text, [from, to]) => text.split(from).join(to), value);
}

function resolveThemePaths(rootOrShared) {
  const base = path.resolve(rootOrShared || process.env.WABAM_DATA_DIR || './data');
  const isSharedDirectory = path.basename(base) === 'shared';
  const sharedDir = isSharedDirectory ? base : path.join(base, 'shared');
  const dataRoot = isSharedDirectory ? path.dirname(base) : base;
  return [path.join(sharedDir, 'bot-theme.json'), path.join(dataRoot, 'games', 'bot-theme.json')];
}

export const BOT_APPEARANCES = Object.freeze({
  son: { id: 'son', name: 'SON BOT', header: '', footer: TELEGRAM_FOOTER, emblem: '🌀' }
});

function resolveAppearancePath(rootOrShared, instanceNumber) {
  const base = path.resolve(rootOrShared || process.env.WABAM_DATA_DIR || './data');
  const dataRoot = path.basename(base) === 'shared' ? path.dirname(base) : base;
  const number = String(instanceNumber || '').replace(/\D/g, '');
  return number ? path.join(dataRoot, 'whatsapp', 'instances', number, 'bot-theme.json') : null;
}

export function readBotMessageTheme(rootOrShared, instanceNumber) {
  const instancePath = resolveAppearancePath(rootOrShared, instanceNumber);
  const candidates = [...(instancePath ? [instancePath] : []), ...resolveThemePaths(rootOrShared)];
  for (const file of candidates) {
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const preset = BOT_APPEARANCES.son;
        const legacyAppearance = /dragon.?ball|jujutsu|demon.?slayer|death.?note|naruto|one.?piece|solo.?leveling|hunter.?x.?hunter/i
          .test([value.appearanceId, value.appearanceName, value.messageHeader, value.messageFooter].join(' '));
        return {
          ...preset, ...value,
          appearanceId: 'son', appearanceName: preset.name,
          header: preset.header, footer: preset.footer, emblem: preset.emblem,
          messageHeader: legacyAppearance ? preset.header : (value.messageHeader || preset.header),
          messageFooter: legacyAppearance ? preset.footer : (value.messageFooter || preset.footer)
        };
      }
    } catch {}
  }
  return { ...BOT_APPEARANCES.son, appearanceId: 'son' };
}

export function saveBotMessageAppearance(rootOrShared, instanceNumber, appearanceId) {
  const preset = BOT_APPEARANCES[String(appearanceId || '')];
  if (!preset) throw new Error('المظهر المطلوب غير موجود.');
  const file = resolveAppearancePath(rootOrShared, instanceNumber);
  if (!file) throw new Error('تعذر تحديد رقم نسخة واتساب لحفظ المظهر.');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const value = { appearanceId: preset.id, appearanceName: preset.name, messageHeader: preset.header, messageFooter: preset.footer, applyLiveFormatting: true };
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
  return preset;
}

export function runWithCommandReplyFormatting(callback, enabled = true) {
  return enabled ? commandReplyContext.run(true, callback) : callback();
}

export function isCommandReplyFormattingActive() {
  return commandReplyContext.getStore() === true;
}

function plainText(value, limit = 180) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, limit).trim();
}

function stripSignatures(value, extraFooters = []) {
  const signatures = new Set([...TELEGRAM_FOOTERS, ...extraFooters].filter(Boolean).map(s => s.normalize('NFKC').trim()));
  return value.split('\n').filter(line => {
    const normalized = line.normalize('NFKC').trim().replace(/^>\s*/, '');
    const isSonFooter = /⌬.*🐉/i.test(normalized);
    return !signatures.has(normalized) && !isSonFooter;
  }).join('\n').trim();
}

// Saved developer formatting (header/footer) applies only while live formatting is enabled.
function themeFraming(theme = {}) {
  const enabled = theme && typeof theme === 'object' && theme.applyLiveFormatting !== false;
  return {
    header: enabled ? plainText(theme.messageHeader) : '',
    footer: (enabled ? plainText(theme.messageFooter) : '') || TELEGRAM_FOOTER
  };
}

export function formatTelegramMessage(value, theme = {}) {
  const raw = normalizeEgyptianReply(String(value ?? '').replace(/^\s*>\s?/gm, '').trim());
  if (!raw) return raw;
  const { header, footer } = themeFraming(theme);
  const body = stripSignatures(raw, [footer]);
  return [TELEGRAM_BORDER, header || 'SON BOT', '╰━━━━━━━━━━━━━━━━━━━━━━╯', '', body, '', footer.replace(/^>\s?/, '')].join('\n');
}

export function formatWhatsAppCommandContent(content, theme = {}, active = isCommandReplyFormattingActive()) {
  if (!content || typeof content !== 'object') return content;
  const next = { ...content };
  const live = active && theme?.applyLiveFormatting !== false;
  const { header, footer } = live ? themeFraming(theme) : { header: '', footer: TELEGRAM_FOOTER };
  for (const key of ['text', 'caption']) {
    if (typeof next[key] !== 'string' || !next[key].trim()) continue;
    const original = next[key];
    let body = normalizeEgyptianReply(stripSignatures(original, [footer]));
    if (!live && body === original.trim()) continue;
    if (header && body.startsWith(header)) body = body.slice(header.length).trim();
    next[key] = [...(header ? [header, ''] : []), body, '', footer].join('\n');
  }
  return next;
}
