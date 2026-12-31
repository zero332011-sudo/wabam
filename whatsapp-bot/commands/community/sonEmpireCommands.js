import { randomBytes } from 'node:crypto';
import { getDB, saveDB } from '../../database/db.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';

export const SON_EMPIRE_COMMANDS = [
  '.الإمبراطورية', '.تأسيس إمبراطورية', '.تعديل الإمبراطورية', '.المجلس',
  '.القادة', '.الأقسام', '.انضمام قسم', '.مغادرة قسم', '.أعضاء القسم',
  '.تجنيد', '.قبول انضمام', '.رفض انضمام', '.طرد من المجتمع', '.تحالف',
  '.إنهاء تحالف', '.التحالفات', '.إعلان إمبراطورية'
];

const clean = value => String(value || '').trim().replace(/\s+/g, ' ').slice(0, 120);
const sameUser = (a, b) => String(a || '') === String(b || '') ||
  (jidNumber(a) && jidNumber(a) === jidNumber(b));
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const findCommand = text => [...SON_EMPIRE_COMMANDS].sort((a, b) => b.length - a.length)
  .find(command => text === command || text.startsWith(command + ' '));
const empireFor = (db, user) => (db.sonEmpires || []).find(empire =>
  empire.members?.some(member => sameUser(member.jid, user)));
const memberFor = (empire, user) => empire?.members?.find(member => sameUser(member.jid, user));
const targetFor = message => getTargetJid(message) ||
  message?.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || null;
const roleLabel = role => role === 'owner' ? 'المؤسس' : role === 'leader' ? 'قائد' : 'عضو';
const ensureStore = db => {
  db.sonEmpires = Array.isArray(db.sonEmpires) ? db.sonEmpires : [];
  for (const empire of db.sonEmpires) {
    empire.members = Array.isArray(empire.members) ? empire.members : [];
    empire.sections = Array.isArray(empire.sections) ? empire.sections : [];
    empire.invitations = Array.isArray(empire.invitations) ? empire.invitations : [];
    empire.requests = Array.isArray(empire.requests) ? empire.requests : [];
    empire.alliances = Array.isArray(empire.alliances) ? empire.alliances : [];
  }
  return db.sonEmpires;
};

