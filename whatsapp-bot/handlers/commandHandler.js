import { generalCommand } from '../commands/general.js';
import { groupFeaturesCommand } from '../commands/groupFeatures.js';
import { adminCommand } from '../commands/admin.js';
import { moderationCommand } from '../commands/moderation.js';
import { economyCommand } from '../commands/economy.js';
import { rankCommand } from '../commands/ranks.js';
import { animeCommand } from '../commands/anime.js';
import { gamesCommand } from '../commands/games.js';
import { ownerTools } from '../system/ownerTools.js';
import { marriageCommand } from '../system/marriage.js';
import { createBroadcast } from '../system/broadcast.js';
import { isDeveloper } from '../utils/permissions.js';
import { aiCommand, aiMessage } from '../system/ai.js';
import { competitionCommand } from '../system/competition.js';

export async function commandHandler(sock, m, text) {
  if (!text.startsWith('.')) {
    if (await competitionCommand(sock, m, text)) return true;
    if (await aiMessage(sock, m, text)) return true;
    if (await groupFeaturesCommand(sock, m, text)) return true;
    return false;
  }
  const jid = m.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || sock.user?.id || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  // الأوامر في المحادثات الخاصة للمطورين فقط؛ تظل أوامر المجموعات خاضعة لصلاحياتها المعتادة.
  const privateCommand = text.trim().split(/\s+/)[0];
  const publicPrivateCommands = ['.بروفايل', '.لقبي', '.معلومات', '.الباقات', '.صلاه', '.مواقيت', '.تذكير', '.قرآن', '.قران', '.المصحف', '.تفسير', '.دعاء', '.ادعية', '.أدعية', '.حديث', '.احاديث', '.أحاديث', '.سوره', '.سورة', '.صوت', '.ص', '.فيديو', '.فديو', '.ف', '.وسائط', '.و'];
  const privateHelpCommands = ['.اوامر', '.الأوامر', '.الاوامر', '.رئيسيه', '.رئيسية', '.حاله'];
  const allowedPrivateCommand = publicPrivateCommands.includes(privateCommand) || text.trim() === '.تفسير قرآن' || text.trim() === '.تفسير قران' || text.trim() === '.الباقات المتوفرة' || text.trim() === '.الانظمة الي في الباقة' || text.trim() === '.الأنظمة الي في الباقة' || text.trim() === '.الانظمة في الباقة' || text.trim() === '.دعاء عشوائي';
  const allowedPrivateHelp = process.env.BOT_ROLE !== 'relay' && privateHelpCommands.includes(privateCommand);
  if (!jid.endsWith('@g.us') && !isDeveloper(sender) && !allowedPrivateCommand && !allowedPrivateHelp) {
    await sock.sendMessage(jid, { text: '⛔ أوامر WABAM في الخاص متاحة للمطور فقط. استخدم الأوامر داخل المجموعة حسب صلاحياتك.' }, { quoted: m });
    return true;
  }
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.نشر') {
    const jid = m.key.remoteJid;
    const sender = m.key.participant || jid;
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر النشر للمطورين فقط.' });
      return true;
    }
    const body = trimmed.slice('.نشر'.length).trim();
    if (!body) {
      await sock.sendMessage(jid, { text: '📢 اكتب الرسالة بعد الأمر مباشرة.\nمثال: .نشر إعلان جديد للجميع' });
      return true;
    }
    await createBroadcast(body, {
      sender: String(sender),
      source: String(jid)
    });
    await sock.sendMessage(jid, { text: '✅ تم استلام رسالة النشر. سيقوم كل رقم واتساب بإرسالها إلى جميع المجموعات الموجودة لديه.' });
    return true;
  }

  if (await competitionCommand(sock, m, text)) return true;
  // islamicMessage already runs once in messageHandler so numeric menu replies
  // are handled before command routing. Do not invoke it a second time here.
  if (await aiCommand(sock, m, text)) return true;

  const handlers = [
    () => adminCommand(sock, m, text),
    () => moderationCommand(sock, m, text),
    () => groupFeaturesCommand(sock, m, text),
    () => ownerTools(sock, m, text),
    () => economyCommand(sock, m, text),
    () => rankCommand(sock, m, text),
    () => animeCommand(sock, m, text),
    () => gamesCommand(sock, m, text),
    () => marriageCommand(sock, m, ({ 'الزواج': 'زواج', 'الطلاق': 'طلاق' })[cmd.slice(1)] || cmd.slice(1)),
    () => generalCommand(sock, m, text)
  ];
  for (const handler of handlers) if (await handler()) return true;
  // تجاهل الرسائل العادية والأوامر غير المعروفة بصمت، دون فرض فتح القائمة الرئيسية.
  return false;
}
