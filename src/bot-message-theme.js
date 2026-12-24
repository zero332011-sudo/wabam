import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const commandReplyContext = new AsyncLocalStorage();
const TELEGRAM_BORDER = '╭━━━━━━━━━━━━━━━━━━━━━━╮';
const TELEGRAM_FOOTER = '⌬ SON • SMART WHATSAPP';
const SON_HEADER = '🌀 SON BOT • SMART WHATSAPP';

function resolveThemePaths(rootOrShared) {
  const base = path.resolve(rootOrShared || process.env.WABAM_DATA_DIR || './data');
  const isSharedDirectory = path.basename(base) === 'shared';
  const sharedDir = isSharedDirectory ? base : path.join(base, 'shared');
  const dataRoot = isSharedDirectory ? path.dirname(base) : base;
  return [path.join(sharedDir, 'bot-theme.json'), path.join(dataRoot, 'games', 'bot-theme.json')];
}

export const BOT_APPEARANCES = Object.freeze({
  son: { id: 'son', name: 'SON BOT', header: '🌀 SON BOT', footer: '⌬ SON • SMART WHATSAPP', emblem: '🌀' }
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
  return String(value ?? '').normalize('NFKC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, limit).trim();
}

export function formatTelegramMessage(value, theme = {}) {
  const content = String(value ?? '').normalize('NFKC').replace(/^\\s*>\\s?/gm, '').trim();
  if (!content || content.startsWith(TELEGRAM_BORDER)) return content;
  const applyLiveFormatting = theme.applyLiveFormatting !== false;
  const botName = plainText(theme.botName, 32);
  const configuredHeader = applyLiveFormatting ? plainText(theme.messageHeader, 180) : '';
  const customName = botName ? `🐉 ${botName}` : '';
  const header = configuredHeader || (applyLiveFormatting ? customName : '') || SON_HEADER;
  const configuredFooter = applyLiveFormatting ? plainText(theme.messageFooter, 180) : '';
  const footer = configuredFooter || TELEGRAM_FOOTER;
  return [TELEGRAM_BORDER, header, '╰━━━━━━━━━━━━━━━━━━━━━━╯', '', content, '', footer].join('\n');
}

export function formatWhatsAppCommandContent(content, theme = {}, active = isCommandReplyFormattingActive()) {
  if (!active || theme.applyLiveFormatting === false || !content || typeof content !== 'object') return content;
  const botName = plainText(theme.botName, 32);
  const header = plainText(theme.messageHeader, 180) || (botName ? `🌀 ${botName}` : SON_HEADER);
  const footer = plainText(theme.messageFooter, 180) || TELEGRAM_FOOTER;
  if (!header && !footer) return content;
  const menuText = typeof content.text === 'string' ? content.text : typeof content.caption === 'string' ? content.caption : '';
  if (menuText.startsWith('🌀━━━━━━━━━━━━━━━━━━━🌀')) return content;
  const next = { ...content };
  for (const key of ['text', 'caption']) {
    if (typeof next[key] !== 'string' || !next[key].trim()) continue;
    const body = next[key].normalize('NFKC').trim();
    const parts = [];
    if (header && !body.startsWith(header)) parts.push(header, '');
    parts.push(body);
    if (footer && !body.endsWith(footer)) parts.push('', footer);
    next[key] = parts.join('\n');
  }
  return next;
}