export async function sonEmpireCommand(sock, message, rawText) {
  const jid = message.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
  const text = clean(rawText);
  const command = findCommand(text);
  if (!command) return false;
  const args = clean(text.slice(command.length));
  const db = getDB();
  const empires = ensureStore(db);
  const current = empireFor(db, sender);
  const member = memberFor(current, sender);
  const send = (body, extra = {}) => sock.sendMessage(jid, { text: body, ...extra }, { quoted: message });
  const persist = async body => { saveDB(db); await send(body); };
  const canLead = member && ['owner', 'leader'].includes(member.role);

  if (command === '.الإمبراطورية') {
    if (!current) {
      const top = [...empires].sort((a, b) => (b.members?.length || 0) - (a.members?.length || 0)).slice(0, 8);
      await send('🏛️ لا تنتمي إلى إمبراطورية حاليًا.\n' +
        (top.length ? 'الإمبراطوريات المتاحة:\n' + top.map((item, i) => (i + 1) + '. ' + item.name + ' — ' + item.members.length + ' عضو').join('\n') : 'لا توجد إمبراطوريات مؤسسة بعد.') +
        '\n\nللتأسيس: .تأسيس إمبراطورية الاسم');
      return true;
    }
    await send('🏛️ 『 ' + current.name + ' 』\nالمؤسس: ' + mention(current.owner) +
      '\nالأعضاء: ' + current.members.length + '\nالأقسام: ' + current.sections.length +
      '\nالتحالفات: ' + current.alliances.length + '\nتاريخ التأسيس: ' + new Date(current.createdAt).toLocaleDateString('ar-EG') +
      '\nدورك: ' + roleLabel(member.role));
    return true;
  }

  if (command === '.تأسيس إمبراطورية') {
    if (!args) { await send('اكتب اسم الإمبراطورية بعد الأمر. مثال: .تأسيس إمبراطورية صقور النيل'); return true; }
    if (current) { await send('⚠️ أنت عضو بالفعل في إمبراطورية «' + current.name + '».'); return true; }
    if (empires.some(item => item.name.toLocaleLowerCase() === args.toLocaleLowerCase())) {
      await send('⚠️ يوجد اسم إمبراطورية مطابق بالفعل. اختر اسمًا مختلفًا.'); return true;
    }
    const empire = {
      id: 'emp-' + Date.now() + '-' + randomBytes(3).toString('hex'),
      name: args, owner: sender, createdAt: Date.now(),
      members: [{ jid: sender, role: 'owner', joinedAt: Date.now(), section: 'الإدارة' }],
      sections: ['الإدارة', 'الأمن', 'التطوير', 'الإعلام'],
      invitations: [], requests: [], alliances: []
    };
    empires.push(empire);
    await persist('✅ تم تأسيس إمبراطورية «' + args + '». أصبحت مؤسسها، وتم إنشاء أربعة أقسام أساسية.');
    return true;
  }

  if (command === '.التحالفات') {
    if (!current) { await send('⚠️ يجب أن تنتمي إلى إمبراطورية أولًا.'); return true; }
    const allies = current.alliances.map(id => empires.find(item => item.id === id)).filter(Boolean);
    await send('🤝 تحالفات «' + current.name + '»\n' +
      (allies.length ? allies.map((item, i) => (i + 1) + '. ' + item.name).join('\n') : 'لا توجد تحالفات نشطة.'));
    return true;
  }

  if (command === '.قبول انضمام' || command === '.رفض انضمام') {
    const empire = empires.find(item => item.invitations?.some(invite => sameUser(invite.jid, sender)));
    if (!empire) { await send('ℹ️ لا توجد دعوة انضمام معلقة لحسابك.'); return true; }
    if (command === '.قبول انضمام' && empireFor(db, sender)) { await send('⚠️ أنت عضو بالفعل في إمبراطورية أخرى.'); return true; }
    empire.invitations = empire.invitations.filter(item => !sameUser(item.jid, sender));
    if (command === '.قبول انضمام') {
      empire.members.push({ jid: sender, role: 'member', joinedAt: Date.now(), section: null });
      await persist('✅ انضممت إلى إمبراطورية «' + empire.name + '».');
    } else {
      await persist('تم رفض دعوة إمبراطورية «' + empire.name + '».');
    }
    return true;
  }

  if (!current) {
    await send('⚠️ هذا الأمر يتطلب الانضمام إلى إمبراطورية. اكتب .الإمبراطورية لعرض طريقة التأسيس.');
    return true;
  }

  if (command === '.المجلس' || command === '.القادة') {
    const leaders = current.members.filter(item => item.role === 'owner' || item.role === 'leader');
    await send((command === '.المجلس' ? '🏛️ مجلس الإمبراطورية' : '👑 قادة الإمبراطورية') + ' — ' + current.name + '\n' +
      (leaders.length ? leaders.map((item, i) => (i + 1) + '. ' + mention(item.jid) + ' — ' + roleLabel(item.role)).join('\n') : 'لا يوجد قادة مسجلون.'));
    return true;
  }

  if (command === '.الأقسام') {
    await send('🏢 أقسام «' + current.name + '»\n' +
      current.sections.map((section, i) => (i + 1) + '. ' + section + ' — ' + current.members.filter(item => item.section === section).length + ' عضو').join('\n'));
    return true;
  }

  if (command === '.انضمام قسم' || command === '.مغادرة قسم') {
    if (!args) { await send('اكتب اسم القسم بعد الأمر. الأقسام: ' + current.sections.join('، ')); return true; }
    const section = current.sections.find(value => value.toLocaleLowerCase() === args.toLocaleLowerCase());
    if (!section) { await send('❌ القسم غير موجود. الأقسام الحالية: ' + current.sections.join('، ')); return true; }
    if (command === '.انضمام قسم') {
      member.section = section;
      await persist('✅ انضممت إلى قسم «' + section + '» في إمبراطورية «' + current.name + '».');
    } else {
      if (member.role === 'owner' && section === 'الإدارة') { await send('⚠️ لا يمكن للمؤسس مغادرة قسم الإدارة.'); return true; }
      if (member.section !== section) { await send('ℹ️ أنت لست عضوًا في هذا القسم حاليًا.'); return true; }
      member.section = null;
      await persist('✅ غادرت القسم «' + section + '».');
    }
    return true;
  }

  if (command === '.أعضاء القسم') {
    if (!args) { await send('اكتب اسم القسم. مثال: .أعضاء القسم التطوير'); return true; }
    const section = current.sections.find(value => value.toLocaleLowerCase() === args.toLocaleLowerCase());
    if (!section) { await send('❌ القسم غير موجود.'); return true; }
    const people = current.members.filter(item => item.section === section);
    await send('👥 أعضاء قسم «' + section + '»\n' +
      (people.length ? people.map((item, i) => (i + 1) + '. ' + mention(item.jid) + ' — ' + roleLabel(item.role)).join('\n') : 'لا يوجد أعضاء في هذا القسم.'));
    return true;
  }

  if (command === '.تجنيد') {
    const target = targetFor(message);
    if (!canLead) { await send('⛔ التجنيد متاح للمؤسس أو القادة فقط.'); return true; }
    if (!target || sameUser(target, sender)) { await send('اعمل منشن للشخص المراد دعوته: .تجنيد @عضو'); return true; }
    if (empireFor(db, target)) { await send('⚠️ هذا العضو ينتمي بالفعل إلى إمبراطورية.'); return true; }
    current.invitations ||= [];
    if (current.invitations.some(item => sameUser(item.jid, target))) { await send('⚠️ توجد دعوة معلقة لهذا العضو بالفعل.'); return true; }
    current.invitations.push({ jid: target, by: sender, at: Date.now() });
    saveDB(db);
    try {
      await sock.sendMessage(target, { text: '📨 لديك دعوة للانضمام إلى إمبراطورية «' + current.name + '». اكتب .قبول انضمام للقبول أو .رفض انضمام للرفض.' });
    } catch {}
    await send('📨 تم تسجيل دعوة الانضمام إلى ' + mention(target) + '. سيصل إليه إشعار خاص إذا كان واتساب يسمح بالمراسلة.');
    return true;
  }

  if (command === '.طرد من المجتمع') {
    if (!member || member.role !== 'owner') { await send('⛔ طرد الأعضاء من صلاحية مؤسس الإمبراطورية فقط.'); return true; }
    const target = targetFor(message);
    if (!target) { await send('اعمل منشن للعضو المراد طرده: .طرد من المجتمع @عضو'); return true; }
    if (sameUser(target, current.owner)) { await send('⚠️ لا يمكن طرد مؤسس الإمبراطورية.'); return true; }
    const before = current.members.length;
    current.members = current.members.filter(item => !sameUser(item.jid, target));
    if (current.members.length === before) { await send('ℹ️ العضو غير موجود في إمبراطوريتك.'); return true; }
    await persist('🚪 تم إخراج ' + mention(target) + ' من إمبراطورية «' + current.name + '».');
    return true;
  }

  if (command === '.تعديل الإمبراطورية') {
    if (!member || member.role !== 'owner') { await send('⛔ تعديل اسم الإمبراطورية متاح للمؤسس فقط.'); return true; }
    if (!args) { await send('الصيغة: .تعديل الإمبراطورية الاسم الجديد'); return true; }
    if (empires.some(item => item.id !== current.id && item.name.toLocaleLowerCase() === args.toLocaleLowerCase())) {
      await send('⚠️ الاسم مستخدم بالفعل.'); return true;
    }
    const oldName = current.name;
    current.name = args;
    await persist('✏️ تم تغيير اسم الإمبراطورية من «' + oldName + '» إلى «' + args + '».');
    return true;
  }

  if (command === '.تحالف' || command === '.إنهاء تحالف') {
    if (!member || member.role !== 'owner') { await send('⛔ إدارة التحالفات متاحة للمؤسس فقط.'); return true; }
    if (!args) { await send('اكتب اسم الإمبراطورية الأخرى بعد الأمر.'); return true; }
    const targetEmpire = empires.find(item => item.id !== current.id && item.name.toLocaleLowerCase() === args.toLocaleLowerCase());
    if (!targetEmpire) { await send('❌ لم يتم العثور على إمبراطورية أخرى بهذا الاسم.'); return true; }
    current.alliances ||= [];
    targetEmpire.alliances ||= [];
    if (command === '.تحالف') {
      if (current.alliances.includes(targetEmpire.id)) { await send('ℹ️ التحالف قائم بالفعل.'); return true; }
      current.alliances.push(targetEmpire.id);
      targetEmpire.alliances.push(current.id);
      await persist('🤝 تم إنشاء تحالف بين «' + current.name + '» و«' + targetEmpire.name + '».');
    } else {
      current.alliances = current.alliances.filter(id => id !== targetEmpire.id);
      targetEmpire.alliances = targetEmpire.alliances.filter(id => id !== current.id);
      await persist('🕊️ تم إنهاء التحالف مع «' + targetEmpire.name + '».');
    }
    return true;
  }

  if (command === '.إعلان إمبراطورية') {
    if (!canLead) { await send('⛔ إعلان الإمبراطورية متاح للمؤسس أو القادة فقط.'); return true; }
    if (!args) { await send('اكتب نص الإعلان بعد الأمر.'); return true; }
    await send('📢 『 إعلان إمبراطورية ' + current.name + ' 』\n' + args, { mentions: current.members.map(item => item.jid) });
    return true;
  }

  return false;
}
