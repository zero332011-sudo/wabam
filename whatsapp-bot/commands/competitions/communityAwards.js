import { getDB, saveDB } from '../../database/db.js';

const TIME_ZONE = process.env.TIMEZONE || 'Africa/Cairo';
const DAILY_HOUR = Number(process.env.AWARD_DAILY_HOUR ?? 23);
const DAILY_MINUTE = Number(process.env.AWARD_DAILY_MINUTE ?? 59);
const TICK_MS = 30_000;

function localParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(x => x.type !== 'literal').map(x => [x.type, x.value]));
}
function dateKey(p) { return p.year + '-' + p.month + '-' + p.day; }
function sortMembers(bucket) {
  return Object.entries(bucket?.members || {}).sort((a, b) => b[1] - a[1]);
}
function mentionLabel(jid) { return '@' + String(jid).split('@')[0].split(':')[0]; }

async function participatingCommunityGroups(sock) {
  const all = await sock.groupFetchAllParticipating();
  const groups = Object.values(all || {});
  const communityIds = new Set(groups.filter(g => g.isCommunity).map(g => g.id));
  return groups.filter(g => g.id?.endsWith('@g.us') && g.linkedParent &&
    (communityIds.size === 0 || communityIds.has(g.linkedParent)));
}

async function sendDailyAwards(sock, groups, day, state) {
  let complete = true;
  for (const group of groups) {
    if (state.dailySent[group.id] === day) continue;
    const ranking = sortMembers(getDB().messageStats?.[group.id]?.daily?.[day]);
    if (!ranking.length) {
      state.dailySent[group.id] = day;
      saveDB(getDB());
      continue;
    }
    const [winner, count] = ranking[0];
    try {
      await sock.sendMessage(group.id, {
        text: [
          '🏅 نتيجة نشاط اليوم',
          '👥 المجموعة: ' + (group.subject || group.id),
          '🥇 الفائز: ' + mentionLabel(winner),
          '💬 عدد رسائله: ' + count,
          '💰 الجائزة: 100 ج',
          '✅ تمت إضافة الجائزة إلى محفظة الفائز.'
        ].join('\n'),
        mentions: [winner]
      });
      const db = getDB();
      db.users[winner] ||= { jid: winner, nickname: 'عضو جديد', rank: 1, bank: 40, wallet: 0, hearts: 3, warnings: 0 };
      db.users[winner].wallet = (Number(db.users[winner].wallet) || 0) + 100;
      state.dailySent[group.id] = day;
      saveDB(db);
    } catch (error) {
      complete = false;
      console.error('تعذر إرسال جائزة اليوم إلى ' + group.id + ':', error?.message || error);
    }
  }
  return complete;
}

export function startCommunityAwards(sock) {
  let running = false;
  const tick = async () => {
    if (running) return;
    const now = localParts();
    const today = dateKey(now);
    const minuteOfDay = Number(now.hour) * 60 + Number(now.minute);
    const dailyTarget = DAILY_HOUR * 60 + DAILY_MINUTE;
    const db = getDB();
    db.communityAwards ||= {};
    db.communityAwards.dailySent ||= {};
    const state = db.communityAwards;
    const dailyDue = minuteOfDay >= dailyTarget && state.lastDailyRun !== today;
    if (!dailyDue) return;

    running = true;
    try {
      const groups = await participatingCommunityGroups(sock);
      if (!groups.length) {
        console.warn('لم يتم العثور على مجموعات مرتبطة بمجتمع؛ ستتم إعادة المحاولة لاحقًا.');
        return;
      }
      if (await sendDailyAwards(sock, groups, today, state)) state.lastDailyRun = today;
      saveDB(db);
    } catch (error) {
      console.error('تعذر إرسال جوائز المجتمع اليومية:', error?.stack || error);
    } finally {
      running = false;
    }
  };
  tick().catch(error => console.error('Daily community awards scheduler:', error));
  const timer = setInterval(() => tick().catch(error =>
    console.error('Daily community awards scheduler:', error)), TICK_MS);
  timer.unref?.();
  console.log('🏆 نظام الجوائز اليومية جاهز — ' + String(DAILY_HOUR).padStart(2, '0') + ':' +
    String(DAILY_MINUTE).padStart(2, '0') + ' (' + TIME_ZONE + ')');
  return () => clearInterval(timer);
}
