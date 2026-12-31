import { getDB, getUser, saveDB } from '../../database/db.js';

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;

const JOBS = [
  { id: 'office', name: 'موظف مكتبي', level: 1, salary: 900, xp: 12, tasks: ['ترتيب الملفات الافتراضية', 'مراجعة سجل المواعيد', 'تحديث بيانات المكتب'] },
  { id: 'accountant', name: 'محاسب', level: 3, salary: 1450, xp: 18, tasks: ['مراجعة فاتورة افتراضية', 'مطابقة سجل المصروفات', 'إعداد ملخص الميزانية'] },
  { id: 'engineer', name: 'مهندس', level: 5, salary: 2100, xp: 25, tasks: ['مراجعة مخطط مشروع', 'حل مشكلة تصميم افتراضية', 'تسليم مرحلة المشروع'] },
  { id: 'doctor', name: 'طبيب افتراضي', level: 6, salary: 2300, xp: 27, tasks: ['مراجعة ملف حالة خيالية', 'تنظيم جدول العيادة', 'إكمال تدريب المحاكاة'] },
  { id: 'cook', name: 'طباخ', level: 1, salary: 850, xp: 11, tasks: ['تجهيز طلب مطعم افتراضي', 'ترتيب قائمة الطعام', 'مراجعة مخزون المطبخ'] },
  { id: 'restaurant', name: 'عامل مطعم', level: 1, salary: 780, xp: 10, tasks: ['تجهيز طاولة افتراضية', 'تسجيل طلب عميل خيالي', 'تنظيم منطقة العمل'] },
  { id: 'mechanic', name: 'ميكانيكي', level: 3, salary: 1500, xp: 18, tasks: ['فحص مركبة افتراضية', 'تجهيز قائمة قطع', 'إكمال محاكاة الصيانة'] },
  { id: 'driver', name: 'سائق توصيل', level: 1, salary: 820, xp: 12, tasks: ['تسليم طلب افتراضي', 'تحديد مسار توصيل', 'تأكيد استلام الطلب'] },
  { id: 'sales', name: 'مندوب مبيعات', level: 2, salary: 1100, xp: 15, tasks: ['عرض منتج افتراضي', 'تسجيل طلب عميل', 'مراجعة تقرير المبيعات'] },
  { id: 'farmer', name: 'مزارع', level: 1, salary: 800, xp: 12, tasks: ['زراعة محصول افتراضي', 'ري المحاصيل', 'جمع محصول جاهز'] },
  { id: 'merchant', name: 'تاجر', level: 4, salary: 1750, xp: 20, tasks: ['مراجعة أسعار السوق', 'تجهيز صفقة افتراضية', 'تحديث سجل البضائع'] },
  { id: 'shop-manager', name: 'مدير متجر', level: 5, salary: 2200, xp: 24, tasks: ['مراجعة مخزون المتجر', 'تنظيم طلبات العملاء', 'إعداد تقرير المتجر'] },
  { id: 'company-manager', name: 'مدير شركة', level: 8, salary: 3200, xp: 32, tasks: ['مراجعة خطة الشركة', 'توزيع مهام افتراضية', 'اعتماد تقرير الأداء'] },
  { id: 'factory', name: 'عامل مصنع', level: 2, salary: 1050, xp: 14, tasks: ['فحص خط إنتاج افتراضي', 'تسجيل كمية الإنتاج', 'مراجعة جودة منتج'] },
  { id: 'designer', name: 'مصمم', level: 3, salary: 1450, xp: 18, tasks: ['اختيار قالب تصميم', 'تنفيذ تعديل افتراضي', 'تسليم نموذج التصميم'] },
  { id: 'programmer', name: 'مبرمج', level: 5, salary: 2250, xp: 26, tasks: ['مراجعة جزء من كود تدريبي', 'حل تمرين برمجي', 'اختبار ميزة افتراضية'] },
  { id: 'maintenance', name: 'فني صيانة', level: 2, salary: 1150, xp: 15, tasks: ['فحص جهاز افتراضي', 'تحديد سبب عطل خيالي', 'إكمال مهمة صيانة'] },
  { id: 'reception', name: 'موظف استقبال', level: 1, salary: 820, xp: 11, tasks: ['تنظيم جدول الزيارات', 'تسجيل طلب افتراضي', 'تحديث بيانات الاستقبال'] },
  { id: 'warehouse', name: 'أمين مخزن', level: 2, salary: 1080, xp: 14, tasks: ['جرد صنف افتراضي', 'ترتيب سجل المخزون', 'تأكيد استلام شحنة خيالية'] },
  { id: 'security', name: 'حارس منشأة افتراضية', level: 2, salary: 1000, xp: 13, tasks: ['مراجعة سجل الدخول الافتراضي', 'إكمال جولة محاكاة', 'تحديث تقرير الوردية'] }
];

