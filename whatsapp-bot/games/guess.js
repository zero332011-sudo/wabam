import fs from 'node:fs';
import path from 'node:path';
import { getTargetJid, normalizeAnswer } from '../utils/helpers.js';
import { getDB, getUser, saveDB } from '../database/db.js';
import { sendGameCard } from './controls.js';

const games = new Map();
const REGISTRATION_MS = 60_000;
const ROUND_MS = 30_000;
const HEARTS = 3;
const WIN_REWARD = 20;
const aliasesPath = path.resolve('./whatsapp-bot/anime/guessAliases.json');
const imagesPath = path.resolve('./whatsapp-bot/anime/images');

const clues = {
  'غوجو': 'ساحر من Jujutsu Kaisen، معروف بعينيه وتقنية اللانهاية.',
  'غوكو': 'محارب سايان من Dragon Ball، يعشق القتال والتحديات.',
  'تانجيىو': 'بطل Demon Slayer الذي يحمل سيفًا أسود ويرتدي قرط hanafuda.',
  'سوكونا': 'ملك اللعنات في Jujutsu Kaisen.',
  'نيزوكو': 'أخت البطل في Demon Slayer وتتحول إلى شيطان.',
  'كيلوي': 'صديق غون من Hunter x Hunter وينتمي لعائلة قتلة.',
  'موزان': 'الخصم الرئيسي في Demon Slayer.',
  'زينيتسو': 'صائد شياطين يستخدم تنفس الرعد.',
  'نوبارا': 'ساحرة من Jujutsu Kaisen تستخدم المطرقة والمسامير.',
  'يوجي': 'طالب يبتلع إصبع سوكونا في بداية Jujutsu Kaisen.',
  'يوتا': 'ساحر من Jujutsu Kaisen مرتبط بريكا.',
  'غيتو': 'ساحر سابق في Jujutsu Kaisen يستطيع التحكم باللعنات.',
  'رينغوكو': 'هاشيرا اللهب في Demon Slayer.',
  'ترانكس': 'سايان من المستقبل في Dragon Ball.',
  'جيرين': 'مقاتل قوي من الكون 11 في Dragon Ball Super.',
  'فريزا': 'أحد أشهر أعداء غوكو في Dragon Ball.',
  'توجي': 'مقاتل من عائلة زينين في Jujutsu Kaisen.',
  'نانامي': 'ساحر يعمل بأسلوب النسبة في Jujutsu Kaisen.',
  'شينوبو': 'هاشيرا الحشرة في Demon Slayer.',
  'غيو': 'هاشيرا الماء في Demon Slayer.'
};

