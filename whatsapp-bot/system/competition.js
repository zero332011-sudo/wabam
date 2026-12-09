import { getDB, getUser, saveDB } from '../database/db.js';

const categories = [
  { name: 'ثقافة عامة', questions: [
    ['ما أكبر كوكب في المجموعة الشمسية؟', ['المشتري','jupiter']],
    ['كم عدد قارات العالم؟', ['7','سبع','سبعة']],
    ['ما عاصمة اليابان؟', ['طوكيو','tokyo']]
  ]},
  { name: 'أنمي', questions: [
    ['من بطل Dragon Ball؟', ['غوكو','سون غوكو','goku']],
    ['ما اسم صاحب تقنية اللانهاية في Jujutsu Kaisen؟', ['غوجو','ساتورو غوجو','gojo']],
    ['ما اسم أخ نيزوكو؟', ['تانجيرو','tanjiro']]
  ]},
  { name: 'إسلامية', questions: [
    ['كم عدد أركان الإسلام؟', ['5','خمسة']],
    ['ما السورة التي تُسمى قلب القرآن؟', ['يس','سورة يس']],
    ['ما أول شهر في السنة الهجرية؟', ['محرم']]
  ]},
  { name: 'ألغاز', questions: [
    ['شيء له أسنان ولا يعض، ما هو؟', ['المشط']],
    ['ما الشيء الذي كلما أخذت منه كبر؟', ['الحفرة']],
    ['ما الذي يمشي بلا أرجل؟', ['الوقت','الساعة']]
  ]},
  { name: 'رياضيات', questions: [
    ['ما ناتج 12 × 8؟', ['96','ستة وتسعون']],
    ['ما نصف العدد 150؟', ['75','خمسة وسبعون']],
    ['كم يساوي 9 تربيع؟', ['81']]
  ]},
  { name: 'علوم', questions: [
    ['ما الغاز الذي تمتصه النباتات؟', ['ثاني اكسيد الكربون','ثاني أكسيد الكربون','co2']],
    ['ما الكوكب المعروف بالكوكب الأحمر؟', ['المريخ']],
    ['ما العضو الذي يضخ الدم؟', ['القلب']]
  ]},
  { name: 'جغرافيا', questions: [
    ['ما أكبر محيط في العالم؟', ['المحيط الهادئ','الهادئ']],
    ['في أي قارة تقع مصر؟', ['افريقيا','أفريقيا']],
    ['ما عاصمة السعودية؟', ['الرياض']]
  ]},
  { name: 'تاريخ', questions: [
    ['في أي عام بدأت الحرب العالمية الثانية؟', ['1939']],
    ['من بنى الأهرامات؟', ['المصريون القدماء','الفراعنة']],
    ['ما الحضارة التي اشتهرت بالكتابة المسمارية؟', ['السومرية','السومريون']]
  ]},
  { name: 'لغة عربية', questions: [
    ['ما جمع كلمة كتاب؟', ['كتب']],
    ['ما ضد كلمة شجاع؟', ['جبان']],
    ['ما نوع كلمة "يكتب"؟', ['فعل مضارع','مضارع']]
  ]},
  { name: 'صح أم خطأ', questions: [
    ['الشمس نجم. (اكتب صح أو خطأ)', ['صح','صحيح','true']],
    ['عدد أيام الأسبوع 8 أيام. (اكتب صح أو خطأ)', ['خطا','خطأ','غلط','false']],
    ['الماء يتكون من الهيدروجين والأكسجين. (اكتب صح أو خطأ)', ['صح','صحيح','true']]
  ]}
];

const active = new Map();
const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase('ar')
  .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
  .replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]/gu, '');

