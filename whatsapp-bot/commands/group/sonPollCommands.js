import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { jidNumber } from '../../utils/helpers.js';

export const SON_POLL_COMMANDS = [
  '.استطلاع', '.استطلاع جديد', '.تصويت', '.تصويت جديد', '.خيارات التصويت',
  '.إضافة خيار تصويت', '.حذف خيار تصويت', '.فتح التصويت', '.إغلاق التصويت',
  '.نتيجة التصويت', '.تفاصيل التصويت', '.تصويتاتي', '.استطلاعاتي', '.إنهاء استطلاع',
  '.تمديد استطلاع', '.إلغاء استطلاع', '.تصويت مجهول', '.تصويت علني',
  '.منع تغيير التصويت', '.السماح بتغيير التصويت', '.عدد الأصوات', '.نسبة التصويت',
  '.الفائز بالتصويت', '.أرشفة التصويت', '.حذف التصويت'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 300);
const commandOf = text => [...SON_POLL_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const split = value => String(value || '').split('|').map(clean);
const makeId = () => randomBytes(3).toString('hex').toUpperCase();
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const sameUser = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));
const countVotes = poll => poll.options.map(option => option.votes.length);
const totalVotes = poll => Object.keys(poll.votes || {}).length;
const pollBy = (polls, key) => polls.find(item => item.id.toLowerCase() === String(key || '').toLowerCase());
const ensureGroup = (db, jid) => {
  db.groups ||= {};
  db.groups[jid] ||= {};
  db.groups[jid].sonPolls = Array.isArray(db.groups[jid].sonPolls) ? db.groups[jid].sonPolls : [];
  return db.groups[jid].sonPolls;
};
async function canManage(sock, jid, sender, poll) {
  if (isDeveloper(sender) || sameUser(poll.createdBy, sender)) return true;
  try {
    const metadata = await sock.groupMetadata(jid);
    return (metadata.participants || []).some(member =>
      [member.id, member.lid, member.phoneNumber].filter(Boolean).some(id => sameUser(id, sender)) &&
      ['admin', 'superadmin'].includes(member.admin));
  } catch { return false; }
}
function formatResults(poll, percentages = false) {
  const counts = countVotes(poll), total = totalVotes(poll);
  return poll.options.map((option, index) => {
    const count = counts[index];
    const percent = total ? Math.round(count / total * 100) : 0;
    return (index + 1) + '. ' + option.label + ' — ' + count + ' صوت' + (percentages ? ' (' + percent + '%)' : '');
  }).join('\n');
}

