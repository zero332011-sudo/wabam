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

const pendingBroadcastSelections = new Map();
const digitsOnly = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');

export async function commandHandler(sock, m, text) {
  const jid = m.key.remoteJid;
  const sender = jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || sock.user?.id || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  const pendingKey = String(sock.user?.id || process.env.INSTANCE_NUMBER || 'default') + ':' + String(sender) + ':' + String(jid);
  const pendingBroadcast = pendingBroadcastSelections.get(pendingKey);
  if (pendingBroadcast && !String(text).trim().startsWith('.')) {
    const rawIndex = String(text).trim().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    if (/^\d+$/.test(rawIndex)) {
      const isRootDeveloper = digitsOnly(sender).slice(-10) === digitsOnly(process.env.DEVELOPER_NUMBER).slice(-10);
      if (rawIndex === '0' && isRootDeveloper) {
        pendingBroadcastSelections.delete(pendingKey);
        await createBroadcast(pendingBroadcast.body, { sender: String(sender), source: String(jid) });
        await sock.sendMessage(jid, { text: '> ✅ تم اختيار النشر العام. سيتم الإرسال إلى جروبات كل نسخ WABAM المرتبطة.' }, { quoted: m });
        return true;
      }
      const selected = pendingBroadcast.groups[Number(rawIndex) - 1];
      pendingBroadcastSelections.delete(pendingKey);
      if (!selected) {
        await sock.sendMessage(jid, { text: '> ⚠️ الرقم غير موجود في القائمة. اكتب .نشر من جديد.' }, { quoted: m });
        return true;
      }
      const instanceNumber = String(process.env.INSTANCE_NUMBER || digitsOnly(sock.user?.id));
      await createBroadcast(pendingBroadcast.body, {
        sender: String(sender), source: String(jid), targetGroup: selected.id,
        targetInstanceNumber: instanceNumber
      });
      await sock.sendMessage(jid, { text: '> ✅ تم تحديد جروب: ' + selected.name + '\n> 📢 سيتم النشر في هذا الجروب فقط من رقم البوت الحالي.' }, { quoted: m });
      return true;
    }
  }
  if (!text.startsWith('.')) {
    if (await competitionCommand(sock, m, text)) return true;
    if (await aiMessage(sock, m, text)) return true;
    if (await groupFeaturesCommand(sock, m, text)) return true;
    return false;
  }
  // الأوامر في المحادثات الخاصة للمطورين فقط؛ تظل أوامر المجموعات خاضعة لصلاحياتها المعتادة.
  const privateCommand = text.trim().split(/\s+/)[0];
  const publicPrivateCommands = ['.بروفايل', '.لقبي', '.معلومات', '.معلومات المطور', '.الباقات', '.صلاه', '.مواقيت', '.تذكير', '.قرآن', '.قران', '.المصحف', '.تفسير', '.دعاء', '.ادعية', '.أدعية', '.حديث', '.احاديث', '.أحاديث', '.سوره', '.سورة', '.صوت', '.ص', '.فيديو', '.فديو', '.ف', '.وسائط', '.و'];
  const privateHelpCommands = ['.اوامر', '.الأوامر', '.الاوامر', '.رئيسيه', '.رئيسية', '.حاله', '.المطور'];
  const allowedPrivateCommand = publicPrivateCommands.includes(privateCommand) || text.trim() === '.تفسير قرآن' || text.trim() === '.تفسير قران' || text.trim() === '.الباقات المتوفرة' || text.trim() === '.الانظمة الي في الباقة' || text.trim() === '.الأنظمة الي في الباقة' || text.trim() === '.الانظمة في الباقة' || text.trim() === '.دعاء عشوائي';
  const allowedPrivateHelp = privateHelpCommands.includes(privateCommand);
  if (!jid.endsWith('@g.us') && !isDeveloper(sender) && !allowedPrivateCommand && !allowedPrivateHelp) {
    await sock.sendMessage(jid, { text: '⛔ أوامر WABAM في الخاص متاحة للمطور فقط. استخدم الأوامر داخل المجموعة حسب صلاحياتك.' }, { quoted: m });
    return true;
  }
  const trimmed = text.trim();
  const cmd = trimmed.split(/\s+/)[0];

  if (cmd === '.نشر') {
    if (!isDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '> ⛔ أمر النشر متاح لمالك هذه النسخة والمطور المعتمد فقط.' }, { quoted: m });
      return true;
    }
    const body = trimmed.slice('.نشر'.length).trim();
    if (!body) {
      await sock.sendMessage(jid, { text: '> 📢 اكتب نص الإعلان بعد الأمر.\n> مثال: .نشر إعلان جديد' }, { quoted: m });
      return true;
    }
    let participating;
    try { participating = await sock.groupFetchAllParticipating(); }
    catch {
      await sock.sendMessage(jid, { text: '> ❌ تعذر جلب قائمة الجروبات حاليًا. حاول مرة أخرى لاحقًا.' }, { quoted: m });
      return true;
    }
    const groups = Object.entries(participating || {}).filter(([id]) => id.endsWith('@g.us'))
      .map(([id, meta]) => ({ id, name: String(meta.subject || id).slice(0, 80) }));
    if (!groups.length) {
      await sock.sendMessage(jid, { text: '> ⚠️ لا يوجد أي جروب مرتبط بهذا الرقم.' }, { quoted: m });
      return true;
    }
    pendingBroadcastSelections.set(pendingKey, { body, groups });
    const list = groups.map((group, index) => (index + 1) + ' - ' + group.name).join('\n');
    const isRootDeveloper = digitsOnly(sender).slice(-10) === digitsOnly(process.env.DEVELOPER_NUMBER).slice(-10);
    await sock.sendMessage(jid, {
      text: '> 📢 اختر جروب النشر:\n\n' + (isRootDeveloper ? '0 - كل جروبات نسخ WABAM المرتبطة\n' : '') + list +
        '\n\n> أرسل رقم الجروب فقط. مالك النسخة الثانوية يختار من جروبات نسخته فقط.'
    }, { quoted: m });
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