function loadAliases() {
  try {
    const value = JSON.parse(fs.readFileSync(aliasesPath, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}
function normalizeAlias(value) {
  return normalizeAnswer(String(value || '')).replace(/\s+/g, ' ').trim();
}
function getPool() {
  const aliases = loadAliases();
  const seen = new Set();
  return Object.entries(aliases).map(([key, values]) => {
    const image = path.join(imagesPath, key + '.jpg');
    const uniqueValues = [...new Map((Array.isArray(values) ? values : []).map(value => [normalizeAlias(value), String(value).trim()]).filter(([normalized, value]) => normalized && value)).values()];
    return [key, uniqueValues, image];
  }).filter(([key, values, image]) => {
    const normalizedKey = normalizeAlias(key);
    if (!clues[key] || !values.length || seen.has(normalizedKey) || !fs.existsSync(image)) return false;
    seen.add(normalizedKey);
    return true;
  });
}
function heartsLine(game) {
  return [...game.participants].map(id => {
    const count = Math.max(0, game.hearts[id] || 0);
    return '@' + id.split('@')[0] + ' ' + '🔥'.repeat(count) + '🖤'.repeat(HEARTS - count);
  }).join('\n');
}
async function finish(sock, jid, game, winner) {
  clearTimeout(game.timer);
  clearTimeout(game.registrationTimer);
  games.delete(jid);
  await sock.sendMessage(jid, {
    text: `🏆 ═══ بطل لعبة لهب ═══\n👑 الفائز: @${winner.split('@')[0]}\n🔥 القلوب المتبقية: ${game.hearts[winner] || 0}\n🎉 أنت آخر لاعب متبقٍ!\n🌌 ═══════════════`,
    mentions: [winner]
  });
}
async function nextRound(sock, jid, game) {
  if (games.get(jid) !== game) return;
  game.resolving = false;
  if (game.round > 0 && game.participants.size <= 1) {
    const winner = [...game.participants][0];
    if (winner) return finish(sock, jid, game, winner);
    clearTimeout(game.timer); games.delete(jid);
    await sock.sendMessage(jid, { text: '☠️ انتهت اللعبة بعد خروج جميع المشاركين.' });
    return;
  }
  const pool = getPool();
  if (!pool.length) {
    games.delete(jid);
    await sock.sendMessage(jid, { text: '❌ لا توجد قائمة شخصيات في anime/guessAliases.json.' });
    return;
  }
  const available = pool.filter(([key]) => !game.used.has(key));
  const [key, values] = (available.length ? available : pool)[Math.floor(Math.random() * (available.length ? available : pool).length)];
  game.used.add(key);
  game.answer = new Set([key, ...values].map(normalizeAnswer).filter(Boolean));
  game.answerName = values[0] || key;
  game.round++;
  const clue = clues[key] || 'شخصية أنمي معروفة. اكتب اسمها بالعربية أو الإنجليزية.';
  await sendGameCard(sock, jid, {
    title: '🎯 لعبة لهب — الجولة ' + game.round,
    subtitle: 'اختبر معلوماتك في الأنمي',
    lines: ['🧩 التلميح: ' + clue, '⏳ أمامكم 30 ثانية. اكتب اسم الشخصية.', '🔥 القلوب الحالية:', ...[...game.participants].map(id => '@' + id.split('@')[0] + ' ' + '🔥'.repeat(Math.max(0, game.hearts[id] || 0)))],
    buttons: [{ label: 'انسحاب', id: '.انسحب' }, { label: 'إنهاء اللعبة', id: '.انهاء' }],
    mentions: [...game.participants]
  });
  clearTimeout(game.timer);
  game.timer = setTimeout(async () => {
    if (games.get(jid) !== game) return;
    await sock.sendMessage(jid, {
      text: `⏰ انتهى وقت الجولة!\n✅ الإجابة الصحيحة: ${game.answerName}\n🔥 لم يتم خصم قلوب لأن لا أحد أجاب إجابة صحيحة.\n\n${heartsLine(game)}`,
      mentions: [...game.participants]
    });
    await nextRound(sock, jid, game);
  }, ROUND_MS);
}

export async function startGuess(sock, m, invitedTargets = []) {
  const jid = m.key.remoteJid;
  if (!jid.endsWith('@g.us')) {
    await sock.sendMessage(jid, { text: '🎯 لعبة لهب متاحة داخل المجموعات فقط.' });
    return true;
  }
  if (games.has(jid)) {
    await sock.sendMessage(jid, { text: '⚠️ توجد لعبة لهب جارية بالفعل في هذه المجموعة.' });
    return true;
  }
  const owner = m.key.participant || jid;
  const targets = [...new Set((Array.isArray(invitedTargets) ? invitedTargets : [invitedTargets]).filter(x => x && x !== owner))];
  if (!targets.length) {
    await sock.sendMessage(jid, { text: '🎯 اكتب .لهب مع منشن لاعب أو أكثر. كل من تم منشنه يستطيع الانضمام بكتابة «تم».' });
    return true;
  }
  const game = {
    owner, invited: new Set(targets), active: false,
    participants: new Set([owner]), eliminated: new Set(),
    everHadOpponent: false, hearts: { [owner]: HEARTS },
    used: new Set(), round: 0, answer: new Set(),
    timer: null, registrationTimer: null, resolving: false,
    pendingElimination: null
  };
  games.set(jid, game);
  await sendGameCard(sock, jid, {
    title: '🎯 فتح التسجيل في لعبة لهب',
    subtitle: 'التسجيل لمدة دقيقة واحدة',
    lines: ['👑 المنظم: @' + owner.split('@')[0], '📣 اللاعبون المدعوون: ' + targets.map(x => '@' + x.split('@')[0]).join('، '), 'اضغط «انضمام» للمشاركة.'],
    buttons: [{ label: 'انضمام', id: 'تم' }, { label: 'انسحاب', id: '.انسحب' }],
    mentions: [owner, ...targets]
  });
  game.registrationTimer = setTimeout(async () => {
    if (games.get(jid) !== game) return;
    game.active = true;
    if (!game.everHadOpponent) {
      games.delete(jid);
      await sock.sendMessage(jid, { text: '⏰ انتهى التسجيل ولم ينضم لاعب آخر، لذلك أُلغيت اللعبة.' });
      return;
    }
    await sock.sendMessage(jid, {
      text: `🚀 بدأ التحدي!\n👥 عدد المشاركين: ${game.participants.size}\n🔥 لكل لاعب 3 قلوب.\n🏆 الإجابة الصحيحة تمنح 20 ج، وبعدها يختار الفائز لاعبًا واحدًا ليخسر قلبًا.`,
      mentions: [...game.participants]
    });
    await nextRound(sock, jid, game);
  }, REGISTRATION_MS);
  return true;
}

export async function guessMessage(sock, m, text) {
  const jid = m.key.remoteJid, game = games.get(jid), who = m.key.participant || jid;
  if (!game || !text || text.startsWith('.')) return false;

  if (game.pendingElimination) {
    const pending = game.pendingElimination;
    if (who !== pending.winner) return true;
    const target = getTargetJid(m) || (game.participants.has(text.trim()) ? text.trim() : null);
    if (!target) {
      await sock.sendMessage(jid, { text: '🎯 اعمل منشن للاعب واحد من المشاركين لاختيار من يخسر قلبًا.' });
      return true;
    }
    if (target === pending.winner || !game.participants.has(target)) {
      await sock.sendMessage(jid, { text: '⛔ اختار لاعبًا مشاركًا آخر، ولا تختار نفسك.' });
      return true;
    }
    game.pendingElimination = null;
    game.hearts[target] = Math.max(0, (game.hearts[target] ?? HEARTS) - 1);
    if (game.hearts[target] <= 0) {
      game.participants.delete(target);
      game.eliminated.add(target);
    }
    const db = getDB();
    const winnerUser = getUser(pending.winner);
    winnerUser.wallet = (Number(winnerUser.wallet) || 0) + WIN_REWARD;
    db.users[pending.winner] = winnerUser;
    saveDB(db);
    await sock.sendMessage(jid, {
      text: `🏆 @${pending.winner.split('@')[0]} أجاب إجابة صحيحة: *${pending.answerName}*\n💰 حصل على ${WIN_REWARD} ج.\n🔥 تم خصم قلب واحد من @${target.split('@')[0]} باختيار الفائز فقط.\n\n🔥 القلوب المتبقية:\n${heartsLine(game)}`,
      mentions: [...new Set([...game.participants, pending.winner, target])]
    });
    await nextRound(sock, jid, game);
    return true;
  }

  if (text.trim() === 'تم' && !game.active && game.invited.has(who)) {
    if (game.eliminated.has(who) || game.participants.has(who)) return true;
    game.participants.add(who);
    game.hearts[who] = HEARTS;
    game.everHadOpponent = true;
    await sock.sendMessage(jid, { text: `✅ انضم @${who.split('@')[0]} للعبة لهب. 🔥🔥🔥`, mentions: [who] });
    return true;
  }
  if (text.trim() === 'تم' && game.active && !game.participants.has(who) && game.invited.has(who)) {
    await sock.sendMessage(jid, { text: '⏰ انتهى التسجيل، لا يمكن الانضمام الآن.' });
    return true;
  }
  if (!game.active || game.resolving || !game.participants.has(who)) return false;

  if (game.answer.has(normalizeAnswer(text))) {
    game.resolving = true;
    clearTimeout(game.timer);
    const candidates = [...game.participants].filter(id => id !== who);
    if (candidates.length) {
      game.pendingElimination = { winner: who, answerName: game.answerName };
      await sendGameCard(sock, jid, {
        title: '🏆 إجابة صحيحة!',
        subtitle: 'اختر لاعبًا يخسر قلبًا واحدًا',
        lines: ['الإجابة: ' + game.answerName, 'الفائز: @' + who.split('@')[0], 'الجائزة بعد الاختيار: ' + WIN_REWARD + ' ج'],
        options: [...game.participants].filter(id => id !== who).map(id => ({ title: '@' + id.split('@')[0], description: 'اختيار هذا اللاعب لخصم قلب', id })),
        mentions: [...game.participants]
      });
      return true;
    }
    const db = getDB(), user = getUser(who);
    user.wallet = (Number(user.wallet) || 0) + WIN_REWARD;
    saveDB(db);
    await sock.sendMessage(jid, { text: `🏆 إجابة صحيحة يا @${who.split('@')[0]}!\n💰 حصلت على ${WIN_REWARD} ج.\n🎉 أنت اللاعب الوحيد المتبقي!`, mentions: [who] });
    await finish(sock, jid, game, who);
    return true;
  }
  // الإجابات الخاطئة لا تخصم قلوبًا تلقائيًا ولا تُنشئ ردودًا متلاحقة.
  return true;
}

export async function leaveGuess(sock, m) {
  const jid = m.key.remoteJid, game = games.get(jid), who = m.key.participant || jid;
  if (!game || !game.participants.has(who)) return false;
  game.participants.delete(who); game.eliminated.add(who); delete game.hearts[who];
  await sock.sendMessage(jid, { text: `🚪 @${who.split('@')[0]} انسحب من لعبة لهب.`, mentions: [who] });
  if (game.active && game.participants.size <= 1) await nextRound(sock, jid, game);
  return true;
}
export async function stopGuess(sock, m) {
  const jid = m.key.remoteJid, game = games.get(jid), who = m.key.participant || jid;
  if (!game) return false;
  if (who !== game.owner) {
    await sock.sendMessage(jid, { text: '⛔ منظم اللعبة فقط يستطيع إنهاءها.' });
    return true;
  }
  clearTimeout(game.timer); clearTimeout(game.registrationTimer); games.delete(jid);
  await sock.sendMessage(jid, { text: '🛑 أنهى منظم اللعبة تحدي لهب.' });
  return true;
}
export async function addGuessParticipant(sock, m, target) {
  const jid = m.key.remoteJid, game = games.get(jid), sender = m.key.participant || jid;
  if (!game) return false;
  if (sender !== game.owner) {
    await sock.sendMessage(jid, { text: '⛔ منظم اللعبة فقط يستطيع إضافة مشاركين.' });
    return true;
  }
  const targets = [...new Set((Array.isArray(target) ? target : [target]).filter(Boolean))];
  if (!targets.length) {
    await sock.sendMessage(jid, { text: '👤 اعمل منشن للاعب أو أكثر، أو رد على رسالته بالأمر .مشارك.' });
    return true;
  }
  if (game.active) {
    await sock.sendMessage(jid, { text: '⏰ انتهى التسجيل بالفعل، لا يمكن إضافة لاعبين الآن.' });
    return true;
  }
  const added = [];
  for (const id of targets) {
    if (id !== game.owner && !game.eliminated.has(id) && !game.participants.has(id)) {
      game.invited.add(id);
      added.push(id);
    }
  }
  await sock.sendMessage(jid, { text: added.length ? '📩 تمت دعوة اللاعبين التاليين، وكل واحد يكتب «تم» للانضمام:\n' + added.map(id => '@' + id.split('@')[0]).join('، ') : 'ℹ️ لم تتم إضافة لاعبين جدد.', mentions: added });
  return true;
}
export function endGuess(jid, requester) {
  const game = games.get(jid);
  if (!game) return 'not-found';
  if (requester && requester !== game.owner) return 'denied';
  clearTimeout(game.timer);
  clearTimeout(game.registrationTimer);
  games.delete(jid);
  return 'ended';
}
