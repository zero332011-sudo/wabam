import { getDB, getUser, saveDB } from '../../database/db.js';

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
  const trimmed = String(text || '').trim();
  if (!jid.endsWith('@g.us')) {
    const groupOnly = /^\.(?:مسابقة|فعالية|فعالية أسرع إجابة|فعالية تفكيك|اشتراك|انسحاب|اشتراك مسابقة|انسحاب مسابقة|نتائج المسابقات|ترتيب اللاعبين|سجل ألعابي|جولة جديدة|تخطي السؤال|تشكيل فريق|الفائزون|تحديات|تحدي|تحدي صديق|قبول تحدي|رفض تحدي|تحدياتي|إنهاء تحدي|نتيجة تحدي|تحدي يومي|تحدي أسبوعي|تقدم التحدي|مكافأة التحدي|ترتيب المسابقة|جوائز المسابقة|سجل المسابقات|تحديات المجموعة|مشاركة النتيجة)(?:\s|$)/;
    if (groupOnly.test(trimmed)) {
      await sock.sendMessage(jid, { text: '👥 المسابقات والتحديات تعمل داخل المجموعات فقط. أضف البوت لمجموعة واستخدم الأمر هناك.' }, { quoted: m });
      return true;
    }
    return false;
  }
  const cmd = trimmed.split(/\s+/)[0];
  const db = getDB();
  db.competitionParticipants ||= {};
  db.competitionHistory ||= [];
  db.challengeStats ||= {};
  db.challengeClaims ||= {};
  const scores = db.competitionScores?.[jid] || {};
  const ranked = Object.entries(scores).sort((a,b)=>Number(b[1])-Number(a[1]));
  const participantList = db.competitionParticipants[jid] ||= [];
  db.friendChallenges ||= [];
  if (trimmed === '.اشتراك') return competitionCommand(sock, m, '.اشتراك مسابقة');
  if (trimmed === '.انسحاب') return competitionCommand(sock, m, '.انسحاب مسابقة');
  if (trimmed === '.ترتيب اللاعبين') return competitionCommand(sock, m, '.نتائج المسابقات');
  if (trimmed === '.فعالية') return competitionCommand(sock, m, '.مسابقة');

  if (trimmed === '.سجل ألعابي') {
    const history = db.competitionHistory.filter(row => row.winner === sender).slice(-20).reverse();
    const score = Number(scores[sender] || 0);
    await sock.sendMessage(jid, { text: '🎮 سجل ألعابي\nالنقاط: ' + score +
      '\nالجولات الفائزة: ' + history.length + '\n' +
      (history.length ? history.map((row, index) => (index + 1) + '. ' + row.category + ' — ' + new Date(row.at).toLocaleDateString('ar-EG')).join('\n') : 'لم تسجل لك جولات فائزة بعد.') }, { quoted: m });
    return true;
  }

  if (trimmed === '.تشكيل فريق') {
    const players = [...new Set(participantList)];
    if (players.length < 2) { await sock.sendMessage(jid, { text: '👥 يلزم اشتراك لاعبين على الأقل. استخدم .اشتراك أولًا.' }, { quoted: m }); return true; }
    const shuffled = players.slice().sort(() => Math.random() - 0.5);
    const teams = [[], []];
    shuffled.forEach((player, index) => teams[index % 2].push(player));
    await sock.sendMessage(jid, { text: '⚽ تشكيل الفرق\nالفريق الأول:\n' + teams[0].map((id, index) => (index + 1) + '. @' + id.split('@')[0]).join('\n') +
      '\n\nالفريق الثاني:\n' + teams[1].map((id, index) => (index + 1) + '. @' + id.split('@')[0]).join('\n'),
      mentions: players }, { quoted: m });
    return true;
  }

  if (trimmed === '.جولة جديدة') {
    const previous = active.get(jid);
    if (!previous) { await sock.sendMessage(jid, { text: 'لا توجد جولة سابقة. ابدأ باستخدام .مسابقة أو .فعالية.' }, { quoted: m }); return true; }
    clearTimeout(previous.timer);
    active.delete(jid);
    const category = categories.find(row => row.name === previous.category) || categories[0];
    const question = category.questions[Math.floor(Math.random() * category.questions.length)];
    const round = { category: category.name, answer: question[1].map(normalize), displayAnswer: question[1][0], timer: null };
    active.set(jid, round);
    await sock.sendMessage(jid, { text: '🔄 جولة جديدة — ' + category.name + '\n❓ ' + question[0] + '\nاكتب: .اجابة إجابتك\n⏱️ 45 ثانية.' }, { quoted: m });
    round.timer = setTimeout(async () => {
      if (active.get(jid) !== round) return;
      active.delete(jid);
      await sock.sendMessage(jid, { text: '⏰ انتهى وقت الجولة. الإجابة: ' + round.displayAnswer });
    }, 45_000);
    return true;
  }

  if (trimmed === '.تخطي السؤال') {
    const round = active.get(jid);
    if (!round) { await sock.sendMessage(jid, { text: 'لا يوجد سؤال نشط لتخطيه.' }, { quoted: m }); return true; }
    const { isDeveloper } = await import('../../utils/permissions.js');
    let allowed = isDeveloper(sender);
    try { const meta = await sock.groupMetadata(jid); allowed ||= meta.participants.some(p => (p.id === sender || p.lid === sender) && ['admin','superadmin'].includes(p.admin)); } catch {}
    if (!allowed) { await sock.sendMessage(jid, { text: '⛔ تخطي السؤال متاح لمشرفي المجموعة فقط.' }, { quoted: m }); return true; }
    clearTimeout(round.timer);
    active.delete(jid);
    await sock.sendMessage(jid, { text: '⏭️ تم تخطي السؤال. الإجابة كانت: ' + round.displayAnswer }, { quoted: m });
    return true;
  }

  if (trimmed === '.فعالية أسرع إجابة' || trimmed.startsWith('.فعالية أسرع إجابة ')) {
    if (active.has(jid)) { await sock.sendMessage(jid, { text: 'توجد جولة نشطة بالفعل. استخدم .جولة جديدة بعد انتهائها.' }, { quoted: m }); return true; }
    const category = categories[Math.floor(Math.random() * categories.length)];
    const question = category.questions[Math.floor(Math.random() * category.questions.length)];
    const round = { category: 'أسرع إجابة', answer: question[1].map(normalize), displayAnswer: question[1][0], timer: null };
    active.set(jid, round);
    await sock.sendMessage(jid, { text: '⚡ فعالية أسرع إجابة\n❓ ' + question[0] + '\nاكتب: .اجابة إجابتك\n⏱️ أمامكم 45 ثانية.' }, { quoted: m });
    round.timer = setTimeout(async () => { if (active.get(jid) !== round) return; active.delete(jid); await sock.sendMessage(jid, { text: '⏰ انتهى الوقت. الإجابة: ' + round.displayAnswer }); }, 45_000);
    return true;
  }

  if (trimmed === '.فعالية تفكيك' || trimmed.startsWith('.فعالية تفكيك ')) {
    if (active.has(jid)) { await sock.sendMessage(jid, { text: 'توجد جولة نشطة بالفعل. استخدم .جولة جديدة بعد انتهائها.' }, { quoted: m }); return true; }
    const words = ['مدرسة', 'مكتبة', 'حاسوب', 'مغامرة', 'بطولة', 'معلومة', 'تحديات'];
    const answer = words[Math.floor(Math.random() * words.length)];
    const round = { category: 'تفكيك الكلمات', answer: [normalize(answer)], displayAnswer: answer, timer: null };
    active.set(jid, round);
    await sock.sendMessage(jid, { text: '🧩 فعالية تفكيك الكلمات\nرتّب الحروف: ' + answer.split('').reverse().join('') + '\nاكتب: .اجابة إجابتك\n⏱️ أمامكم 45 ثانية.' }, { quoted: m });
    round.timer = setTimeout(async () => { if (active.get(jid) !== round) return; active.delete(jid); await sock.sendMessage(jid, { text: '⏰ انتهى الوقت. الكلمة: ' + round.displayAnswer }); }, 45_000);
    return true;
  }

  if(trimmed==='.تحدي'){
    await sock.sendMessage(jid,{text:'🎯 تحديات SON BOT\n• .تحدي صديق مع منشن لاعب لإرسال تحدٍ.\n• .تحدياتي لعرض طلباتك.\n• .قبول تحدي رقم أو .رفض تحدي رقم.\n• .نتيجة تحدي رقم لعرض الحالة.\n• .إنهاء تحدي رقم لإلغاء التحدي.'},{quoted:m});return true;
  }
  if(trimmed.startsWith('.تحدي صديق')){
    const context=m.message?.extendedTextMessage?.contextInfo||{};
    const target=(context.mentionedJid||context.mentionedJids||[]).find(id=>id!==sender);
    if(!target){await sock.sendMessage(jid,{text:'اعمل منشن للاعب بعد الأمر: .تحدي صديق @اللاعب'},{quoted:m});return true;}
    const id='C'+Date.now().toString(36).toUpperCase();
    const question=categories[Math.floor(Math.random()*categories.length)].questions[Math.floor(Math.random()*3)];
    db.friendChallenges.push({id,from:sender,to:target,group:jid,status:'pending',question:question[0],answer:question[1],createdAt:Date.now()});
    saveDB(db);await sock.sendMessage(jid,{text:'🤝 تم إرسال تحدٍ إلى @'+target.split('@')[0]+'\nرقم التحدي: '+id+'\nعلى اللاعب استخدام .قبول تحدي '+id+' أو .رفض تحدي '+id,mentions:[target]},{quoted:m});return true;
  }
  if(trimmed==='.تحديات'){
    await sock.sendMessage(jid,{text:'🎯 التحديات المتاحة في SON BOT\n• .تحدي يومي — 3 إجابات صحيحة.\n• .تحدي أسبوعي — 10 إجابات صحيحة.\n• .تحدي صديق مع منشن لاعب لإرسال تحدٍ.\n• .تحدياتي لعرض طلبات التحدي المرسلة والمستلمة.'},{quoted:m});return true;
  }
  if(trimmed==='.تحدياتي'){
    const rows=db.friendChallenges.filter(x=>x.group===jid&&(x.from===sender||x.to===sender)&&x.status==='pending').slice(-10);
    await sock.sendMessage(jid,{text:'📋 تحدياتي\n'+(rows.length?rows.map(x=>x.id+' — '+(x.from===sender?'أرسلته إلى':'مرسل من')+' @'+(x.from===sender?x.to:x.from).split('@')[0]).join('\n'):'لا توجد تحديات معلقة.'),mentions:rows.flatMap(x=>[x.from,x.to])},{quoted:m});return true;
  }
  if(['.قبول تحدي','.رفض تحدي','.إنهاء تحدي','.نتيجة تحدي'].includes(trimmed)){
    await sock.sendMessage(jid,{text:'اكتب رقم التحدي بعد الأمر، مثال: '+trimmed+' C1AB2\nلمعرفة أرقام تحدياتك: .تحدياتي'},{quoted:m});return true;
  }
  if(trimmed.startsWith('.قبول تحدي ')||trimmed.startsWith('.رفض تحدي ')||trimmed.startsWith('.إنهاء تحدي ')||trimmed.startsWith('.نتيجة تحدي ')){
    const prefix=trimmed.startsWith('.قبول تحدي ')?'.قبول تحدي ':trimmed.startsWith('.رفض تحدي ')?'.رفض تحدي ':trimmed.startsWith('.إنهاء تحدي ')?'.إنهاء تحدي ':'.نتيجة تحدي ';
    const id=trimmed.slice(prefix.length).trim(),challenge=db.friendChallenges.find(x=>x.id===id&&x.group===jid);
    if(!challenge){await sock.sendMessage(jid,{text:'لم أجد تحديًا بهذا الرقم.'},{quoted:m});return true;}
    if(prefix==='.نتيجة تحدي '){await sock.sendMessage(jid,{text:'🎯 حالة التحدي '+id+': '+(challenge.status==='pending'?'بانتظار الرد':challenge.status==='accepted'?'مقبول — التحدي جارٍ':challenge.status==='declined'?'مرفوض':'منتهٍ')+'\nالسؤال: '+challenge.question},{quoted:m});return true;}
    if(prefix==='.قبول تحدي '){
      if(challenge.to!==sender||challenge.status!=='pending'){await sock.sendMessage(jid,{text:'هذا التحدي ليس موجهًا لك أو لم يعد معلقًا.'},{quoted:m});return true;}
      challenge.status='accepted';challenge.acceptedAt=Date.now();saveDB(db);
      if(active.has(jid)){await sock.sendMessage(jid,{text:'توجد جولة أخرى نشطة. أنهها أولًا ثم ابدأ التحدي.'},{quoted:m});challenge.status='pending';saveDB(db);return true;}
      const round={category:'تحدي صديق',answer:challenge.answer.map(normalize),displayAnswer:challenge.answer[0],timer:null,challengeId:id,allowedPlayers:[challenge.from,challenge.to]};
      active.set(jid,round);
      round.timer=setTimeout(async()=>{if(active.get(jid)!==round)return;active.delete(jid);challenge.status='expired';challenge.closedAt=Date.now();saveDB(getDB());await sock.sendMessage(jid,{text:'⏰ انتهى وقت تحدي '+id+'. الإجابة: '+round.displayAnswer});},60_000);
      await sock.sendMessage(jid,{text:'✅ قبلت التحدي '+id+'. السؤال: '+challenge.question+'\nأمامكما 60 ثانية. أجب باستخدام .اجابة إجابتك.'},{quoted:m});return true;
    }
    if(prefix==='.رفض تحدي '){
      if(challenge.to!==sender||challenge.status!=='pending'){await sock.sendMessage(jid,{text:'لا يمكنك رفض هذا التحدي.'},{quoted:m});return true;}
      challenge.status='declined';challenge.closedAt=Date.now();saveDB(db);await sock.sendMessage(jid,{text:'تم رفض التحدي '+id+'.'},{quoted:m});return true;
    }
    if(challenge.from!==sender&&challenge.to!==sender){await sock.sendMessage(jid,{text:'فقط طرفا التحدي يمكنهما إنهاؤه.'},{quoted:m});return true;}
    if(!['pending','accepted'].includes(challenge.status)){await sock.sendMessage(jid,{text:'هذا التحدي انتهى بالفعل ولا يمكن تغييره.'},{quoted:m});return true;}
    if(active.get(jid)?.challengeId===id){clearTimeout(active.get(jid).timer);active.delete(jid);}challenge.status='cancelled';challenge.closedAt=Date.now();saveDB(db);await sock.sendMessage(jid,{text:'تم إنهاء التحدي '+id+'.'},{quoted:m});return true;
  }
  if(trimmed==='.المسابقات'||trimmed==='.قوانين المسابقة'){
    const lines=trimmed==='.المسابقات'?['🏆 مسابقات SON BOT',...categories.map((x,i)=>(i+1)+'. '+x.name),'اكتب .مسابقة رقم لبدء جولة.']:['📜 قوانين المسابقة','• الإجابة الصحيحة تمنح 10 نقاط و10 ج.','• لكل سؤال 45 ثانية.','• لا يجوز إرسال إجابات آلية أو إزعاج المشاركين.','• للمشرف إنهاء الجولة باستخدام .انهاء مسابقة.'];
    await sock.sendMessage(jid,{text:lines.join('\n')},{quoted:m});return true;
  }
  if(trimmed==='.اشتراك مسابقة'){
    if(participantList.includes(sender)){await sock.sendMessage(jid,{text:'أنت مشترك بالفعل في مسابقات هذه المجموعة.'},{quoted:m});return true;}
    participantList.push(sender);saveDB(db);await sock.sendMessage(jid,{text:'✅ تم تسجيل اشتراكك في مسابقات المجموعة.'},{quoted:m});return true;
  }
  if(trimmed==='.انسحاب مسابقة'){
    db.competitionParticipants[jid]=participantList.filter(id=>id!==sender);saveDB(db);
    await sock.sendMessage(jid,{text:'تم تحديث قائمة المشاركين. إذا كانت هناك جولة نشطة، فلن يؤثر الانسحاب على نتيجتها.'},{quoted:m});return true;
  }
  if(['.نتائج المسابقات','.الفائزون','.ترتيب المسابقة','.مشاركة النتيجة','.إحصائيات التحديات'].includes(trimmed)){
    const rows=ranked.slice(0,10).map(([id,score],i)=>(i+1)+'. @'+id.split('@')[0]+' — '+score+' نقطة');
    const title=trimmed==='.الفائزون'?'🏅 الفائزون':trimmed==='.إحصائيات التحديات'?'📊 إحصائيات التحديات':'🏆 نتائج مسابقات المجموعة';
    await sock.sendMessage(jid,{text:title+'\n'+(rows.length?rows.join('\n'):'لا توجد نتائج مسجلة بعد.')+'\n👥 المشتركون: '+participantList.length,mentions:ranked.slice(0,10).map(([id])=>id)},{quoted:m});return true;
  }
  if(trimmed==='.جوائز المسابقة'){
    await sock.sendMessage(jid,{text:'🎁 جوائز SON BOT الافتراضية\n🥇 المركز الأول: 500 ج + 100 XP\n🥈 المركز الثاني: 250 ج + 50 XP\n🥉 المركز الثالث: 100 ج + 25 XP\nالمكافآت تُصرف وفق لوحة النتائج عند اعتماد المسابقة.'},{quoted:m});return true;
  }
  if(trimmed==='.سجل المسابقات'){
    const rows=db.competitionHistory.filter(x=>x.group===jid).slice(-15).reverse();
    await sock.sendMessage(jid,{text:'📜 سجل المسابقات\n'+(rows.length?rows.map(x=>'• '+x.category+' — '+x.winner.split('@')[0]+' — '+new Date(x.at).toLocaleDateString('ar-EG')).join('\n'):'لا توجد جولات مكتملة مسجلة.')},{quoted:m});return true;
  }
  if(trimmed==='.تحديات المجموعة'){
    await sock.sendMessage(jid,{text:'👥 المشاركون في مسابقات المجموعة\n'+(participantList.length?participantList.map((id,i)=>(i+1)+'. @'+id.split('@')[0]).join('\n'):'لا يوجد مشتركون بعد.'),mentions:participantList},{quoted:m});return true;
  }
  if(trimmed==='.تحدي يومي'||trimmed==='.تحدي أسبوعي'||trimmed==='.تحديات'||trimmed==='.تقدم التحدي'||trimmed==='.مكافأة التحدي'){
    const period=trimmed==='.تحدي أسبوعي'?'weekly':'daily';
    const key=period==='weekly'?new Date().toISOString().slice(0,7)+'-W'+Math.ceil(new Date().getUTCDate()/7):new Date().toISOString().slice(0,10);
    const stats=db.challengeStats[jid]?.[sender]||{daily:{},weekly:{}};
    const progress=Number(stats[period]?.[key]||0),target=period==='weekly'?10:3,reward=period==='weekly'?500:100;
    if(trimmed==='.مكافأة التحدي'){
      db.challengeClaims[sender]||={};
      const claimKey=jid+':'+key+':'+period;
      if(db.challengeClaims[sender][claimKey]){await sock.sendMessage(jid,{text:'استلمت مكافأة هذا التحدي بالفعل.'},{quoted:m});return true;}
      if(progress<target){await sock.sendMessage(jid,{text:'لم تكمل التحدي بعد: '+progress+'/'+target+' إجابة صحيحة.'},{quoted:m});return true;}
      const user=getUser(sender);user.wallet=Number(user.wallet||0)+reward;user.xp=Number(user.xp||0)+(period==='weekly'?50:10);db.challengeClaims[sender][claimKey]=Date.now();saveDB(db);
      await sock.sendMessage(jid,{text:'🎁 استلمت '+reward+' ج و'+(period==='weekly'?50:10)+' XP.'},{quoted:m});return true;
    }
    await sock.sendMessage(jid,{text:'🎯 التحدي '+(period==='weekly'?'الأسبوعي':'اليومي')+'\nالتقدم: '+progress+'/'+target+' إجابات صحيحة\nالمكافأة: '+reward+' ج\nابدأ من .مسابقة ثم أجب بشكل صحيح.'},{quoted:m});return true;
  }


  if (cmd === '.مسابقة' || cmd === '.مسابقه') {
    const selection = trimmed.split(/\s+/)[1];
    if (!selection) {
      await sock.sendMessage(jid, { text: [
        '🏆 ═══ مسابقات SON BOT ═══',
        'اختار نوع المسابقة بإرسال الأمر ورقم النوع:',
        ...categories.map((category, index) => (index + 1) + '. ' + category.name),
        '',
        'مثال: .مسابقة 2',
        '⏱️ لكل سؤال 45 ثانية.',
        '🎁 الإجابة الصحيحة = 10 نقاط.'
      ].join('\n') }, { quoted: m });
      return true;
    }
    const index = Number(selection);
    if (!Number.isInteger(index) || index < 1 || index > categories.length) {
      await sock.sendMessage(jid, { text: '⚠️ اختار رقمًا من 1 إلى 10.' }, { quoted: m });
      return true;
    }
    if (active.has(jid)) {
      await sock.sendMessage(jid, { text: '⏳ توجد مسابقة جارية بالفعل في المجموعة. استخدم .انهاء مسابقة لإنهائها.' });
      return true;
    }
    const category = categories[index - 1];
    const question = category.questions[Math.floor(Math.random() * category.questions.length)];
    const round = { category: category.name, answer: question[1].map(normalize), displayAnswer: question[1][0], timer: null };
    active.set(jid, round);
    await sock.sendMessage(jid, { text: '🏆 تحدي ' + category.name + '\n❓ ' + question[0] + '\n✍️ اكتب: .اجابة إجابتك\n⏱️ أمامكم 45 ثانية.' });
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
    if(round.allowedPlayers&&!round.allowedPlayers.includes(sender)){await sock.sendMessage(jid,{text:'هذا التحدي مخصص للطرفين المدعوين فقط.'});return true;}
    const answer = normalize(trimmed.slice('.اجابة'.length));
    if (!answer) {
      await sock.sendMessage(jid, { text: '✍️ اكتب إجابتك بعد الأمر: .اجابة إجابتك' });
      return true;
    }
    if (!round.answer.includes(answer)) {
      await sock.sendMessage(jid, { text: '❌ إجابة غير صحيحة، حاول مرة أخرى.' });
      return true;
    }
    const db = getDB();
    clearTimeout(round.timer);
    active.delete(jid);
    if(round.challengeId){
      const challenge=(db.friendChallenges||[]).find(x=>x.id===round.challengeId);
      if(challenge){challenge.status='completed';challenge.winner=sender;challenge.closedAt=Date.now();}
    }
    const user = getUser(sender);
    user.wallet = Number(user.wallet || 0) + 10;
    db.competitionScores ||= {};
    db.competitionScores[jid] ||= {};
    db.competitionScores[jid][sender] = Number(db.competitionScores[jid][sender] || 0) + 10;
    db.challengeStats[jid] ||= {};
    db.challengeStats[jid][sender] ||= { daily:{}, weekly:{} };
    const challengeStats=db.challengeStats[jid][sender], now=new Date();
    const dayKey=now.toISOString().slice(0,10), weekKey=now.toISOString().slice(0,7)+'-W'+Math.ceil(now.getUTCDate()/7);
    challengeStats.daily[dayKey]=Number(challengeStats.daily[dayKey]||0)+1;
    challengeStats.weekly[weekKey]=Number(challengeStats.weekly[weekKey]||0)+1;
    db.competitionHistory.push({group:jid,category:round.category,winner:sender,at:Date.now()});
    if(db.competitionHistory.length>500)db.competitionHistory=db.competitionHistory.slice(-500);
    saveDB(db);
    const scoreLines = Object.entries(db.competitionScores[jid]).sort((a,b)=>b[1]-a[1]).slice(0,5)
      .map(([id, score], i) => (i+1)+'. @'+id.split('@')[0]+' — '+score+' نقطة');
    await sock.sendMessage(jid, {
      text: '🏆 إجابة صحيحة يا @' + sender.split('@')[0] + '!\n🎁 حصلت على 10 ج\n📊 نقاط المسابقات:\n' + scoreLines.join('\n'),
      mentions: [sender, ...Object.keys(db.competitionScores[jid])]
    });
    return true;
  }

  if (cmd === '.انهاء_مسابقة' || trimmed === '.انهاء مسابقة') {
    const round = active.get(jid);
    if (!round) { await sock.sendMessage(jid, { text: 'ℹ️ لا توجد مسابقة نشطة.' }); return true; }
    const { isDeveloper } = await import('../../utils/permissions.js');
    let allowed = isDeveloper(sender);
    if (!allowed) {
      try { const meta = await sock.groupMetadata(jid); allowed = meta.participants.some(p => (p.id === sender || p.lid === sender) && ['admin','superadmin'].includes(p.admin)); } catch {}
    }
    if (!allowed) { await sock.sendMessage(jid, { text: '⛔ إنهاء المسابقة للمشرفين أو المطور فقط.' }); return true; }
    clearTimeout(round.timer);
    active.delete(jid);
    await sock.sendMessage(jid, { text: '🛑 تم إنهاء المسابقة.' });
    return true;
  }
  return false;
}
