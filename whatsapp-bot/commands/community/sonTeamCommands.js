import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';

export const SON_TEAM_COMMANDS = [
  '.فريقي', '.إنشاء فريق', '.تعديل فريق', '.حذف فريق', '.دعوة للفريق',
  '.مغادرة الفريق', '.أعضاء فريقي', '.قائد الفريق', '.تعيين قائد فريق',
  '.مهام الفريق', '.مهمة للفريق', '.توزيع مهمة', '.تسليم مهمة فريق',
  '.تقييم الفريق', '.اجتماع جديد', '.اجتماعاتي', '.محضر اجتماع',
  '.قرارات الاجتماع', '.مهام الاجتماع', '.حضور الاجتماع', '.غياب الاجتماع',
  '.جدول الفريق', '.إعلان للفريق', '.ملفات الفريق', '.تقرير الفريق'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 500);
const id = prefix => prefix + '-' + randomBytes(3).toString('hex').toUpperCase();
const split = value => String(value || '').split('|').map(clean);
const senderOf = message => {
  const key = message.key || {};
  return key.remoteJid?.endsWith('@g.us')
    ? (key.participantPn || key.participantAlt || key.participant || key.remoteJid)
    : (key.remoteJidAlt || key.senderPn || key.participantPn || key.participantAlt || key.participant || key.remoteJid);
};
const numberOf = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const mentionOf = message => {
  const context = message.message?.extendedTextMessage?.contextInfo;
  const mentions = context?.mentionedJid || [];
  return mentions.find(value => typeof value === 'string' && value.includes('@')) || null;
};
const display = jid => '+' + numberOf(jid);
const teamFor = (db, sender) => (db.sonTeams || []).find(team =>
  Array.isArray(team.members) && team.members.includes(sender)) || null;
const leader = (team, sender) => team.leader === sender;
const isMember = (team, sender) => team.members.includes(sender);
const formatDate = value => value ? new Date(value).toLocaleString('ar-EG') : 'غير محدد';
const taskById = (team, taskId) => team.tasks.find(task => task.id.toLowerCase() === String(taskId || '').toLowerCase());
const meetingById = (team, meetingId) => team.meetings.find(meeting => meeting.id.toLowerCase() === String(meetingId || '').toLowerCase());

