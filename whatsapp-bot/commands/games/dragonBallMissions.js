import { getUser, saveDB, getDB } from '../../database/db.js';

const QUESTS = [
  { id: 1, kind: 'message', target: 10, title: 'تدريب سايان', description: 'أرسل 10 رسائل في المجموعات', reward: 60 },
  { id: 2, kind: 'command', target: 3, title: 'استكشاف الكواكب', description: 'استخدم 3 أوامر في المجموعة', reward: 90 },
  { id: 3, kind: 'game', target: 1, title: 'بطولة فنون القتال', description: 'ابدأ لعبة في المجموعة', reward: 120 }
];

function dayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TIMEZONE || 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const values = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return values.year + '-' + values.month + '-' + values.day;
}

function dailyState(user) {
  const today = dayKey();
  if (!user.dragonBallMissions || user.dragonBallMissions.day !== today) {
    user.dragonBallMissions = { day: today, progress: { message: 0, command: 0, game: 0 }, claimed: [] };
  }
  user.dragonBallMissions.progress ||= { message: 0, command: 0, game: 0 };
  user.dragonBallMissions.claimed ||= [];
  return user.dragonBallMissions;
}

export function recordDragonBallMissionProgress(user, kind) {
  const quest = QUESTS.find(item => item.kind === kind);
  if (!user || !quest) return;
  const state = dailyState(user);
  state.progress[kind] = Math.min(quest.target, (Number(state.progress[kind]) || 0) + 1);
}

export async function dragonBallMissionsCommand(sock, m, text) {
  const input = String(text || '').trim();
  if (input !== '.المهام' && !input.startsWith('.استلام مهمة')) return false;
  const jid = m.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.participant || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const user = getUser(sender);
  const state = dailyState(user);

  if (input.startsWith('.استلام مهمة')) {
    const rawId = input.slice('.استلام مهمة'.length).trim().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    const quest = QUESTS.find(item => item.id === Number(rawId));
    if (!quest) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب رقم مهمة صحيحًا. مثال: .استلام مهمة 1' }, { quoted: m });
      return true;
    }
    if (state.claimed.includes(quest.id)) {
      await sock.sendMessage(jid, { text: '🐉 استلمت مكافأة هذه المهمة بالفعل اليوم.' }, { quoted: m });
      return true;
    }
    if ((Number(state.progress[quest.kind]) || 0) < quest.target) {
      await sock.sendMessage(jid, { text: '⚡ المهمة لم تكتمل بعد. أرسل .المهام لمعرفة تقدمك.' }, { quoted: m });
      return true;
    }
    user.wallet = Math.max(0, Number(user.wallet) || 0) + quest.reward;
    state.claimed.push(quest.id);
    const db = getDB();
    db.users[sender] = user;
    saveDB(db);
    await sock.sendMessage(jid, { text: '🎉 اكتملت المهمة!\n🐉 ' + quest.title + '\n💰 مكافأتك: ' + quest.reward + ' كبسولة ذهبية\nرصيد المحفظة: ' + user.wallet }, { quoted: m });
    return true;
  }

  const lines = [
    '🐉═══════ DRAGON BALL ═══════🐉',
    '        𝘿𝙍𝘼𝙂𝙊𝙉 𝘽𝘼𝙇𝙇',
    '⭐ لوحة مهام المحارب اليومية ⭐',
    '━━━━━━━━━━━━━━━━━━'
  ];
  for (const quest of QUESTS) {
    const progress = Math.min(quest.target, Number(state.progress[quest.kind]) || 0);
    const complete = progress >= quest.target;
    const claimed = state.claimed.includes(quest.id);
    lines.push(
      (complete ? '✅' : '🟠') + ' ' + quest.id + '. ' + quest.title,
      '╰─► ' + quest.description,
      '📊 التقدم: ' + progress + '/' + quest.target,
      '🎁 المكافأة: ' + quest.reward + ' كبسولة ذهبية',
      claimed ? '🏅 تم استلام المكافأة' : complete ? '✨ جاهزة للاستلام: .استلام مهمة ' + quest.id : '⏳ واصل التدريب',
      ''
    );
  }
  lines.push('🐲 تتجدد المهام يوميًا حسب توقيت البوت.', '💥 استخدم .استلام مهمة رقم لاستلام مكافأتك.');
  await sock.sendMessage(jid, { text: lines.join('\n') }, { quoted: m });
  const db = getDB();
  db.users[sender] = user;
  saveDB(db);
  return true;
}
