import { getDB, getUser, saveDB } from '../database/db.js';

const games = new Map();
const REGISTER_MS = 60_000;
const DISCUSSION_MS = 5 * 60_000;
const WORD_VOTE_MS = 60_000;
const LOCATIONS = [
  'المستشفى','المطار','المدرسة','المطعم','الملعب','محطة القطار','الفندق','الشاطئ',
  'حديقة الحيوان','السوبر ماركت','السينما','المكتبة','مركز الشرطة','مدينة الملاهي',
  'محطة الوقود','المتحف','الجامعة','المخبز','المسبح','محطة الأتوبيس'
];
const mention = jid => '@' + String(jid).split('@')[0].split(':')[0];
const shuffled = list => [...list].sort(() => Math.random() - 0.5);

function clearTimers(game) {
  clearTimeout(game.registrationTimer);
  clearTimeout(game.discussionTimer);
  clearTimeout(game.wordTimer);
}

function participantList(game) {
  return [...game.players].map((id, i) => `${i + 1}️⃣ ${mention(id)}`).join('\n');
}

async function finishWordVote(sock, jid, game) {
  if (games.get(jid) !== game) return;
  const counts = new Map();
  for (const choice of game.wordVotes.values()) counts.set(choice, (counts.get(choice) || 0) + 1);
  const max = Math.max(0, ...counts.values());
  const winners = [...counts].filter(([, count]) => count === max).map(([choice]) => choice);
  const correct = winners.includes(game.secret);
  const result = correct ? 'تم اختيار الكلمة السرية!' : 'لم يتم اختيار الكلمة السرية.';
  await sock.sendMessage(jid, {
    text: [
      '🔓 ═══ كشف سر الجولة ═══',
      `🔐 الكلمة السرية: *${game.secret}*`,
      `🗳️ نتيجة اختيار الكلمة: ${result}`,
      '📋 الاختيارات:',
      ...game.wordOptions.map((word, i) => `${i + 1}️⃣ ${word}`),
      '🌌 WABAM'
    ].join('\n')
  });
  const db = getDB();
  const spyUser = getUser(game.spy);
  if (correct) spyUser.wallet = (Number(spyUser.wallet) || 0) + 20;
  else {
    for (const id of game.players) {
      if (id !== game.spy) {
        const user = getUser(id);
        user.wallet = (Number(user.wallet) || 0) + 20;
        db.users[id] = user;
      }
    }
  }
  db.users[game.spy] = spyUser;
  saveDB(db);
  games.delete(jid);
}

async function revealSpy(sock, jid, game) {
  if (games.get(jid) !== game || game.phase !== 'discussion') return;
  game.phase = 'word';
  const counts = new Map();
  for (const vote of game.votes.values()) counts.set(vote, (counts.get(vote) || 0) + 1);
  const max = Math.max(0, ...counts.values());
  const leaders = [...counts].filter(([, count]) => count === max).map(([id]) => id);
  const selected = leaders.length ? leaders.map(mention).join('، ') : 'لم يصوّت أحد';
  const spyCaught = leaders.includes(game.spy);
  await sock.sendMessage(jid, {
    text: [
      '🕵️ ═══ نتيجة التصويت ═══',
      `👥 الجاسوس الحقيقي: ${mention(game.spy)}`,
      `🗳️ اختيار اللاعبين: ${selected}`,
      spyCaught ? '🎉 تم كشف الجاسوس!' : '😈 لم ينجح اللاعبون في اختيار الجاسوس.',
      '',
      '🔐 الآن اختاروا الكلمة السرية من القائمة التالية:',
      ...game.wordOptions.map((word, i) => `${i + 1}️⃣ ${word}`),
      '',
      '📩 اكتب رقم الكلمة من القائمة مباشرة.',
      '⏳ مدة اختيار الكلمة: دقيقة واحدة.'
    ].join('\n'),
    mentions: [...game.players, game.spy]
  });
  game.wordTimer = setTimeout(() => {
    finishWordVote(sock, jid, game).catch(error => console.error('Spy word result:', error));
  }, WORD_VOTE_MS);
}