export async function sonTeamCommand(sock, message, rawText) {
  const text = clean(rawText);
  const command = SON_TEAM_COMMANDS.filter(value => text === value || text.startsWith(value + ' '))
    .sort((a, b) => b.length - a.length)[0];
  if (!command) return false;

  const jid = message.key.remoteJid;
  const sender = senderOf(message);
  const args = clean(text.slice(command.length));
  const db = getDB();
  db.sonTeams = Array.isArray(db.sonTeams) ? db.sonTeams : [];
  const send = body => sock.sendMessage(jid, { text: body }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  let team = teamFor(db, sender);
  const needTeam = async () => {
    if (team) return true;
    await send('⚠️ أنت لست عضوًا في فريق. أنشئ فريقًا باستخدام .إنشاء فريق اسم الفريق أو اطلب دعوة.');
    return false;
  };
  const needLeader = async () => {
    if (team && leader(team, sender)) return true;
    await send('⛔ هذا الإجراء متاح لقائد الفريق فقط.');
    return false;
  };

  if (command === '.إنشاء فريق') {
    if (!args) { await send('استخدم: .إنشاء فريق اسم الفريق'); return true; }
    if (team) { await send('⚠️ أنت عضو بالفعل في فريق: ' + team.name + '. غادره أولًا قبل إنشاء فريق آخر.'); return true; }
    if (db.sonTeams.some(item => item.name.toLowerCase() === args.toLowerCase())) {
      await send('⚠️ يوجد فريق بهذا الاسم. اختر اسمًا مختلفًا.'); return true;
    }
    team = {
      id: id('TEAM'), name: args, owner: sender, leader: sender, members: [sender],
      tasks: [], meetings: [], announcements: [], files: [],
      createdAt: Date.now(), updatedAt: Date.now()
    };
    db.sonTeams.push(team);
    await persist('✅ تم إنشاء الفريق «' + team.name + '».\nالمعرّف: ' + team.id + '\nأنت قائد الفريق. استخدم .دعوة للفريق مع منشن العضو أو رقمه الدولي.');
    return true;
  }

  if (command === '.فريقي') {
    if (!(await needTeam())) return true;
    await send('👥 『 فريقي 』\nالاسم: ' + team.name + '\nالمعرّف: ' + team.id +
      '\nالقائد: ' + display(team.leader) + '\nالأعضاء: ' + team.members.length +
      '\nالمهام: ' + team.tasks.length + '\nالاجتماعات: ' + team.meetings.length);
    return true;
  }

  if (command === '.تعديل فريق') {
    if (!(await needLeader())) return true;
    if (!args) { await send('استخدم: .تعديل فريق الاسم الجديد'); return true; }
    team.name = args;
    team.updatedAt = Date.now();
    await persist('✏️ تم تحديث اسم الفريق إلى «' + team.name + '».');
    return true;
  }

  if (command === '.حذف فريق') {
    if (!(await needLeader())) return true;
    db.sonTeams = db.sonTeams.filter(item => item.id !== team.id);
    await persist('🗑️ تم حذف الفريق «' + team.name + '» وكل مهامه واجتماعاته وإعلاناته. لم تُحذف ملفات الأعضاء الأصلية.');
    return true;
  }

  if (command === '.دعوة للفريق') {
    if (!(await needLeader())) return true;
    const target = mentionOf(message) || (args.replace(/\D/g, '').length >= 10
      ? args.replace(/\D/g, '') + '@s.whatsapp.net' : null);
    if (!target) { await send('استخدم منشن العضو أو رقمه الدولي: .دعوة للفريق 201xxxxxxxxx'); return true; }
    if (team.members.includes(target)) { await send('ℹ️ هذا العضو موجود بالفعل في الفريق.'); return true; }
    const existing = teamFor(db, target);
    if (existing) { await send('⚠️ العضو ينتمي بالفعل إلى فريق آخر: ' + existing.name); return true; }
    team.members.push(target);
    team.updatedAt = Date.now();
    await persist('➕ تمت إضافة العضو ' + display(target) + ' إلى الفريق.');
    try {
      await sock.sendMessage(target, { text: '📩 تمت إضافتك إلى فريق «' + team.name + '». اكتب .فريقي لعرض التفاصيل، أو .مغادرة الفريق للخروج.' });
    } catch (error) {
      await send('⚠️ تمت الإضافة، لكن تعذر إرسال إشعار خاص للعضو: ' + (error?.message || error));
    }
    return true;
  }

  if (command === '.مغادرة الفريق') {
    if (!(await needTeam())) return true;
    team.members = team.members.filter(member => member !== sender);
    if (!team.members.length) {
      db.sonTeams = db.sonTeams.filter(item => item.id !== team.id);
      await persist('تم حذف الفريق تلقائيًا بعد مغادرة آخر عضو.');
      return true;
    }
    if (team.leader === sender) {
      team.leader = team.members[0];
      team.owner = team.leader;
    }
    team.updatedAt = Date.now();
    await persist('تمت مغادرة الفريق. ' + (team.leader === sender ? '' : 'القائد الحالي: ' + display(team.leader)));
    return true;
  }

  if (command === '.أعضاء فريقي') {
    if (!(await needTeam())) return true;
    await send('👤 『 أعضاء ' + team.name + ' 』\n' + team.members.map((member, index) =>
      (index + 1) + '. ' + display(member) + (member === team.leader ? ' 👑 قائد' : '')).join('\n'));
    return true;
  }

  if (command === '.قائد الفريق') {
    if (!(await needTeam())) return true;
    await send('👑 قائد فريق «' + team.name + '»: ' + display(team.leader));
    return true;
  }

  if (command === '.تعيين قائد فريق') {
    if (!(await needLeader())) return true;
    const target = mentionOf(message) || (args.replace(/\D/g, '').length >= 10
      ? args.replace(/\D/g, '') + '@s.whatsapp.net' : null);
    if (!target || !team.members.includes(target)) { await send('⚠️ منشن عضوًا حاليًا في الفريق أو أرسل رقمه الدولي.'); return true; }
    team.leader = target;
    team.updatedAt = Date.now();
    await persist('👑 تم تعيين ' + display(target) + ' قائدًا جديدًا للفريق.');
    return true;
  }

  if (command === '.مهام الفريق') {
    if (!(await needTeam())) return true;
    const tasks = [...team.tasks].sort((a, b) => b.createdAt - a.createdAt);
    await send('📋 『 مهام الفريق 』\n' + (tasks.length ? tasks.map((task, index) =>
      (index + 1) + '. [' + task.id + '] ' + task.title + ' — ' +
      (task.status === 'done' ? 'مكتملة' : 'مفتوحة') + ' — ' +
      (task.assignedTo ? display(task.assignedTo) : 'غير موزعة')).join('\n') : 'لا توجد مهام بعد.'));
    return true;
  }

  if (command === '.مهمة للفريق') {
    if (!(await needTeam())) return true;
    const [title, meetingId] = split(args);
    if (!title) { await send('استخدم: .مهمة للفريق عنوان المهمة|معرّف الاجتماع (اختياري)'); return true; }
    if (meetingId && !meetingById(team, meetingId)) { await send('❌ معرّف الاجتماع غير موجود.'); return true; }
    const task = { id: id('TASK'), title, createdBy: sender, assignedTo: null, status: 'open',
      meetingId: meetingId || null, createdAt: Date.now(), completedAt: null };
    team.tasks.push(task);
    team.updatedAt = Date.now();
    await persist('✅ تمت إضافة المهمة [' + task.id + '] ' + task.title);
    return true;
  }

  if (command === '.توزيع مهمة') {
    if (!(await needLeader())) return true;
    const [taskId, targetInput] = split(args);
    const task = taskById(team, taskId);
    const target = mentionOf(message) || (targetInput.replace(/\D/g, '').length >= 10
      ? targetInput.replace(/\D/g, '') + '@s.whatsapp.net' : null);
    if (!task || !target || !team.members.includes(target)) {
      await send('استخدم: .توزيع مهمة TASK-ID|رقم عضو في الفريق أو منشنه.');
      return true;
    }
    task.assignedTo = target;
    task.assignedAt = Date.now();
    team.updatedAt = Date.now();
    await persist('📌 تم توزيع المهمة [' + task.id + '] على ' + display(target) + '.');
    return true;
  }

  if (command === '.تسليم مهمة فريق') {
    if (!(await needTeam())) return true;
    const task = taskById(team, args);
    if (!task) { await send('❌ المهمة غير موجودة.'); return true; }
    if (task.assignedTo && task.assignedTo !== sender && !leader(team, sender)) {
      await send('⛔ لا يمكنك تسليم مهمة موزعة على عضو آخر.');
      return true;
    }
    task.status = 'done';
    task.completedAt = Date.now();
    task.completedBy = sender;
    team.updatedAt = Date.now();
    await persist('✅ تم تسليم المهمة [' + task.id + '] وإغلاقها.');
    return true;
  }

  if (command === '.تقييم الفريق') {
    if (!(await needTeam())) return true;
    const total = team.tasks.length;
    const done = team.tasks.filter(task => task.status === 'done').length;
    const completionRate = total ? done / total * 100 : 0;
    const possibleAttendance = team.meetings.length * team.members.length;
    const attendanceCount = team.meetings.reduce((sum, meeting) => sum + (meeting.present || []).length, 0);
    const attendanceRate = possibleAttendance ? attendanceCount / possibleAttendance * 100 : 0;
    const score = Math.round(completionRate * 0.7 + attendanceRate * 0.3);
    const grade = score >= 90 ? 'ممتاز' : score >= 75 ? 'جيد جدًا' : score >= 60 ? 'جيد' : score >= 40 ? 'يحتاج تحسين' : 'لم تتوفر بيانات كافية';
    await send('⭐ 『 تقييم الفريق 』\\nالفريق: ' + team.name +
      '\\nالتقييم: ' + grade + ' (' + score + '/100)' +
      '\\nإنجاز المهام: ' + Math.round(completionRate) + '%' +
      '\\nالحضور المسجل: ' + Math.round(attendanceRate) + '%');
    return true;
  }

  if (command === '.تقرير الفريق') {
    if (!(await needTeam())) return true;
    const total = team.tasks.length;
    const done = team.tasks.filter(task => task.status === 'done').length;
    const open = total - done;
    const meetingsHeld = team.meetings.filter(meeting => meeting.at <= Date.now()).length;
    const upcoming = team.meetings.filter(meeting => meeting.at > Date.now()).length;
    const attendance = team.meetings.reduce((sum, meeting) => sum + (meeting.present || []).length, 0);
    const assigned = team.tasks.filter(task => task.assignedTo).length;
    const decisions = team.meetings.reduce((sum, meeting) => sum + (meeting.decisions || []).length, 0);
    await send('📊 『 تقرير الفريق 』\\nالفريق: ' + team.name +
      '\\nالقائد: ' + display(team.leader) + '\\nالأعضاء: ' + team.members.length +
      '\\nالمهام: ' + total + ' (مكتملة: ' + done + '، مفتوحة: ' + open + ')' +
      '\\nالمهام الموزعة: ' + assigned + '\\nالاجتماعات المنعقدة: ' + meetingsHeld +
      '\\nالاجتماعات القادمة: ' + upcoming + '\\nالحضور المسجل: ' + attendance +
      '\\nالقرارات المسجلة: ' + decisions + '\\nالإعلانات: ' + team.announcements.length);
    return true;
  }

  if (command === '.اجتماع جديد') {
    if (!(await needLeader())) return true;
    const [title, dateText] = split(args);
    const at = Date.parse(dateText);
    if (!title || !dateText || !Number.isFinite(at)) {
      await send('استخدم: .اجتماع جديد عنوان الاجتماع|2027-01-15 18:00');
      return true;
    }
    const meeting = { id: id('MEET'), title, at, createdBy: sender, present: [], absent: [],
      minutes: '', decisions: [], createdAt: Date.now() };
    team.meetings.push(meeting);
    team.updatedAt = Date.now();
    await persist('📅 تم إنشاء الاجتماع [' + meeting.id + '] ' + meeting.title + '\nالموعد: ' + formatDate(at));
    return true;
  }

  if (command === '.اجتماعاتي' || command === '.جدول الفريق') {
    if (!(await needTeam())) return true;
    const meetings = [...team.meetings]
      .filter(meeting => command === '.جدول الفريق' ||
        meeting.createdBy === sender || (meeting.present || []).includes(sender) || (meeting.absent || []).includes(sender))
      .sort((a, b) => a.at - b.at);
    await send('📅 『 ' + (command === '.جدول الفريق' ? 'جدول الفريق' : 'اجتماعاتي') + ' 』\\n' +
      (meetings.length ? meetings.map((meeting, index) => {
        const decisions = (meeting.decisions || []).map(item => item.text).join('؛ ');
        return (index + 1) + '. [' + meeting.id + '] ' + meeting.title + ' — ' + formatDate(meeting.at) +
          ' — حاضر: ' + (meeting.present || []).length + '/' + team.members.length +
          (meeting.minutes ? '\\n   المحضر: ' + meeting.minutes : '') +
          (decisions ? '\\n   القرارات: ' + decisions : '');
      }).join('\\n') : 'لا توجد اجتماعات مرتبطة بحسابك أو مجدولة للفريق.'));
    return true;
  }

  if (command === '.محضر اجتماع' || command === '.قرارات الاجتماع') {
    if (!(await needTeam())) return true;
    const [meetingId, textValue] = split(args);
    const meeting = meetingById(team, meetingId);
    if (!meeting || !textValue) { await send('استخدم: ' + command + ' MEET-ID|النص'); return true; }
    if (command === '.محضر اجتماع') meeting.minutes = textValue;
    else meeting.decisions.push({ text: textValue, by: sender, at: Date.now() });
    team.updatedAt = Date.now();
    await persist(command === '.محضر اجتماع' ? '📝 تم حفظ محضر الاجتماع.' : '📌 تم تسجيل قرار الاجتماع.');
    return true;
  }

  if (command === '.مهام الاجتماع') {
    if (!(await needTeam())) return true;
    const meeting = meetingById(team, args);
    if (!meeting) { await send('❌ الاجتماع غير موجود.'); return true; }
    const tasks = team.tasks.filter(task => task.meetingId === meeting.id);
    await send('📋 مهام الاجتماع [' + meeting.id + ']\n' + (tasks.length
      ? tasks.map(task => '[' + task.id + '] ' + task.title + ' — ' + (task.status === 'done' ? 'مكتملة' : 'مفتوحة')).join('\n')
      : 'لا توجد مهام مرتبطة بهذا الاجتماع.'));
    return true;
  }

  if (command === '.حضور الاجتماع' || command === '.غياب الاجتماع') {
    if (!(await needTeam())) return true;
    const meeting = meetingById(team, args);
    if (!meeting) { await send('❌ الاجتماع غير موجود.'); return true; }
    meeting.present ||= [];
    meeting.absent ||= [];
    const present = command === '.حضور الاجتماع';
    const target = present ? meeting.present : meeting.absent;
    const opposite = present ? meeting.absent : meeting.present;
    if (!target.includes(sender)) target.push(sender);
    meeting[present ? 'absent' : 'present'] = opposite.filter(value => value !== sender);
    await persist(present ? '✅ تم تسجيل حضورك للاجتماع.' : '📝 تم تسجيل غيابك عن الاجتماع.');
    return true;
  }

  if (command === '.إعلان للفريق') {
    if (!(await needLeader())) return true;
    if (!args) { await send('استخدم: .إعلان للفريق نص الإعلان'); return true; }
    const announcement = { id: id('ANN'), text: args, by: sender, at: Date.now() };
    team.announcements.push(announcement);
    saveDB(db);
    const failures = [];
    for (const member of team.members.filter(value => value !== sender)) {
      try { await sock.sendMessage(member, { text: '📢 إعلان من فريق «' + team.name + '»:\n' + args }); }
      catch { failures.push(member); }
    }
    await send('📢 تم حفظ الإعلان وإرساله إلى ' + (team.members.length - 1 - failures.length) +
      ' عضو.' + (failures.length ? '\nتعذر إرسال الإشعار إلى: ' + failures.map(display).join('، ') : ''));
    return true;
  }

  if (command === '.ملفات الفريق') {
    if (!(await needTeam())) return true;
    const [action, fileId] = split(args);
    team.files ||= [];
    if (action === 'إزالة' || action.toLowerCase() === 'remove') {
      if (!(await needLeader())) return true;
      const before = team.files.length;
      team.files = team.files.filter(file => file.id.toLowerCase() !== fileId.toLowerCase());
      await persist(before === team.files.length ? 'لم يكن الملف مرتبطًا بالفريق.' : 'تمت إزالة رابط الملف من مساحة الفريق.');
      return true;
    }
    if (action) {
      const record = (db.users[sender]?.sonFiles || []).find(file => file.id.toLowerCase() === action.toLowerCase());
      if (!record) { await send('❌ يجب أن تضيف ملفًا محفوظًا تملكه. استخدم .ملفاتي لمعرفة المعرّف.'); return true; }
      if (team.files.some(file => file.id === record.id && file.owner === sender)) {
        await send('ℹ️ الملف موجود بالفعل في مساحة الفريق.'); return true;
      }
      team.files.push({ id: record.id, owner: sender, name: record.name, addedAt: Date.now() });
      await persist('📎 تمت إضافة «' + record.name + '» إلى ملفات الفريق. يستطيع أعضاء الفريق تنزيله باستخدام .تنزيل ملف ' + record.id + '.');
      return true;
    }
    await send('📁 『 ملفات الفريق 』\n' + (team.files.length
      ? team.files.map((file, index) => (index + 1) + '. [' + file.id + '] ' + file.name + ' — ' + display(file.owner)).join('\n')
      : 'لا توجد ملفات مرتبطة بالفريق.') +
      '\nلإضافة ملف: .ملفات الفريق FILE-ID\nلإزالة ملف: .ملفات الفريق إزالة|FILE-ID');
    return true;
  }

  return false;
}
