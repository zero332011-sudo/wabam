import { getDB, getUser, saveDB } from '../../database/db.js';
import { isDeveloper, isOwner } from '../../utils/permissions.js';
import { getMentioned } from '../../utils/helpers.js';
import { canUseDeveloperTools } from '../../utils/groupAdmin.js';

export const SON_ENTERTAINMENT_COMMANDS = [
  '.نكتة', '.اقتباس', '.معلومة', '.لو خيروك', '.جوائز الفعاليات', '.تسليم جائزة',
  '.قائمة الفائزين', '.إحصائيات الترفيه', '.أفضل مشارك', '.نتائج الفعاليات', '.ترتيب الفعاليات'
];

const jokes = [
  'مرة كتاب رياضيات زعل… قالوا له مالك؟ قال: عندي مشاكل كتير.',
  'الكمبيوتر دخل امتحان… خرج يقول: الأسئلة كلها خارج نطاق المعالجة.',
  'واحد اشترى ساعة ذكية… بقت تذكّره إنه متأخر حتى وهو نايم.',
  'ليه القلم مبسوط؟ لأنه أخيرًا لقى نقطة يتكلم عندها.'
];
const quotes = [
  'الاستمرار بخطوات صغيرة يصنع فرقًا كبيرًا مع الوقت.',
  'التعلّم لا يتوقف عند الوصول إلى إجابة؛ يبدأ منه سؤال أفضل.',
  'العمل المنظم يوفر وقتًا أكثر مما تتوقع.',
  'النجاح نتيجة محاولات تتعلم منها، وليس محاولة واحدة مثالية.'
];
const facts = [
  'الأخطبوط لديه ثلاثة قلوب.',
  'ضوء الشمس يستغرق نحو 8 دقائق و20 ثانية ليصل إلى الأرض.',
  'العسل المخزّن بطريقة مناسبة يمكن أن يبقى صالحًا لفترات طويلة جدًا.',
  'اللغة العربية تضم 28 حرفًا في أبجديتها الأساسية.'
];
const choices = [
  'تتعلم لغة جديدة أم تتعلم آلة موسيقية؟',
  'تسافر إلى مكان تاريخي أم تستكشف متحفًا علميًا؟',
  'تقرأ كتابًا ورقيًا أم تستمع إلى كتاب صوتي؟',
  'تعمل ضمن فريق صغير أم تنفذ مشروعًا فرديًا؟'
];
const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 900);
const digits = value => String(value || '').replace(/\D/g, '');
const senderOf = m => {
  const key = m.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.senderPn || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const pick = list => list[Math.floor(Math.random() * list.length)];

export async function sonEntertainmentCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_ENTERTAINMENT_COMMANDS.find(value => text === value || text.startsWith(value + ' '));
  if (!command) return false;
  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const group = jid.endsWith('@g.us');
  const args = clean(text.slice(command.length));
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });

  if (command === '.نكتة') { await send('😄 ' + pick(jokes)); return true; }
  if (command === '.اقتباس') { await send('💬 ' + pick(quotes)); return true; }
  if (command === '.معلومة') { await send('💡 ' + pick(facts)); return true; }
  if (command === '.لو خيروك') { await send('🤔 لو خيروك: ' + pick(choices)); return true; }

  const db = getDB();
  db.sonEventAwards ||= [];
  if (command === '.جوائز الفعاليات') {
    const total = db.sonEventAwards.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    await send('🏆 جوائز الفعاليات\nإجمالي الجوائز المسجلة: ' + db.sonEventAwards.length +
      '\nإجمالي المبالغ الموزعة: ' + total.toLocaleString('en-US') +
      '\nلمنح جائزة: .تسليم جائزة @العضو|المبلغ|سبب الجائزة');
    return true;
  }

  if (command === '.تسليم جائزة') {
    const admin = isDeveloper(sender) || isOwner(sender) || (group && await canUseDeveloperTools(sock, message, sender));
    if (!admin) { await send('⛔ تسليم الجوائز متاح للمطور أو مشرف المجموعة فقط.'); return true; }
    const [targetText, amountText, reason] = args.split('|').map(clean);
    const mentioned = getMentioned(message)?.[0];
    const targetNumber = digits(targetText);
    const target = mentioned || (targetNumber.length >= 10 && targetNumber.length <= 15 ? targetNumber + '@s.whatsapp.net' : null);
    const amount = Number(amountText);
    if (!target || target === sender || !Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000000) {
      await send('استخدم: .تسليم جائزة @العضو|المبلغ|سبب الجائزة'); return true;
    }
    const user = getUser(target);
    user.wallet = Number(user.wallet || 0) + amount;
    user.transactions ||= [];
    user.transactions.push({ kind: 'جائزة فعالية', amount, note: reason || 'جائزة من إدارة المجموعة', at: Date.now() });
    if (user.transactions.length > 200) user.transactions = user.transactions.slice(-200);
    const award = { id: 'AWD-' + Date.now().toString(36).toUpperCase(), target, by: sender, amount, reason: reason || '', scope: group ? jid : 'global', at: Date.now() };
    db.sonEventAwards.push(award);
    if (db.sonEventAwards.length > 500) db.sonEventAwards.splice(0, db.sonEventAwards.length - 500);
    saveDB(db);
    await send('🏅 تم تسليم جائزة بقيمة ' + amount.toLocaleString('en-US') + ' إلى @' + target.split('@')[0] +
      (reason ? '\nالسبب: ' + reason : '') + '\nالمعرّف: ' + award.id);
    return true;
  }

  const awards = db.sonEventAwards.slice().sort((a, b) => b.at - a.at);
  const leaderboard = () => {
    const totals = new Map();
    for (const item of awards) {
      const row = totals.get(item.target) || { target: item.target, count: 0, amount: 0 };
      row.count += 1; row.amount += Number(item.amount || 0); totals.set(item.target, row);
    }
    return [...totals.values()].sort((a, b) => b.amount - a.amount || b.count - a.count);
  };
  const formatAwards = items => items.length ? items.slice(0, 15).map((item, index) =>
    (index + 1) + '. @' + item.target.split('@')[0] + ' — ' + Number(item.amount).toLocaleString('en-US') +
    ' — ' + (item.reason || 'جائزة فعالية')).join('\n') : 'لا توجد جوائز مسجلة بعد.';

  if (command === '.قائمة الفائزين' || command === '.نتائج الفعاليات') {
    await send((command === '.قائمة الفائزين' ? '🏆 قائمة الفائزين' : '📋 نتائج الفعاليات') + '\n' + formatAwards(awards));
    return true;
  }
  if (command === '.أفضل مشارك') {
    const best = leaderboard()[0];
    await send(best ? '🥇 أفضل مشارك: @' + best.target.split('@')[0] + '\nالجوائز: ' + best.count +
      '\nإجمالي المكافآت: ' + best.amount.toLocaleString('en-US') : 'لا توجد مشاركات أو جوائز مسجلة بعد.');
    return true;
  }
  if (command === '.ترتيب الفعاليات') {
    const ranking = leaderboard();
    await send('📈 ترتيب المشاركين في الفعاليات\n' + (ranking.length ? ranking.slice(0, 10).map((item, index) =>
      (index + 1) + '. @' + item.target.split('@')[0] + ' — ' + item.amount.toLocaleString('en-US') +
      ' (' + item.count + ' جوائز)').join('\n') : 'لا توجد نتائج بعد.'));
    return true;
  }
  if (command === '.إحصائيات الترفيه') {
    const total = awards.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    await send('📊 إحصائيات الترفيه والفعاليات\nعدد الجوائز: ' + awards.length +
      '\nعدد الفائزين: ' + leaderboard().length + '\nإجمالي المكافآت: ' + total.toLocaleString('en-US'));
    return true;
  }
  return false;
}
