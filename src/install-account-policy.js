export const DAILY_WHATSAPP_LINK_LIMIT = 3;

export function cairoDayKey(value = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return fields.year + '-' + fields.month + '-' + fields.day;
}

export function getDailyLinkUsage(account, value = Date.now()) {
  const day = cairoDayKey(value);
  const saved = account?.whatsappDailyUsage;
  const used = saved?.day === day ? Math.max(0, Math.min(DAILY_WHATSAPP_LINK_LIMIT, Number(saved.count) || 0)) : 0;
  return { day, limit: DAILY_WHATSAPP_LINK_LIMIT, used, remaining: DAILY_WHATSAPP_LINK_LIMIT - used };
}

export function recordSuccessfulWhatsAppLink(account, number, value = Date.now()) {
  if (!account || typeof account !== 'object') throw new TypeError('A SON account is required.');
  const normalized = String(number || '').replace(/[^0-9]/g, '');
  if (!/^[0-9]{7,15}$/.test(normalized)) throw new TypeError('A valid international WhatsApp number is required.');
  account.whatsappNumbers = Array.isArray(account.whatsappNumbers) ? account.whatsappNumbers : [];
  if (account.whatsappNumbers.includes(normalized)) return getDailyLinkUsage(account, value);
  const usage = getDailyLinkUsage(account, value);
  if (usage.remaining <= 0) throw new Error('Daily WhatsApp linking limit reached.');
  account.whatsappNumbers.push(normalized);
  account.whatsappDailyUsage = { day: usage.day, count: usage.used + 1 };
  return getDailyLinkUsage(account, value);
}