export async function sonPollCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const text = clean(rawText);
  const command = commandOf(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  if (!jid.endsWith('@g.us')) { await send('🗳️ أوامر التصويت تعمل داخل مجموعات واتساب.'); return true; }
  const db = getDB();
  const polls = ensureGroup(db, jid);
  const persist = async body => { saveDB(db); await send(body); };
  const [key, second, third] = split(args);
  const poll = pollBy(polls, key);

  if (command === '.استطلاع' || command === '.تصويتاتي' || command === '.استطلاعاتي') {
    const visible = command === '.استطلاعاتي'
      ? polls.filter(item => sameUser(item.createdBy, sender))
      : command === '.تصويتاتي'
        ? polls.filter(item => Object.keys(item.votes || {}).some(user => sameUser(user, sender)))
        : polls.filter(item => ['open', 'closed'].includes(item.status));
    await send('🗳️ 『 ' + (command.slice(1)) + ' 』\n' +
      (visible.length ? visible.slice(-15).reverse().map(item =>
        '[' + item.id + '] ' + item.title + ' — ' + (item.status === 'open' ? 'مفتوح' : 'مغلق') +
        ' — ' + totalVotes(item) + ' صوت').join('\n') : 'لا توجد استطلاعات مطابقة.'));
    return true;
  }

  if (command === '.استطلاع جديد' || command === '.تصويت جديد') {
    const [title, ...options] = split(args);
    if (!title || options.length < 2 || options.some(option => !option)) {
      await send('الصيغة: ' + command + ' السؤال | الخيار الأول | الخيار الثاني | خيار إضافي');
      return true;
    }
    if (options.length > 10) { await send('⚠️ الحد الأقصى 10 خيارات للاستطلاع الواحد.'); return true; }
    const item = {
      id: makeId(), title, options: options.map(label => ({ label, votes: [] })),
      votes: {}, status: 'open', anonymous: false, allowChange: true,
      createdBy: sender, createdAt: Date.now(), endsAt: null, archivedAt: null
    };
    polls.push(item);
    await persist('✅ تم إنشاء التصويت «' + title + '». رقمه: ' + item.id +
      '\nللتصويت: .تصويت ' + item.id + ' | رقم الخيار');
    return true;
  }

  if (command === '.تصويت') {
    const [pollId, rawChoice] = split(args);
    const target = pollBy(polls, pollId);
    const choice = Number(String(rawChoice || '')
      .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
      .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))));
    if (!target || !Number.isInteger(choice) || choice < 1 || choice > target.options.length) {
      await send('الصيغة: .تصويت رقم_التصويت | رقم_الخيار');
      return true;
    }
    if (target.status !== 'open') { await send('🔒 التصويت مغلق أو ملغى.'); return true; }
    if (target.endsAt && target.endsAt <= Date.now()) {
      target.status = 'closed'; saveDB(db); await send('⌛ انتهى وقت التصويت.'); return true;
    }
    target.votes ||= {};
    const previousVoter = Object.keys(target.votes).find(user => sameUser(user, sender));
    const previous = previousVoter === undefined ? undefined : target.votes[previousVoter];
    if (previous !== undefined && !target.allowChange) { await send('⛔ تغيير التصويت غير مسموح في هذا الاستطلاع.'); return true; }
    if (previousVoter !== undefined) delete target.votes[previousVoter];
    if (previous !== undefined) target.options[previous].votes = target.options[previous].votes.filter(user => !sameUser(user, sender));
    target.votes[sender] = choice - 1;
    target.options[choice - 1].votes.push(sender);
    await persist('✅ تم تسجيل تصويتك في «' + target.title + '» على الخيار ' + choice + '.');
    return true;
  }

  if (command === '.خيارات التصويت' || command === '.نتيجة التصويت' || command === '.تفاصيل التصويت' ||
      command === '.عدد الأصوات' || command === '.نسبة التصويت' || command === '.الفائز بالتصويت') {
    if (!poll) { await send('اكتب رقم التصويت بعد الأمر. استخدم .استطلاع لعرض القائمة.'); return true; }
    if (command === '.خيارات التصويت') {
      await send('🗳️ ' + poll.title + '\n' + poll.options.map((item, index) => (index + 1) + '. ' + item.label).join('\n'));
      return true;
    }
    if (command === '.عدد الأصوات') { await send('🔢 إجمالي الأصوات في «' + poll.title + '»: ' + totalVotes(poll)); return true; }
    if (command === '.نسبة التصويت') { await send('📊 نسب التصويت في «' + poll.title + '»\n' + formatResults(poll, true)); return true; }
    if (command === '.الفائز بالتصويت') {
      const counts = countVotes(poll), max = Math.max(0, ...counts);
      const winners = poll.options.filter((item, index) => counts[index] === max && max > 0);
      await send(winners.length ? '🏆 الفائز: ' + winners.map(item => item.label).join('، ') + ' — ' + max + ' صوت' :
        'لا توجد أصوات كافية لتحديد فائز.');
      return true;
    }
    if (command === '.تفاصيل التصويت') {
      await send('🧾 『 تفاصيل التصويت 』\nالرقم: ' + poll.id + '\nالسؤال: ' + poll.title +
        '\nالحالة: ' + poll.status + '\nالخصوصية: ' + (poll.anonymous ? 'مجهول' : 'علني') +
        '\nتغيير التصويت: ' + (poll.allowChange ? 'مسموح' : 'ممنوع') +
        '\nالمنشئ: ' + mention(poll.createdBy) + '\nالأصوات: ' + totalVotes(poll) +
        (poll.endsAt ? '\nينتهي: ' + new Date(poll.endsAt).toLocaleString('ar-EG') : ''));
      return true;
    }
    await send('📊 『 نتيجة التصويت 』\n' + poll.title + '\n' + formatResults(poll));
    return true;
  }

  if (!poll) { await send('❌ لم يتم العثور على التصويت. استخدم .استطلاع لعرض القائمة.'); return true; }
  if (!await canManage(sock, jid, sender, poll)) { await send('⛔ هذا الإجراء متاح لمنشئ التصويت أو مشرفي المجموعة فقط.'); return true; }

  if (command === '.إضافة خيار تصويت') {
    if (!args) { await send('اكتب رقم التصويت | نص الخيار.'); return true; }
    const [pollId, option] = split(args);
    const target = pollBy(polls, pollId);
    if (!target || !option) { await send('الصيغة: .إضافة خيار تصويت رقم التصويت | نص الخيار'); return true; }
    if (target.status !== 'open' || target.options.length >= 10) { await send('⚠️ لا يمكن إضافة خيار لهذا التصويت.'); return true; }
    target.options.push({ label: option, votes: [] });
    await persist('✅ تمت إضافة الخيار «' + option + '».');
    return true;
  }

  if (command === '.حذف خيار تصويت') {
    const [pollId, rawIndex] = split(args);
    const target = pollBy(polls, pollId);
    const index = Number(rawIndex) - 1;
    if (!target || !Number.isInteger(index) || index < 0 || index >= target.options.length || target.options.length <= 2) {
      await send('الصيغة: .حذف خيار تصويت رقم التصويت | رقم الخيار (يجب أن يبقى خياران على الأقل).'); return true;
    }
    if (target.options[index].votes.length) { await send('⚠️ لا يمكن حذف خيار عليه أصوات.'); return true; }
    target.options.splice(index, 1);
    for (const [voter, selected] of Object.entries(target.votes)) if (selected > index) target.votes[voter] = selected - 1;
    await persist('🗑️ تم حذف الخيار.');
    return true;
  }

  if (command === '.فتح التصويت') { poll.status = 'open'; poll.endsAt = null; await persist('🔓 تم فتح التصويت «' + poll.title + '».'); return true; }
  if (command === '.إغلاق التصويت' || command === '.إنهاء استطلاع') { poll.status = 'closed'; await persist('🔒 تم إغلاق التصويت «' + poll.title + '».'); return true; }
  if (command === '.إلغاء استطلاع') { poll.status = 'cancelled'; await persist('🚫 تم إلغاء الاستطلاع.'); return true; }
  if (command === '.أرشفة التصويت') { poll.status = 'archived'; poll.archivedAt = Date.now(); await persist('📦 تمت أرشفة التصويت.'); return true; }
  if (command === '.تصويت مجهول') { poll.anonymous = true; await persist('🕶️ أصبح التصويت مجهول الهوية.'); return true; }
  if (command === '.تصويت علني') { poll.anonymous = false; await persist('👁️ أصبح التصويت علنيًا.'); return true; }
  if (command === '.منع تغيير التصويت') { poll.allowChange = false; await persist('🔐 تم منع تغيير الأصوات.'); return true; }
  if (command === '.السماح بتغيير التصويت') { poll.allowChange = true; await persist('🔓 أصبح تغيير الأصوات مسموحًا.'); return true; }
  if (command === '.تمديد استطلاع') {
    const hours = Number(second || args);
    if (!Number.isFinite(hours) || hours < 1 || hours > 720) { await send('اكتب عدد ساعات التمديد من 1 إلى 720 بعد رقم التصويت.'); return true; }
    poll.endsAt = Math.max(poll.endsAt || Date.now(), Date.now()) + hours * 3600000;
    poll.status = 'open';
    await persist('⏳ تم تمديد التصويت حتى ' + new Date(poll.endsAt).toLocaleString('ar-EG') + '.');
    return true;
  }
  if (command === '.حذف التصويت') {
    const index = polls.findIndex(item => item.id === poll.id);
    if (index >= 0) polls.splice(index, 1);
    await persist('🗑️ تم حذف التصويت نهائيًا.');
    return true;
  }
  return false;
}
