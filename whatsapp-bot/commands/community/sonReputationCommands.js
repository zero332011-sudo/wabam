import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { getMentioned } from '../../utils/helpers.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';

export const SON_REPUTATION_COMMANDS = [
  '.سمعتي', '.تقييم عضو', '.تقييمات العضو', '.تقييم المجموعة', '.تقييمات المجموعة',
  '.إضافة تقييم', '.تعديل تقييمي', '.حذف تقييمي', '.الرد على تقييم', '.الإبلاغ عن تقييم',
  '.مراجعة تقييم', '.تقييمات معلقة', '.اعتماد تقييم', '.رفض تقييم', '.متوسط التقييم',
  '.ترتيب التقييمات', '.أعلى التقييمات', '.أحدث التقييمات', '.ملخص التقييمات',
  '.تقرير السمعة', '.سجل السمعة', '.نقاط السمعة', '.مكافأة السمعة', '.سياسة التقييم', '.إعدادات التقييم'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 1000);
const split = value => String(value || '').split('|').map(clean);
const makeId = () => 'RAT-' + Date.now().toString(36).toUpperCase() + '-' + randomBytes(3).toString('hex').toUpperCase();
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.senderPn || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const numberOf = value => String(value || '').replace(/\D/g, '');
const average = rows => rows.length ? rows.reduce((sum, row) => sum + Number(row.score || 0), 0) / rows.length : 0;