const normalize = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
const money = value => Number(value || 0).toLocaleString('en-US') + ' ج';
const jobByName = value => {
  const key = normalize(value);
  return JOBS.find(job => normalize(job.name) === key || normalize(job.id) === key);
};
const today = () => new Date().toISOString().slice(0, 10);
const getJob = user => user.jobProfile && typeof user.jobProfile === 'object' ? user.jobProfile : null;

function taskFor(job, profile) {
  const index = Number(profile.taskIndex || 0) % job.tasks.length;
  return { title: job.tasks[index], steps: 2 + (index % 2), reward: Math.round(job.salary / 12), xp: job.xp, index };
}

function statusLine(profile) {
  return profile ? '💼 الوظيفة: ' + profile.name + '\n⭐ الخبرة المهنية: ' + Number(profile.xp || 0) + '\n📈 المستوى الوظيفي: ' + Number(profile.level || 1) : 'لا توجد وظيفة حالية. استخدم .وظائف لعرض الفرص.';
}

export async function jobsCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.senderPn || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = String(rawText || '').trim().replace(/\s+/g, ' ');
  const splitAt = (prefix) => text.slice(prefix.length).trim();
  const db = getDB();
  const user = getUser(sender);
  let profile = getJob(user);

  if (text === '.وظائف') {
    const lines = ['💼 『 وظائف SON BOT الافتراضية 』', 'هذه وظائف داخل اللعبة وليست وظائف أو رواتب حقيقية.', ''];
    for (const job of JOBS) lines.push('• ' + job.name + ' — المستوى ' + job.level + ' — راتب أسبوعي ' + money(job.salary));
    lines.push('', 'للتفاصيل: .وظيفة اسم الوظيفة', 'للتقديم: .تقديم وظيفة اسم الوظيفة');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }

  if (text.startsWith('.وظيفة ')) {
    const job = jobByName(splitAt('.وظيفة'));
    if (!job) {
      await sock.sendMessage(jid, { text: 'لم أجد الوظيفة. استخدم .وظائف لعرض القائمة.' }, { quoted: message });
      return true;
    }
    await sock.sendMessage(jid, { text: '💼 ' + job.name + '\n🎓 المستوى المطلوب: ' + job.level + '\n💰 الراتب الأسبوعي الافتراضي: ' + money(job.salary) + '\n⭐ خبرة المهمة: ' + job.xp + '\n📋 المهام: ' + job.tasks.join('، ') + '\n\nللتقديم: .تقديم وظيفة ' + job.name }, { quoted: message });
    return true;
  }

  if (text.startsWith('.تقديم وظيفة ')) {
    const job = jobByName(splitAt('.تقديم وظيفة'));
    if (!job) {
      await sock.sendMessage(jid, { text: 'اسم الوظيفة غير صحيح. استخدم .وظائف.' }, { quoted: message });
      return true;
    }
    if (profile) {
      await sock.sendMessage(jid, { text: 'لديك وظيفة بالفعل: ' + profile.name + '. استخدم .ترك الوظيفة قبل التقديم لوظيفة أخرى.' }, { quoted: message });
      return true;
    }
    const rank = Math.max(1, Number(user.rank || 1));
    if (rank < job.level) {
      await sock.sendMessage(jid, { text: 'لم يتم قبول الطلب بعد. تحتاج رتبة ' + job.level + '، ورتبتك الحالية ' + rank + '.' }, { quoted: message });
      return true;
    }
    user.jobApplication = { jobId: job.id, createdAt: Date.now(), status: 'accepted' };
    user.jobProfile = { jobId: job.id, name: job.name, salary: job.salary, xp: 0, level: 1, taskIndex: 0, taskProgress: 0, completedTasks: 0, hiredAt: Date.now(), nextSalaryAt: Date.now() + WEEK, trainingDays: 0, attendanceDays: [] };
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم قبول طلبك وتعيينك في وظيفة ' + job.name + '.\n📋 ابدأ من .مهام العمل\n💰 أول راتب افتراضي بعد 7 أيام.\n' + statusLine(user.jobProfile) }, { quoted: message });
    return true;
  }

  if(text.startsWith('.مقابلة عمل ')){
    const job=jobByName(splitAt('.مقابلة عمل'));
    if(!job){await sock.sendMessage(jid,{text:'اسم الوظيفة غير صحيح. استخدم .وظائف.'},{quoted:message});return true;}
    if(profile){await sock.sendMessage(jid,{text:'لديك وظيفة حالية بالفعل. استخدم .تغيير الوظيفة لمعرفة الخطوات.'},{quoted:message});return true;}
    if(Number(user.rank||1)<job.level){await sock.sendMessage(jid,{text:'تحتاج رتبة '+job.level+' قبل دخول مقابلة '+job.name+'.'},{quoted:message});return true;}
    user.jobInterview={jobId:job.id,question:'ما أول خطوة قبل تنفيذ مهمة العمل؟',options:['مراجعة المتطلبات','تجاهل التعليمات','إنهاء المهمة دون فحص'],correct:1,expiresAt:Date.now()+5*60*1000,passed:false};
    saveDB(db);
    await sock.sendMessage(jid,{text:'🧑‍💼 مقابلة عمل: '+job.name+'\nالسؤال: '+user.jobInterview.question+'\n1. '+user.jobInterview.options[0]+'\n2. '+user.jobInterview.options[1]+'\n3. '+user.jobInterview.options[2]+'\nأرسل رقم الإجابة خلال 5 دقائق.'},{quoted:message});return true;
  }
  if(/^[1-3]$/.test(text)&&user.jobInterview){
    const interview=user.jobInterview;
    if(Date.now()>Number(interview.expiresAt||0)){delete user.jobInterview;saveDB(db);await sock.sendMessage(jid,{text:'انتهت مهلة المقابلة. ابدأ من .مقابلة عمل اسم الوظيفة.'},{quoted:message});return true;}
    if(Number(text)!==Number(interview.correct)){delete user.jobInterview;saveDB(db);await sock.sendMessage(jid,{text:'لم تجتز المقابلة هذه المرة. يمكنك المحاولة لاحقًا.'},{quoted:message});return true;}
    interview.passed=true;interview.passedAt=Date.now();saveDB(db);
    await sock.sendMessage(jid,{text:'✅ إجابة صحيحة! اجتزت المقابلة. اكتب .قبول وظيفة لتأكيد التعيين أو .رفض وظيفة للإلغاء.'},{quoted:message});return true;
  }
  if(text==='.قبول وظيفة'){
    const interview=user.jobInterview,job=interview&&JOBS.find(item=>item.id===interview.jobId);
    if(!interview||!interview.passed||!job||Date.now()>Number(interview.expiresAt||0)){await sock.sendMessage(jid,{text:'لا يوجد عرض وظيفة جاهز للقبول. ابدأ من .مقابلة عمل اسم الوظيفة.'},{quoted:message});return true;}
    if(profile){delete user.jobInterview;saveDB(db);await sock.sendMessage(jid,{text:'لديك وظيفة حالية بالفعل.'},{quoted:message});return true;}
    user.jobApplication={jobId:job.id,createdAt:Date.now(),status:'accepted',interviewPassed:true};
    user.jobProfile={jobId:job.id,name:job.name,salary:job.salary,xp:0,level:1,taskIndex:0,taskProgress:0,completedTasks:0,hiredAt:Date.now(),nextSalaryAt:Date.now()+WEEK,trainingDays:0,attendanceDays:[]};
    delete user.jobInterview;saveDB(db);
    await sock.sendMessage(jid,{text:'🎉 تم تعيينك في '+job.name+'.\nابدأ مهامك باستخدام .مهام العمل. أول راتب افتراضي بعد 7 أيام.'},{quoted:message});return true;
  }
  if(text==='.تغيير الوظيفة'){
    await sock.sendMessage(jid,{text:profile?'للتغيير بأمان: استخدم .ترك الوظيفة أولًا، ثم .وظائف واختر وظيفة جديدة وأكمل .مقابلة عمل.':'ليس لديك وظيفة حالية. استخدم .وظائف للتقديم.'},{quoted:message});return true;
  }

  if (text === '.إلغاء التقديم') {
    if (profile) {
      await sock.sendMessage(jid, { text: 'لديك وظيفة حالية بالفعل. استخدم .ترك الوظيفة لإنهائها.' }, { quoted: message });
      return true;
    }
    if (!user.jobInterview && !user.jobApplication) {
      await sock.sendMessage(jid, { text: 'لا يوجد طلب تقديم أو مقابلة معلقة لإلغائها.' }, { quoted: message });
      return true;
    }
    delete user.jobInterview;
    delete user.jobApplication;
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم إلغاء طلب التقديم أو المقابلة المعلقة.' }, { quoted: message });
    return true;
  }

  if (text === '.ساعات العمل') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية. استخدم .وظائف.' }, { quoted: message });
      return true;
    }
    const elapsedHours = Math.max(0, Math.floor((Date.now() - Number(profile.hiredAt || Date.now())) / 3600000));
    await sock.sendMessage(jid, {
      text: '⏱️ 『 سجل ساعات العمل الافتراضي 』\n💼 الوظيفة: ' + profile.name +
        '\n⌛ مدة الالتحاق: ' + elapsedHours + ' ساعة' +
        '\n📋 المهام المكتملة: ' + Number(profile.completedTasks || 0) +
        '\n🎓 أيام التدريب: ' + Number(profile.trainingDays || 0)
    }, { quoted: message });
    return true;
  }

  if (text === '.طلب إجازة' || text === '.إجازة') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية لتسجيل إجازة لها.' }, { quoted: message });
      return true;
    }
    const now = Date.now();
    if (text === '.طلب إجازة') {
      if (Number(profile.leaveUntil || 0) > now) {
        await sock.sendMessage(jid, { text: 'لديك إجازة سارية حتى ' + new Date(profile.leaveUntil).toLocaleString('ar-EG') + '.' }, { quoted: message });
        return true;
      }
      profile.leaveUntil = now + 24 * 60 * 60 * 1000;
      profile.leaveHistory ||= [];
      profile.leaveHistory.push({ startedAt: now, until: profile.leaveUntil });
      if (profile.leaveHistory.length > 30) profile.leaveHistory = profile.leaveHistory.slice(-30);
      saveDB(db);
      await sock.sendMessage(jid, { text: '🏖️ تمت الموافقة على إجازة افتراضية لمدة 24 ساعة. يتوقف احتساب التقدم الوظيفي خلالها.' }, { quoted: message });
      return true;
    }
    const remaining = Number(profile.leaveUntil || 0) - now;
    await sock.sendMessage(jid, {
      text: remaining > 0
        ? '🏖️ إجازتك سارية حتى ' + new Date(profile.leaveUntil).toLocaleString('ar-EG') + '.'
        : 'لا توجد إجازة سارية. استخدم .طلب إجازة للحصول على إجازة افتراضية لمدة 24 ساعة.'
    }, { quoted: message });
    return true;
  }

  if (text === '.سجل الرواتب') {
    const history = Array.isArray(profile?.salaryHistory) ? profile.salaryHistory.slice(-20).reverse() : [];
    await sock.sendMessage(jid, {
      text: '💰 『 سجل الرواتب 』\n' +
        (history.length
          ? history.map((item, index) => (index + 1) + '. ' + money(item.amount) + ' — ' + new Date(item.at).toLocaleString('ar-EG')).join('\n')
          : 'لا توجد رواتب مستلمة مسجلة بعد.')
    }, { quoted: message });
    return true;
  }

  if (text === '.أفضل الموظفين') {
    const leaders = Object.entries(db.users || {}).map(([id, member]) => ({
      id,
      name: member.nickname || ('عضو ' + String(id).split('@')[0].slice(-4)),
      tasks: Number(member.jobProfile?.completedTasks || 0),
      xp: Number(member.jobProfile?.xp || 0)
    })).filter(member => member.tasks > 0 || member.xp > 0)
      .sort((a, b) => b.tasks - a.tasks || b.xp - a.xp)
      .slice(0, 10);
    const lines = ['🏆 أفضل الموظفين في SON BOT', 'الترتيب حسب المهام المكتملة ثم الخبرة المهنية.', ''];
    if (leaders.length) lines.push(...leaders.map((member, index) =>
      (index + 1) + '. ' + member.name + ' — ' + member.tasks + ' مهمة — ' + member.xp + ' خبرة'));
    else lines.push('لا توجد نتائج توظيف مسجلة بعد. أكمل مهام العمل لتظهر في الترتيب.');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }

  if (text === '.سجل مهام الموظف') {
    const history = Array.isArray(user.jobTaskHistory) ? user.jobTaskHistory.slice(-10).reverse() : [];
    const lines = ['📚 سجل مهام العمل', ''];
    if (history.length) lines.push(...history.map((item, index) =>
      (index + 1) + '. ' + (item.jobName || 'وظيفة') + ' — ' + (item.title || 'مهمة') +
      ' — ' + money(item.reward) + ' — +' + Number(item.xp || 0) + ' خبرة'));
    else lines.push('لا توجد مهام مكتملة مسجلة بعد.');
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }

  if (text === '.وظيفتي' || text === '.تقدم العمل' || text === '.خبرة العمل') {
    await sock.sendMessage(jid, { text: '📊 『 ملف العمل 』\n' + statusLine(profile) + (profile ? '\n✅ مهام مكتملة: ' + Number(profile.completedTasks || 0) : '') }, { quoted: message });
    return true;
  }

  if (text === '.مهام العمل') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية. استخدم .وظائف.' }, { quoted: message });
      return true;
    }
    const job = JOBS.find(item => item.id === profile.jobId);
    if (!job) return false;
    const task = taskFor(job, profile);
    await sock.sendMessage(jid, { text: '📋 『 مهمة العمل 』\n💼 ' + job.name + '\n📝 ' + task.title + '\n🔢 الخطوات المطلوبة: ' + task.steps + '\n📈 تقدمك: ' + Number(profile.taskProgress || 0) + '/' + task.steps + '\n💰 المكافأة: ' + money(task.reward) + '\n⭐ الخبرة: ' + task.xp + '\nللتنفيذ: .تنفيذ المهمة' }, { quoted: message });
    return true;
  }

  if (text === '.تنفيذ المهمة') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية. استخدم .وظائف.' }, { quoted: message });
      return true;
    }
    const job = JOBS.find(item => item.id === profile.jobId);
    if (!job) return false;
    const task = taskFor(job, profile);
    profile.taskProgress = Number(profile.taskProgress || 0) + 1;
    if (profile.taskProgress >= task.steps) {
      profile.taskProgress = 0;
      profile.completedTasks = Number(profile.completedTasks || 0) + 1;
      user.jobTaskHistory ||= [];
      user.jobTaskHistory.push({ jobId: job.id, jobName: job.name, title: task.title, reward: task.reward, xp: task.xp, at: Date.now() });
      if (user.jobTaskHistory.length > 50) user.jobTaskHistory = user.jobTaskHistory.slice(-50);
      profile.xp = Number(profile.xp || 0) + task.xp;
      user.wallet = Number(user.wallet || 0) + task.reward;
      profile.taskIndex = Number(profile.taskIndex || 0) + 1;
      profile.level = Math.min(20, 1 + Math.floor(profile.xp / 100));
      profile.lastTaskAt = Date.now();
      saveDB(db);
      await sock.sendMessage(jid, { text: '🎉 اكتملت المهمة: ' + task.title + '\n💰 مكافأة: ' + money(task.reward) + '\n⭐ خبرة مهنية: +' + task.xp + '\n📈 مستواك الوظيفي: ' + profile.level + '\n👛 تمت إضافة المكافأة إلى محفظتك.' }, { quoted: message });
      return true;
    }
    profile.lastTaskAt = Date.now();
    saveDB(db);
    await sock.sendMessage(jid, { text: '✅ تم تنفيذ خطوة ' + profile.taskProgress + '/' + task.steps + ' من المهمة: ' + task.title + '\nارجع إلى .مهام العمل لمتابعة التقدم.' }, { quoted: message });
    return true;
  }

  if (text === '.راتبي' || text === '.موعد الراتب') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية.' }, { quoted: message });
      return true;
    }
    const remaining = Math.max(0, Number(profile.nextSalaryAt || 0) - Date.now());
    const days = Math.ceil(remaining / DAY);
    await sock.sendMessage(jid, { text: '💼 ' + profile.name + '\n💰 الراتب الأسبوعي: ' + money(profile.salary) + '\n' + (remaining ? '⏳ موعد الراتب خلال ' + days + ' يوم.' : '✅ راتبك جاهز للاستلام: .استلام الراتب') }, { quoted: message });
    return true;
  }

  if (text === '.استلام الراتب') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية.' }, { quoted: message });
      return true;
    }
    const due = Number(profile.nextSalaryAt || 0);
    if (Date.now() < due) {
      await sock.sendMessage(jid, { text: '⏳ الراتب غير مستحق بعد. استخدم .موعد الراتب لمعرفة الموعد.' }, { quoted: message });
      return true;
    }
    const salary = Math.max(0, Number(profile.salary || 0));
    user.wallet = Number(user.wallet || 0) + salary;
    profile.nextSalaryAt = Date.now() + WEEK;
    profile.lastSalaryAt = Date.now();
    profile.salaryHistory ||= [];
    profile.salaryHistory.push({ amount: salary, at: Date.now() });
    saveDB(db);
    await sock.sendMessage(jid, { text: '💰 تم صرف راتبك الافتراضي: ' + money(salary) + '\n👛 تمت إضافته إلى محفظتك.\n📅 موعد الراتب التالي بعد 7 أيام.' }, { quoted: message });
    return true;
  }

  if (text === '.ترقية وظيفية') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية.' }, { quoted: message });
      return true;
    }
    const eligibleLevel = Math.floor(Number(profile.xp || 0) / 100) + 1;
    if (eligibleLevel <= Number(profile.lastPromotedLevel || 1)) {
      await sock.sendMessage(jid, { text: 'لم تستوفِ شروط ترقية جديدة بعد. تحتاج إلى خبرة مهنية إضافية من المهام والتدريب.' }, { quoted: message });
      return true;
    }
    profile.lastPromotedLevel = Math.min(20, eligibleLevel);
    profile.level = Math.min(20, eligibleLevel);
    profile.salary = Math.round(Number(profile.salary || 0) * 1.1);
    saveDB(db);
    await sock.sendMessage(jid, { text: '🎉 تمت ترقيتك الوظيفية إلى المستوى ' + profile.level + '!\n💰 الراتب الأسبوعي الجديد: ' + money(profile.salary) }, { quoted: message });
    return true;
  }

  if (text === '.تدريب' || text === '.دورات') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'يجب أن تكون موظفًا أولًا. استخدم .وظائف.' }, { quoted: message });
      return true;
    }
    const trainingRemaining = DAY - (Date.now() - Number(profile.lastTrainingAt || 0));
    if (trainingRemaining > 0) {
      await sock.sendMessage(jid, { text: '⏳ التدريب متاح مرة كل 24 ساعة. حاول بعد ' + Math.ceil(trainingRemaining / 3600000) + ' ساعة.' }, { quoted: message });
      return true;
    }
    profile.xp = Number(profile.xp || 0) + 5;
    profile.trainingDays = Number(profile.trainingDays || 0) + 1;
    profile.level = Math.min(20, 1 + Math.floor(profile.xp / 100));
    profile.lastTrainingAt = Date.now();
    saveDB(db);
    await sock.sendMessage(jid, { text: '🎓 اكتملت جلسة تدريب افتراضية وحصلت على 5 خبرة مهنية.\n📈 مستواك الوظيفي: ' + profile.level }, { quoted: message });
    return true;
  }

  if (text === '.رفض وظيفة') {
    if (profile) {
      await sock.sendMessage(jid, { text: 'لديك وظيفة حالية بالفعل. استخدم .ترك الوظيفة لإنهائها.' }, { quoted: message });
      return true;
    }
    if (!user.jobInterview && !user.jobApplication) {
      await sock.sendMessage(jid, { text: 'لا يوجد عرض أو طلب توظيف معلق لرفضه.' }, { quoted: message });
      return true;
    }
    delete user.jobInterview;
    delete user.jobApplication;
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم رفض عرض الوظيفة وإلغاء طلب التوظيف المعلق.' }, { quoted: message });
    return true;
  }

  if (text === '.ترك الوظيفة') {
    if (!profile) {
      await sock.sendMessage(jid, { text: 'لا توجد وظيفة حالية لتركها.' }, { quoted: message });
      return true;
    }
    const previous = profile.name;
    user.jobHistory ||= [];
    user.jobHistory.push({ jobId: profile.jobId, name: previous, leftAt: Date.now(), completedTasks: Number(profile.completedTasks || 0), xp: Number(profile.xp || 0) });
    delete user.jobProfile;
    delete user.jobApplication;
    saveDB(db);
    await sock.sendMessage(jid, { text: 'تم إنهاء عملك الافتراضي في ' + previous + '. يمكنك التقديم لوظيفة جديدة من .وظائف.' }, { quoted: message });
    return true;
  }

  if (text === '.سجل العمل' || text === '.طلبات التوظيف' || text === '.شهادة') {
    const history = Array.isArray(user.jobHistory) ? user.jobHistory : [];
    const lines = ['📚 『 سجل العمل 』', statusLine(profile), ''];
    if (!history.length) lines.push('لا توجد وظائف سابقة مسجلة.');
    else for (const item of history.slice(-10).reverse()) lines.push('• ' + item.name + ' — خبرة ' + Number(item.xp || 0) + ' — مهام ' + Number(item.completedTasks || 0));
    if (profile) lines.push('', '🎓 شهادة خبرة افتراضية: ' + profile.name + ' — مستوى ' + profile.level);
    await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: message });
    return true;
  }


  if (['.وظيفة','.تقديم وظيفة','.مقابلة عمل'].includes(text)) {
    const usage = text === '.وظيفة' ? 'استخدم: .وظيفة اسم الوظيفة' : text === '.تقديم وظيفة' ? 'استخدم: .تقديم وظيفة اسم الوظيفة' : 'استخدم: .مقابلة عمل اسم الوظيفة';
    await sock.sendMessage(jid, { text: usage }, { quoted: message });
    return true;
  }

  return false;
}
