import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeveloper } from '../utils/permissions.js';

function unwrap(msg) {
  for (let i = 0; i < 6 && msg; i++) {
    const inner = msg.ephemeralMessage?.message || msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message || msg.documentWithCaptionMessage?.message;
    if (!inner) break;
    msg = inner;
  }
  return msg;
}
function body(msg) {
  const m = unwrap(msg);
  return m?.conversation || m?.extendedTextMessage?.text || m?.documentMessage?.caption || '';
}
export async function saveCodeCommand(sock, m, text, sender) {
  const input = String(text || '').trim();
  const review = input.match(/^\\.(?:عرض كود|اكواد|أكواد)(?:\\s+([a-zA-Z0-9-]+))?$/u);
  if (review) {
    const jid = m.key.remoteJid;
    const reply = text => sock.sendMessage(jid, { text }, { quoted: m });
    if (!isDeveloper(sender) || jid.endsWith('@g.us')) {
      await reply('🔒 مراجعة الأكواد متاحة للمطور في الخاص فقط.');
      return true;
    }
    const dir = path.resolve(process.env.CODE_REVIEW_DIR || 'data/code-review');
    try {
      const names = (await fs.readdir(dir)).filter(n => /^\\d{4}-[\\dTZ-]+-[a-f0-9]{8}\\.txt$/.test(n)).sort().reverse();
      if (input.startsWith('.عرض كود')) {
        const name = review[1] && names.find(n => n === review[1] + '.txt');
        if (!name) await reply('❌ اكتب .عرض كود ثم معرّف الملف من .اكواد');
        else {
          const code = await fs.readFile(path.join(dir, name), 'utf8');
          await sock.sendMessage(jid, { document: Buffer.from(code), mimetype: 'text/plain', fileName: name }, { quoted: m });
        }
      } else {
        await reply(names.length ? '📚 آخر الأكواد المحفوظة:\\n' + names.slice(0, 30).map(n => n.slice(0, -4)).join('\\n') + '\\n\\nلتحميل ملف: .عرض كود المعرّف' : '📭 لا توجد أكواد محفوظة.');
      }
    } catch (err) {
      if (err.code === 'ENOENT') await reply('📭 لا توجد أكواد محفوظة.');
      else { console.error('Code review:', err); await reply('⚠️ تعذر قراءة ملفات الأكواد.'); }
    }
    return true;
  }
  const match = input.match(/^\.حفظ\s+كود(?:\s+([\s\S]*))?$/u);
  if (!match) return false;
  const jid = m.key.remoteJid;
  const reply = text => sock.sendMessage(jid, { text }, { quoted: m });
  if (!isDeveloper(sender)) {
    await reply('⛔ الأمر متاح للمطور فقط.');
    return true;
  }
  const msg = unwrap(m.message);
  const context = msg?.extendedTextMessage?.contextInfo || msg?.documentMessage?.contextInfo;
  const code = match[1] || body(context?.quotedMessage);
  if (!code || !code.trim()) {
    await reply('📝 رد على رسالة الكود بالأمر .حفظ كود أو اكتب .حفظ كود ثم الكود في سطر جديد.');
    return true;
  }
  if (Buffer.byteLength(code, 'utf8') > 1024 * 1024) {
    await reply('⚠️ الحد الأقصى للكود 1 ميجابايت.');
    return true;
  }
  const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
  const dir = path.resolve(process.env.CODE_REVIEW_DIR || 'data/code-review');
  const name = id + '.txt';
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(path.join(dir, name), code, { flag: 'wx', mode: 0o600 });
    await reply('✅ تم حفظ الكود للمراجعة دون تشغيله.\n📄 الملف: ' + name);
  } catch (err) {
    console.error('Save code:', err);
    await reply('⚠️ تعذر حفظ الكود. راجع سجل الاستضافة.');
  }
  return true;
}