export async function sonReputationCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_REPUTATION_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const groupScoped = jid.endsWith('@g.us');
  const scope = groupScoped ? jid : 'private';
  const db = getDB();
  db.sonReputationRatings ||= [];
  db.sonReputationSettings ||= { enabled: true, minScore: 1, maxScore: 5, moderation: true };
  db.sonReputationRewards ||= [];
  const rows = db.sonReputationRatings;
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const admin = isDeveloper(sender) || isOwner(sender) ||
    (groupScoped && await canUseDeveloperTools(sock, message, sender));
  const targetFrom = raw => {
    const mentioned = getMentioned(message)?.[0];
    if (mentioned) return mentioned;
    const digits = numberOf(raw);
    return digits.length >= 10 && digits.length <= 15 ? digits + '@s.whatsapp.net' : null;
  };
  const visible = item => item.status === 'approved' &&
    (item.scope === scope || item.target === sender || item.rater === sender);
  const received = target => rows.filter(item => item.target === target && item.status === 'approved');
  const listText = items => items.length ? items.slice(-20).reverse().map((item, index) =>
    (index + 1) + '. [' + item.id + '] ' + item.score + '/5 — ' + (item.note || 'بدون تعليق') +
    ' — ' + new Date(item.createdAt).toLocaleDateString('ar-EG')).join('\n') : 'لا توجد تقييمات مسجلة.';
  const save = async body => { saveDB(db); await send(body); };
  const find = id => rows.find(item => item.id.toLowerCase() === String(id || '').toLowerCase());

  if (command === '.سياسة التقييم') {
    await send('📜 سياسة تقييم SON BOT\n• التقييم من 1 إلى 5.\n• قيّم التجربة والسلوك باحترام ودون إساءة.\n• التقييمات الجديدة تنتظر المراجعة قبل الظهور العام.\n• يمنع تكرار التقييم أو استخدامه للمضايقة.');
    return true;
  }

  if (command === '.إعدادات التقييم') {
    if (args && !admin) { await send('⛔ تعديل إعدادات التقييم متاح للمطور أو مشرف المجموعة.'); return true; }
    if (!args) {
      const settings = db.sonReputationSettings;
      await send('⚙️ إعدادات التقييم\nالحالة: ' + (settings.enabled ? 'مفعّل' : 'متوقف') +
        '\nالحد الأدنى: ' + settings.minScore + '\nالحد الأقصى: ' + settings.maxScore +
        '\nمراجعة التقييمات: ' + (settings.moderation ? 'مفعّلة' : 'متوقفة') +
        '\nالتعديل: .إعدادات التقييم تشغيل|إيقاف|مراجعة');
      return true;
    }
    const value = args.toLowerCase();
    if (['تشغيل', 'تفعيل', 'on'].includes(value)) db.sonReputationSettings.enabled = true;
    else if (['إيقاف', 'تعطيل', 'off'].includes(value)) db.sonReputationSettings.enabled = false;
    else if (['مراجعة', 'moderation'].includes(value)) db.sonReputationSettings.moderation = !db.sonReputationSettings.moderation;
    else { await send('استخدم: .إعدادات التقييم تشغيل أو إيقاف أو مراجعة'); return true; }
    await save('✅ تم تحديث إعدادات التقييم.');
    return true;
  }

  if (command === '.مكافأة السمعة') {
    if (!admin) { await send('⛔ منح مكافآت السمعة متاح للمطور أو مشرف المجموعة.'); return true; }
    const [targetText, reason] = split(args);
    const target = targetFrom(targetText);
    if (!target || !reason) {
      await send('استخدم: .مكافأة السمعة @العضو|سبب المكافأة');
      return true;
    }
    const reward = { id: 'REP-' + makeId(), scope, target, awardedBy: sender, reason, createdAt: Date.now() };
    db.sonReputationRewards.push(reward);
    if (db.sonReputationRewards.length > 2000) db.sonReputationRewards.splice(0, db.sonReputationRewards.length - 2000);
    await save('🏅 تم منح مكافأة سمعة للعضو. المعرّف: ' + reward.id);
    return true;
  }

  if (command === '.إضافة تقييم') {
    const [targetText, scoreText, note] = split(args);
    const target = targetFrom(targetText);
    const score = Number(scoreText);
    const settings = db.sonReputationSettings;
    if (!settings.enabled) { await send('⏸️ نظام التقييم متوقف مؤقتًا.'); return true; }
    if (!target || target === sender || !Number.isInteger(score) || score < settings.minScore || score > settings.maxScore) {
      await send('استخدم: ' + command + ' @العضو|تقييم من 1 إلى 5|تعليق مختصر'); return true;
    }
    if (rows.some(item => item.scope === scope && item.rater === sender && item.target === target && ['pending', 'approved'].includes(item.status))) {
      await send('لديك تقييم سابق لهذا العضو. استخدم .تعديل تقييمي RAT-ID لتعديله بعد معرفة رقمه من .سجل السمعة.'); return true;
    }
    const item = { id: makeId(), scope, rater: sender, target, score, note: note || '',
      status: settings.moderation ? 'pending' : 'approved', createdAt: Date.now(), updatedAt: Date.now(), reports: [] };
    rows.push(item);
    await save(settings.moderation
      ? '📝 تم استلام تقييمك وإرساله للمراجعة. المعرّف: ' + item.id
      : '⭐ تم نشر تقييمك بنجاح. المعرّف: ' + item.id);
    return true;
  }

  if (command === '.تعديل تقييمي') {
    const [id, scoreText, note] = split(args);
    const item = find(id);
    const score = Number(scoreText);
    if (!item || item.rater !== sender || !Number.isInteger(score) || score < 1 || score > 5) {
      await send('استخدم: .تعديل تقييمي RAT-ID|تقييم من 1 إلى 5|تعليق جديد'); return true;
    }
    item.score = score; item.note = note || ''; item.status = db.sonReputationSettings.moderation ? 'pending' : 'approved'; item.updatedAt = Date.now();
    await save('✏️ تم تحديث تقييمك وإرساله للمراجعة.');
    return true;
  }

  if (command === '.حذف تقييمي') {
    const item = find(args);
    if (!item || (item.rater !== sender && !admin)) { await send('❌ التقييم غير موجود أو لا تملك صلاحية حذفه.'); return true; }
    db.sonReputationRatings = rows.filter(value => value.id !== item.id);
    await save('🗑️ تم حذف التقييم.');
    return true;
  }

  if (command === '.الرد على تقييم') {
    const [id, reply] = split(args);
    const item = find(id);
    if (!item || (item.target !== sender && !admin) || !reply) {
      await send('استخدم: .الرد على تقييم RAT-ID|ردك على التقييم'); return true;
    }
    item.response = reply; item.responseAt = Date.now();
    await save('💬 تم حفظ ردك على التقييم.');
    return true;
  }

  if (command === '.الإبلاغ عن تقييم') {
    const [id, reason] = split(args);
    const item = find(id);
    if (!item || !reason) { await send('استخدم: .الإبلاغ عن تقييم RAT-ID|سبب البلاغ'); return true; }
    item.reports ||= []; item.reports.push({ by: sender, reason, at: Date.now() });
    await save('🚩 تم تسجيل البلاغ وإرساله للمراجعة.');
    return true;
  }

  if (command === '.تقييمات معلقة') {
    if (!admin) { await send('⛔ عرض التقييمات المعلقة متاح للمطور أو مشرف المجموعة.'); return true; }
    const pending = rows.filter(item => item.status === 'pending' && (item.scope === scope || isDeveloper(sender) || isOwner(sender)));
    await send('🕒 التقييمات المعلقة\n' + (pending.length ? pending.slice(-20).reverse().map(item =>
      '[' + item.id + '] ' + item.target + ' — ' + item.score + '/5').join('\n') : 'لا توجد تقييمات معلقة.'));
    return true;
  }

  if (command === '.مراجعة تقييم' || command === '.اعتماد تقييم' || command === '.رفض تقييم') {
    const item = find(args.split('|')[0]);
    if (!item) { await send('استخدم: ' + command + ' RAT-ID'); return true; }
    if (!admin) { await send('⛔ مراجعة التقييمات متاحة للمطور أو مشرف المجموعة.'); return true; }
    if (command === '.مراجعة تقييم') {
      await send('🧾 مراجعة التقييم\nالمعرّف: ' + item.id + '\nالمقيّم: ' + item.rater + '\nالعضو: ' + item.target +
        '\nالدرجة: ' + item.score + '/5\nالتعليق: ' + (item.note || 'بدون تعليق') + '\nالحالة: ' + item.status +
        '\nالبلاغات: ' + (item.reports || []).length);
      return true;
    }
    item.status = command === '.اعتماد تقييم' ? 'approved' : 'rejected';
    item.reviewedBy = sender; item.reviewedAt = Date.now();
    await save(command === '.اعتماد تقييم' ? '✅ تم اعتماد التقييم.' : '⛔ تم رفض التقييم.');
    return true;
  }

  if (command === '.تقييم المجموعة' || command === '.تقييمات المجموعة') {
    if (!groupScoped) { await send('👥 هذا الأمر يعمل داخل مجموعة واتساب.'); return true; }
    const items = rows.filter(item => item.scope === scope && item.status === 'approved');
    if (command === '.تقييم المجموعة') {
      await send('⭐ متوسط تقييم المجموعة: ' + average(items).toFixed(2) + '/5\nعدد التقييمات: ' + items.length);
    } else await send('⭐ تقييمات المجموعة\n' + listText(items));
    return true;
  }

  if (command === '.سمعتي' || command === '.نقاط السمعة' || command === '.تقييمات العضو' || command === '.تقييم عضو') {
    const target = (command === '.تقييم عضو' || command === '.تقييمات العضو') && args ? targetFrom(args) : sender;
    if (command === '.تقييم عضو' && !target) { await send('استخدم: .تقييم عضو @العضو'); return true; }
    const items = received(target);
    if (command === '.تقييمات العضو') await send('⭐ تقييمات العضو\\n' + listText(items));
    else {
      const rewards = db.sonReputationRewards.filter(item => item.target === target && item.scope === scope);
      await send('🏅 السمعة\\nالعضو: ' + target + '\\nمتوسط التقييم: ' + average(items).toFixed(2) + '/5\\nعدد التقييمات: ' + items.length +
        '\\nنقاط السمعة: ' + Math.round(average(items) * 20) +
        '\\nمكافآت السمعة: ' + rewards.length +
        (rewards.length ? '\\nآخر مكافأة: ' + rewards.at(-1).reason : ''));
    }
    return true;
  }

  if (command === '.متوسط التقييم') {
    const items = rows.filter(visible);
    await send('⭐ متوسط التقييم: ' + average(items).toFixed(2) + '/5 من ' + items.length + ' تقييم.');
    return true;
  }

  if (command === '.ترتيب التقييمات' || command === '.أعلى التقييمات') {
    const totals = new Map();
    for (const item of rows.filter(visible)) {
      const entry = totals.get(item.target) || { target: item.target, scores: [] };
      entry.scores.push(item.score); totals.set(item.target, entry);
    }
    const ranking = [...totals.values()].map(item => ({ target: item.target, avg: average(item.scores), count: item.scores.length }))
      .sort((a, b) => b.avg - a.avg || b.count - a.count).slice(0, 10);
    await send('🏆 ترتيب التقييمات\n' + (ranking.length ? ranking.map((item, index) =>
      (index + 1) + '. ' + item.target + ' — ' + item.avg.toFixed(2) + '/5 (' + item.count + ')').join('\n') : 'لا توجد تقييمات معتمدة.'));
    return true;
  }

  if (command === '.أحدث التقييمات') {
    await send('🆕 أحدث التقييمات\n' + listText(rows.filter(visible).sort((a, b) => b.createdAt - a.createdAt)));
    return true;
  }

  if (command === '.ملخص التقييمات' || command === '.تقرير السمعة') {
    const all = rows.filter(item => item.scope === scope);
    const approved = all.filter(item => item.status === 'approved');
    const pending = all.filter(item => item.status === 'pending');
    await send('📊 ' + command.slice(1) + '\nالإجمالي: ' + all.length + '\nالمعتمد: ' + approved.length +
      '\nالمعلق: ' + pending.length + '\nالمرفوض: ' + all.filter(item => item.status === 'rejected').length +
      '\nمتوسط المعتمد: ' + average(approved).toFixed(2) + '/5');
    return true;
  }

  if (command === '.سجل السمعة') {
    const own = rows.filter(item => item.rater === sender || item.target === sender);
    await send('📜 سجل السمعة\n' + (own.length ? own.slice(-20).reverse().map(item =>
      '[' + item.id + '] ' + (item.rater === sender ? 'قيّمت ' + item.target : 'تقييم وارد') +
      ' — ' + item.score + '/5 — ' + item.status).join('\n') : 'لا توجد عمليات سمعة مسجلة.'));
    return true;
  }

  return false;
}
