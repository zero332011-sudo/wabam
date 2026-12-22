import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const commandReplyContext = new AsyncLocalStorage();
const TELEGRAM_BORDER = '╭━━━━━━━━━━━━━━━━━━━━━━╮';
const TELEGRAM_FOOTER = '🐉═══════ كرات التنين ═══════🐉';
const DRAGON_BALL_HEADER = '🐉═══════ DRAGON BALL • SON BOT ═══════🐉';

function resolveThemePaths(rootOrShared) {
  const base = path.resolve(rootOrShared || process.env.WABAM_DATA_DIR || './data');
  const isSharedDirectory = path.basename(base) === 'shared';
  const sharedDir = isSharedDirectory ? base : path.join(base, 'shared');
  const dataRoot = isSharedDirectory ? path.dirname(base) : base;
  return [path.join(sharedDir, 'bot-theme.json'), path.join(dataRoot, 'games', 'bot-theme.json')];
}

/** Read the shared theme first, retaining read-only compatibility with the old games/ location. */
export function readBotMessageTheme(rootOrShared) {
  for (const file of resolveThemePaths(rootOrShared)) {
    try {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {}
  }
  return {};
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
  const customName = botName && botName !== 'SON Bot' ? `🌀 ${botName}` : '';
  const header = configuredHeader || (applyLiveFormatting ? customName : '') || '        🌀 SON Bot';
  const configuredFooter = applyLiveFormatting ? plainText(theme.messageFooter, 180) : '';
  const footer = configuredFooter || TELEGRAM_FOOTER;
  return [TELEGRAM_BORDER, header, '╰━━━━━━━━━━━━━━━━━━━━━━╯', '', content, '', footer].join('\n');
}

export function formatWhatsAppCommandContent(content, theme = {}, active = isCommandReplyFormattingActive()) {
  if (!active || theme.applyLiveFormatting === false || !content || typeof content !== 'object') return content;
  const botName = plainText(theme.botName, 32);
  const header = plainText(theme.messageHeader, 180) || (botName ? `🐉 ${botName}` : DRAGON_BALL_HEADER);
  const footer = plainText(theme.messageFooter, 180) || TELEGRAM_FOOTER;
  if (!header && !footer) return content;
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
