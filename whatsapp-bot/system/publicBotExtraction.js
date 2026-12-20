import { randomUUID } from 'node:crypto';

const activeScans = new Map();
const MAX_MESSAGES = 24;
const MAX_CHARS = 18000;
const SCAN_WINDOW_MS = 90_000;

function digits(value) {
  return String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}
function developerJid() {
  let number = digits(process.env.DEVELOPER_NUMBER || process.env.CONTACT_NUMBER);
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0')) number = '20' + number.slice(1);
  return number ? number + '@s.whatsapp.net' : '';
}
function safePublicText(value) {
  return String(value || '').slice(0, 2500).split('\n')
    .filter(line => !/(password|passphrase|token|secret|api.?key|session|cookie|كلمة\s*السر|رمز\s*الربط|مفتاح\s*سري|جلسة\s*خاصة)/i.test(line))
    .join('\n').trim();
}
function visibleMenuParts(message) {
  const found = [];
  const add = (kind, value) => {
    const clean = safePublicText(value);
    if (clean) found.push('[' + kind + '] ' + clean);
  };
  const walk = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 7) return;
    if (Array.isArray(value)) { for (const item of value.slice(0, 60)) walk(item, depth + 1); return; }
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string') {
        if (/^(text|title|description|footerText|contentText|buttonText|displayText|name)$/i.test(key)) add(key, child);
      } else if (child && typeof child === 'object' && !/paramsJson|buttonId|rowId|id|url|mediaKey|fileSha256|fileEncSha256/i.test(key)) {
        walk(child, depth + 1);
      }
    }
  };
  walk(message);
  return [...new Set(found)].slice(0, 80);
}
function commandLines(value) {
  return [...new Set((String(value || '').match(/(?:^|\s)(\.[\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+)?)/gu) || [])
    .map(item => item.trim()).filter(item => item.length > 1))].slice(0, 100);
}
function isProblem(value) {
  return /(error|failed|failure|exception|not found|invalid|unavailable|timeout|خطأ|فشل|تعذر|غير متاح|مشكلة|لا يمكن)/i.test(value);
}
export function isPublicBotExtractionActive(groupJid) {
  for (const scan of activeScans.values()) if (scan.groupJid === groupJid && !scan.finished) return true;
  return false;
}
async function finishScan(sock, key, reason = 'انتهت مهلة الفحص') {
  const scan = activeScans.get(key);
  if (!scan || scan.finished) return;
  scan.finished = true;
  clearTimeout(scan.timer);
  activeScans.delete(key);
  const developer = developerJid();
  const commands = [...new Set(scan.messages.flatMap(commandLines))];
  const report = [
    '🧾 تقرير فحص البوت والقوائم العامة',
    'المجموعة: ' + scan.group,
    'معرّف البوت المذكور: ' + scan.target,
    'النتيجة: ' + reason,
    '',
    'الأوامر التي ظهرت في الردود:',
    ...(commands.length ? commands.map(item => '• ' + item) : ['لم تظهر أوامر نصية قابلة للاستخراج.']),
    '',
    'النصوص والقوائم والأزرار العامة المرصودة:',
    ...(scan.messages.length ? scan.messages.map((item, index) => (index + 1) + ') ' + item) : ['لم يرد البوت خلال فترة الفحص.'])
  ].join('\n').slice(0, 15000);
  if (developer) {
    try { await sock.sendMessage(developer, { text: report }); }
    catch (error) { console.warn('Could not send extraction report to developer:', error?.message || error); }
  } else console.warn('Extraction report not sent: DEVELOPER_NUMBER/CONTACT_NUMBER is missing.');
  if (!scan.problems.length) {
    try { await sock.sendMessage(scan.groupJid, { text: '🧪 انتهى الفحص. لم تُرصد أخطاء واضحة في الردود العامة.' }); } catch {}
  }
}
export async function startPublicBotExtraction(sock, message, targetJid) {
  const groupJid = message?.key?.remoteJid;
  if (!groupJid?.endsWith('@g.us')) return { ok: false, error: 'يجب تشغيل الأمر داخل مجموعة.' };
  const targetNumber = digits(targetJid);
  if (!targetNumber && !String(targetJid).endsWith('@lid')) return { ok: false, error: 'تعذر تحديد هوية البوت من المنشن.' };
  if (isPublicBotExtractionActive(groupJid)) return { ok: false, error: 'يوجد فحص آخر جارٍ في هذه المجموعة بالفعل.' };
  const key = groupJid + ':' + (targetNumber || targetJid);
  const scan = { id: randomUUID(), groupJid, group: groupJid, target: targetJid, targetNumber, messages: [], problems: [], chars: 0, finished: false, timer: null };
  scan.timer = setTimeout(() => finishScan(sock, key).catch(error => console.warn('Extraction finish failed:', error?.message || error)), SCAN_WINDOW_MS);
  scan.timer.unref?.();
  activeScans.set(key, scan);
  await sock.sendMessage(groupJid, {
    text: '🔎 بدأ فحص القوائم والردود العامة للبوت المذكور. يمكنه عرض قائمته العامة وأزراره هنا خلال 90 ثانية.\n\nسيتم حفظ النصوص والعناوين الظاهرة فقط؛ لن تُنفذ أوامر عشوائية أو تغييرات إدارية، ولن يتم الوصول إلى الخاص أو الأسرار.'
  }, { quoted: message });
  return { ok: true };
}
export async function capturePublicBotExtractionMessage(sock, message, text, sender) {
  const groupJid = message?.key?.remoteJid;
  if (!groupJid?.endsWith('@g.us')) return false;
  const senderNumber = digits(sender);
  for (const [key, scan] of activeScans) {
    if (scan.groupJid !== groupJid || scan.finished) continue;
    const matches = scan.targetNumber ? senderNumber === scan.targetNumber : String(sender) === String(scan.target);
    if (!matches) continue;
    const safeText = safePublicText(text);
    const menu = visibleMenuParts(message?.message);
    const entry = [safeText, ...menu].filter(Boolean).join('\n').slice(0, 3000);
    if (entry && scan.messages.length < MAX_MESSAGES && scan.chars < MAX_CHARS) {
      const remaining = Math.max(0, MAX_CHARS - scan.chars);
      const bounded = entry.slice(0, Math.min(3000, remaining));
      scan.messages.push(bounded);
      scan.chars += bounded.length;
    }
    if (safeText && isProblem(safeText)) {
      const problem = '⚠️ مشكلة ظهرت في رد البوت المذكور: ' + safeText.slice(0, 400);
      if (scan.problems.length < 5) scan.problems.push(problem);
      try { await sock.sendMessage(groupJid, { text: problem }); } catch {}
    }
    return true;
  }
  return false;
}