async function beginDiscussion(sock, jid, game) {
  if (games.get(jid) !== game || game.phase !== 'registration') return;
  if (game.players.size < 3) {
    games.delete(jid);
    await sock.sendMessage(jid, { text: '❌ لم يكتمل عدد اللاعبين. لعبة الجاسوس تحتاج 3 مشاركين على الأقل.' });
    return;
  }
  const players = [...game.players];
  game.spy = players[Math.floor(Math.random() * players.length)];
  game.secret = LOCATIONS[Math.floor(Math.random() * LOCATIONS.length)];
  game.wordOptions = shuffled([game.secret, ...shuffled(LOCATIONS.filter(x => x !== game.secret)).slice(0, 4)]);
  game.phase = 'discussion';
  game.votes.clear();
  let privateFailures = 0;
  for (const player of players) {
    const isSpy = player === game.spy;
    try {
      await sock.sendMessage(player, {
        text: isSpy
          ? '🕵️ أنت الجاسوس! لا تعرف الكلمة السرية. حاول اكتشافها من كلام اللاعبين دون أن يكشفوك.'
          : `🎭 أنت لاعب عادي! الكلمة السرية هي: *${game.secret}*\nحافظ على سريتها وحاول اكتشاف الجاسوس.`
      });
    } catch { privateFailures++; }
  }
  const list = participantList(game);
  await sock.sendMessage(jid, {
    text: [
      '🕵️ ═══ بدأت لعبة الجاسوس ═══',
      '🎭 تم توزيع الأدوار في الخاص.',
      '👥 المشاركون:',
      list,
      '',
      '🗣️ اسألوا بعض أسئلة عن المكان دون ذكر اسمه.',
      '🗳️ اختاروا الجاسوس بكتابة رقم المشارك من القائمة مباشرة:',
      '⏳ مدة الأسئلة والتصويت: 5 دقائق.',
      privateFailures ? `⚠️ تعذر إرسال الدور الخاص إلى ${privateFailures} لاعب/لاعبين؛ تأكدوا أن البوت يستطيع مراسلتهم.` : ''
    ].filter(Boolean).join('\n'),
    mentions: players
  });
  game.discussionTimer = setTimeout(() => {
    revealSpy(sock, jid, game).catch(error => console.error('Spy reveal:', error));
  }, DISCUSSION_MS);
}

export async function startSpy(sock, m) {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: '🕵️ لعبة الجاسوس متاحة داخل المجموعات فقط.' });
    return true;
  }
  if (games.has(jid)) {
    await sock.sendMessage(jid, { text: '⚠️ توجد جولة جاسوس جارية بالفعل في هذه المجموعة.' });
    return true;
  }
  const game = { owner: m.key.participant || jid, players: new Set(), votes: new Map(), wordVotes: new Map(), phase: 'registration' };
  games.set(jid, game);
  await sock.sendMessage(jid, {
    text: '🕵️ ═══ WABAM — لعبة الجاسوس ═══\n👥 اكتب «تم» للاشتراك في الجولة.\n⏳ التسجيل لمدة دقيقة واحدة.\n🎭 تحتاج اللعبة إلى 3 لاعبين على الأقل.'
  });
  game.registrationTimer = setTimeout(() => {
    beginDiscussion(sock, jid, game).catch(error => console.error('Spy start:', error));
  }, REGISTER_MS);
  return true;
}

export async function spyMessage(sock, m, text) {
  const jid = m.key.remoteJid;
  const game = games.get(jid);
  if (!game || !text) return false;
  const who = m.key.participant || jid;
  const value = text.trim();

  if (game.phase === 'registration' && value === 'تم') {
    if (game.players.has(who)) {
      await sock.sendMessage(jid, { text: '✅ أنت مسجل بالفعل في لعبة الجاسوس.' });
      return true;
    }
    game.players.add(who);
    await sock.sendMessage(jid, {
      text: `✅ تم تسجيل ${mention(who)} في لعبة الجاسوس.\n👥 عدد المشاركين: ${game.players.size}`,
      mentions: [who]
    });
    return true;
  }

  if (game.phase === 'discussion' && /^\d+$/.test(value)) {
    if (game.phase !== 'discussion') return true;
    if (!game.players.has(who)) {
      await sock.sendMessage(jid, { text: '⛔ التصويت للمشاركين المسجلين فقط.' });
      return true;
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > game.players.size) {
      await sock.sendMessage(jid, { text: 'اكتب رقمًا صحيحًا من قائمة المشاركين.' });
      return true;
    }
    const target = [...game.players][number - 1];
    if (target === who) {
      await sock.sendMessage(jid, { text: '⚠️ لا يمكنك التصويت لنفسك.' });
      return true;
    }
    game.votes.set(who, target);
    await sock.sendMessage(jid, { text: `🗳️ تم تسجيل تصويتك لـ ${mention(target)}.`, mentions: [target] });
    return true;
  }

  if (game.phase === 'word' && /^\d+$/.test(value)) {
    if (game.phase !== 'word') return true;
    if (!game.players.has(who)) {
      await sock.sendMessage(jid, { text: '⛔ اختيار الكلمة للمشاركين فقط.' });
      return true;
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1 || number > game.wordOptions.length) {
      await sock.sendMessage(jid, { text: 'اكتب رقمًا من 1 إلى 5 حسب قائمة الكلمات.' });
      return true;
    }
    game.wordVotes.set(who, game.wordOptions[number - 1]);
    await sock.sendMessage(jid, { text: '🔐 تم تسجيل اختيارك للكلمة.' });
    return true;
  }
  return false;
}


export function endSpy(jid, requester) {
  const game = games.get(jid);
  if (!game) return 'not-found';
  if (requester && requester !== game.owner) return 'denied';
  clearTimers(game);
  games.delete(jid);
  return 'ended';
}