export async function competitionCommand(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid;
  if (!jid.endsWith('@g.us')) return false;
  const trimmed = String(text || '').trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.مسابقة' || cmd === '.مسابقه') {
    const selection = trimmed.split(/\s+/)[1];
    if (!selection) {
      await sock.sendMessage(jid, { text: [
        '🏆 ═══ مسابقات WABAM ═══',
        'اختار نوع المسابقة بإرسال الأمر ورقم النوع:',
        ...categories.map((category, index) => (index + 1) + '. ' + category.name),
        '',
        'مثال: .مسابقة 2',
        '⏱️ لكل سؤال 45 ثانية.',
        '🎁 الإجابة الصحيحة = 10 نقاط.'
      ].join('\\n') }, { quoted: m });
      return true;
    }
    const index = Number(selection);
    if (!Number.isInteger(index) || index < 1 || index > categories.length) {
      await sock.sendMessage(jid, { text: '⚠️ اختار رقمًا من 1 إلى 10.' }, { quoted: m });
      return true;
    }
    if (active.has(jid)) {
      await sock.sendMessage(jid, { text: '⏳ توجد مسابقة جارية بالفعل في المجموعة. استخدم .انهاء_مسابقة لإنهائها.' });
      return true;
    }
    const category = categories[index - 1];
    const question = category.questions[Math.floor(Math.random() * category.questions.length)];
    const round = { category: category.name, answer: question[1].map(normalize), displayAnswer: question[1][0], timer: null };
    active.set(jid, round);
    await sock.sendMessage(jid, { text: '🏆 تحدي ' + category.name + '\\n❓ ' + question[0] + '\\n✍️ اكتب: .اجابة إجابتك\\n⏱️ أمامكم 45 ثانية.' });
    round.timer = setTimeout(async () => {
      if (active.get(jid) !== round) return;
      active.delete(jid);
      await sock.sendMessage(jid, { text: '⏰ انتهى وقت السؤال. الإجابة الصحيحة: ' + round.displayAnswer });
    }, 45_000);
    return true;
  }

  if (cmd === '.اجابة') {
    const round = active.get(jid);
    if (!round) return false;
    const answer = normalize(trimmed.slice('.اجابة'.length));
    if (!answer) {
      await sock.sendMessage(jid, { text: '✍️ اكتب إجابتك بعد الأمر: .اجابة إجابتك' });
      return true;
    }
    if (!round.answer.includes(answer)) {
      await sock.sendMessage(jid, { text: '❌ إجابة غير صحيحة، حاول مرة أخرى.' });
      return true;
    }
    clearTimeout(round.timer);
    active.delete(jid);
    const db = getDB();
    const user = getUser(sender);
    user.wallet = Number(user.wallet || 0) + 10;
    db.competitionScores ||= {};
    db.competitionScores[jid] ||= {};
    db.competitionScores[jid][sender] = Number(db.competitionScores[jid][sender] || 0) + 10;
    saveDB(db);
    const scoreLines = Object.entries(db.competitionScores[jid]).sort((a,b)=>b[1]-a[1]).slice(0,5)
      .map(([id, score], i) => (i+1)+'. @'+id.split('@')[0]+' — '+score+' نقطة');
    await sock.sendMessage(jid, {
      text: '🏆 إجابة صحيحة يا @' + sender.split('@')[0] + '!\\n🎁 حصلت على 10 ج\\n📊 نقاط المسابقات:\\n' + scoreLines.join('\\n'),
      mentions: [sender, ...Object.keys(db.competitionScores[jid])]
    });
    return true;
  }

  if (cmd === '.انهاء_مسابقة') {
    const round = active.get(jid);
    if (!round) { await sock.sendMessage(jid, { text: 'ℹ️ لا توجد مسابقة نشطة.' }); return true; }
    const db = getDB();
    const isAdmin = (() => false)();
    if (!isAdmin) {
      // Keep cancellation restricted to the developer or group administrators.
      const { isDeveloper } = await import('../utils/permissions.js');
      let allowed = isDeveloper(sender);
      if (!allowed) {
        try { const meta = await sock.groupMetadata(jid); allowed = meta.participants.some(p => (p.id === sender || p.lid === sender) && ['admin','superadmin'].includes(p.admin)); } catch {}
      }
      if (!allowed) { await sock.sendMessage(jid, { text: '⛔ إنهاء المسابقة للمشرفين أو المطور فقط.' }); return true; }
    }
    clearTimeout(round.timer);
    active.delete(jid);
    await sock.sendMessage(jid, { text: '🛑 تم إنهاء المسابقة.' });
    return true;
  }
  return false;
}
