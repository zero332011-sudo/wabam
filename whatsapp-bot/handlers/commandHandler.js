import { recordFailure } from '../commands/developer/failureHistory.js';
import { publicSiteUrl } from '../../src/public-url.js';
import { messageEditor, editedSocket } from '../commands/developer/messageEditor.js';
import { extraUtilityCommand } from '../commands/main/extraUtilityCommands.js';
import { generalCommand, isRetiredSonLegacyCommand, sonLegacySectionMenuCommand } from '../commands/main/general.js';
import { catalogCommand } from '../commands/main/catalogCommands.js';
import { sonCatalogEntityCommand } from '../commands/main/sonCatalogEntityCommands.js';
import { sonCommunityCommand } from '../commands/stats/sonCommunityCommands.js';
import { sonEditorialCommand } from '../commands/group/sonEditorialCommands.js';
import { sonMembershipCommand } from '../commands/community/sonMembershipCommands.js';
import { sonAccessPolicyCommand } from '../commands/community/sonAccessPolicyCommands.js';
import { sonReportCommand } from '../commands/stats/sonReportCommands.js';
import { sonTextCatalogCommand } from '../commands/main/sonTextCatalogCommands.js';
import { sonSupportTicketCommand } from '../commands/support/sonSupportTicketCommands.js';
import { sonHelpCenterCommand } from '../commands/support/sonHelpCenterCommands.js';
import { sonUserPreferenceCommand } from '../commands/users/sonUserPreferenceCommands.js';
import { sonProductivityCommand } from '../commands/users/sonProductivityCommands.js';
import { sonDailyDashboardCommand } from '../commands/users/sonDailyDashboardCommands.js';
import { sonKnowledgeCommand } from '../commands/knowledge/sonKnowledgeCommands.js';
import { sonFileManagerCommand } from '../commands/files/sonFileManagerCommands.js';
import { sonTeamCommand } from '../commands/community/sonTeamCommands.js';
import { sonServiceStoreCommand } from '../commands/economy/sonServiceStoreCommands.js';
import { sonEventCommand } from '../commands/community/sonEventCommands.js';
import { sonKnowledgeAdminCommand } from '../commands/knowledge/sonKnowledgeAdminCommands.js';
import { sonQualityCommand } from '../commands/community/sonQualityCommands.js';
import { sonReputationCommand } from '../commands/community/sonReputationCommands.js';
import { sonWorkspaceCommand } from '../commands/workspace/sonWorkspaceCommands.js';
import { sonEntertainmentCommand } from '../commands/community/sonEntertainmentCommands.js';
import { sonCommunicationCommand } from '../commands/users/sonCommunicationCommands.js';
import { sonDiagnosticCommand } from '../commands/developer/sonDiagnosticCommands.js';
import { sonTranslationCommand } from '../commands/knowledge/sonTranslationCommands.js';
import { sonAnnouncementCommand } from '../commands/group/sonAnnouncementCommands.js';
import { sonPollCommand } from '../commands/group/sonPollCommands.js';
import { sonScheduleCommand } from '../commands/scheduler/sonScheduleCommands.js';
import { sonDocumentCommand } from '../commands/documents/sonDocumentCommands.js';
import { sonStudyCommand } from '../commands/study/sonStudyCommands.js';
import { sonEmpireCommand } from '../commands/community/sonEmpireCommands.js';
import { sonGroupSecurityCommand } from '../commands/security/sonGroupSecurityCommands.js';
import { sonGroupManagementCommand } from '../commands/group/sonGroupManagementCommands.js';
import { sonMediaCommand } from '../commands/media/sonMediaCommands.js';
import { sonDownloadCommand, handlePendingDownloadSelection } from '../commands/downloads/sonDownloadCommands.js';
import { sonDeveloperCommand } from '../commands/developer/sonDeveloperCommands.js';
import { youtubeCookiesCommand } from '../commands/downloads/youtubeCookies.js';
import { SON_COMMANDS as CATALOG_COMMANDS } from '../commands/main/commandCatalog.js';
import { groupFeaturesCommand } from '../commands/group/groupFeatures.js';
import { adminCommand } from '../commands/group/admin.js';
import { moderationCommand } from '../commands/group/moderation.js';
import { economyCommand } from '../commands/economy/economy.js';
import { rankCommand } from '../commands/ranks/ranks.js';
import { animeCommand } from '../commands/anime/anime.js';
import { gamesCommand } from '../commands/games/games.js';
import { ownerTools } from '../commands/developer/ownerTools.js';
import { marriageCommand } from '../commands/profile/marriage.js';
import { createBroadcast } from '../commands/group/broadcast.js';
import { isDeveloper } from '../utils/permissions.js';
import { canUseDeveloperTools } from '../utils/groupAdmin.js';
import { aiCommand, aiMessage } from '../commands/ai/ai.js';
import { competitionCommand } from '../commands/competitions/competition.js';
import { worldTimeCommand } from '../commands/prayer/worldTime.js';
import { storeCommand } from '../commands/economy/store.js';
import { activityReportCommand } from '../commands/stats/activityReport.js';
import { readGroupDirectory, formatGroupDirectory } from '../commands/group/groupDirectory.js';
import { startPublicBotExtraction, isPublicBotExtractionActive } from '../commands/developer/publicBotExtraction.js';
import { sourceCodeCommand } from '../commands/developer/sourceCode.js';
import { saveCodeCommand } from '../commands/developer/saveCode.js';
import { jobsCommand } from '../commands/economy/jobs.js';
import { projectsCommand } from '../commands/economy/projects.js';
import { farmCommand } from '../commands/economy/farm.js';
import { first100Command } from '../commands/main/first100.js';
import { catalogGamesCommand } from '../commands/games/catalogGames.js';
import { sonMissingCommand } from '../commands/developer/sonMissingCommands.js';
import { dragonBallMissionsCommand } from '../commands/games/dragonBallMissions.js';

import { extraTools } from '../commands/main/extraTools.js';

const pendingBroadcastSelections = new Map();
const sonMenuOrigins = new Map();
const SON_MENU_ORIGIN_TTL = 20 * 60 * 1000;
const SON_MENU_ORIGIN_MAX = 300;
const sonMenuKey = (sock, sender) => String(sock.user?.id || process.env.INSTANCE_NUMBER || 'default') + ':' + String(sender || '');

function pruneSonMenuOrigins(now = Date.now()) {
  for (const [key, record] of sonMenuOrigins) {
    if (!record || record.expiresAt <= now) sonMenuOrigins.delete(key);
  }
  while (sonMenuOrigins.size > SON_MENU_ORIGIN_MAX) {
    const oldest = sonMenuOrigins.keys().next().value;
    if (oldest === undefined) break;
    sonMenuOrigins.delete(oldest);
  }
}

function saveSonMenuOrigin(sock, sender, message) {
  const now = Date.now();
  pruneSonMenuOrigins(now);
  sonMenuOrigins.set(sonMenuKey(sock, sender), {
    message,
    expiresAt: now + SON_MENU_ORIGIN_TTL
  });
  pruneSonMenuOrigins(now);
}

function getSonMenuOrigin(sock, sender) {
  const now = Date.now();
  pruneSonMenuOrigins(now);
  const record = sonMenuOrigins.get(sonMenuKey(sock, sender));
  return record?.message || null;
}

function isGroupScopedSonCommand(value) {
  const text = String(value || '').trim();
  const exact = new Set([
    '.الباقه', '.تحقق', '.قوانين', '.القوانين', '.نقاطي', '.متصدرين',
    '.انجازاتي', '.مكافأة', '.ممنوعات', '.سؤال', '.اجابة',
    '.مسابقة', '.مسابقه', '.انهاء_مسابقة', '.انهاء مسابقة'
  ]);
  if (exact.has(text)) return true;
  return [
    '.اداره', '.كتم', '.فك كتم', '.طرد', '.تنزيل مشرف', '.مشرف',
    '.منشن', '.كتم الجروب', '.فك الجروب', '.رابط', '.تحديد ',
    '.تعديل الوصف', '.تعديل القوانين', '.ترحيب', '.احصائيات',
    '.اضافه كلمه', '.حذف كلمه', '.اضافه ايموجي', '.حذف ايموجي',
    '.تغير الصلاحيات', '.ترقيه', '.تنظيف'
  ].some(prefix => text === prefix.trim() || text.startsWith(prefix));
}

const digitsOnly = value => String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const normalizePhone = value => {
  let number = digitsOnly(value);
  if (number.startsWith('00')) number = number.slice(2);
  else if (number.startsWith('0')) number = '20' + number.slice(1);
  return number;
};
const isRootDeveloper = sender => isDeveloper(sender);

// SON shortcuts: route to existing handlers so permissions and group checks stay intact.
const sonShortcuts = new Map([
  ['.تشغيل الحمايه', '.حماية تشغيل'],
  ['.تشغيل الحماية', '.حماية تشغيل'],
  ['.إيقاف الحماية', '.حماية إيقاف'],
  ['.ايقاف الحمايه', '.حماية إيقاف'],
  ['.رفع', '.رفع مشرف'],
  ['.خفض', '.تنزيل مشرف'],
  ['.انذارات صفر', '.مسح انذارات'],
  ['.حالة الجروب', '.إعدادات المجموعة'],
  ['.حمايات', '.تقرير الحماية'],
  ['.قفل', '.كتم الجروب'],
  ['.فتح', '.فك الجروب'],
  ['.فك_كتم', '.فك كتم'],
  ['.ملصق_صوت', '.ملصق'],
  ['.ملصق صوت', '.ملصق'],
  ['.ستيكر', '.ملصق'],
  ['.ستيك', '.ملصق'],
  ['.متحركة', '.ملصق متحرك'],
  ['.ايموجي', '.إيموجي'],
  ['.إيموجي', '.إيموجي'],
  ['.لصوره', '.تحويل صورة png'],
  ['.لصوت', '.تحويل صوت mp3'],
  ['.مماثل', '.ملصق'],
  ['.حزمة', '.حزمة ملصقات'],
  ['.ضغط_صورة', '.ضغط صورة']
]);
const matchesCommand = (input, command) => input === command || input.startsWith(command + ' ');
function normalizeSonShortcut(value) {
  const input = String(value || '').trim();
  const key = [...sonShortcuts.keys()].sort((a,b) => b.length-a.length)
    .find(k => matchesCommand(input, k));
  if (!key) return value;
  // A shortcut must never swallow a longer real command, e.g. '.قفل الروابط'
  // must not become '.كتم الجروب الروابط', and '.رفع مشرف' must stay as is.
  const target = sonShortcuts.get(key);
  if (matchesCommand(input, target)) return value;
  if (CATALOG_COMMANDS.some(command => command.length > key.length && matchesCommand(input, command))) return value;
  return target + input.slice(key.length);
}

function normalizeArabicCommandLetters(value) {
  return String(value || '').normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/ی/g, 'ي')
    .replace(/ـ/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function normalizeSonArabicCommand(value) {
  const raw = String(value || '');
  const leading = raw.match(/^\s*/)?.[0] || '';
  const body = raw.slice(leading.length);
  if (!body.startsWith('.')) return value;
  const normalizedBody = normalizeArabicCommandLetters(body);
  const candidates = [...new Set([...CATALOG_COMMANDS, ...sonShortcuts.keys(), ...sonShortcuts.values(),
    '.الرئيسية','.ملفي','.رتبتي','.البنك','.المتجر','.الوظائف','.المزرعة','.الالعاب',
    '.المسابقات','.الادارة','.الحماية','.الاحصائيات','.تحميلات','.وسائط','.أنميات',
    '.ذكاء','.مواقيت','.ديني','.مطور','.التنصيب','.اقسام','.اوامر','.المطور','.البوت'
  ])].sort((a,b) => normalizeArabicCommandLetters(b).length - normalizeArabicCommandLetters(a).length);
  for (const candidate of candidates) {
    const normalizedCandidate = normalizeArabicCommandLetters(candidate);
    if (normalizedBody === normalizedCandidate || normalizedBody.startsWith(normalizedCandidate + ' ')) {
      let rawIndex = 0;
      let normalizedLength = 0;
      for (const char of body) {
        rawIndex += char.length;
        normalizedLength = normalizeArabicCommandLetters(body.slice(0, rawIndex)).length;
        if (normalizedLength >= normalizedCandidate.length) break;
      }
      return leading + candidate + body.slice(rawIndex);
    }
  }
  const firstSpace = body.search(/\s/);
  const firstToken = firstSpace < 0 ? body : body.slice(0, firstSpace);
  return leading + normalizeArabicCommandLetters(firstToken) + (firstSpace < 0 ? '' : body.slice(firstSpace));
}

export async function commandHandler(sock, m, text) {
  // Translate private interactive button IDs into commands internally; never expose command text as the button payload.
  const sonHubButtonCommands = new Map([
    ['son:hub:menu', '.اقسام'],
    ['son:hub:dev', '.المطور'],
    ['son:hub:info', '.البوت']
  ]);
  text = sonHubButtonCommands.get(String(text || '').trim()) || text;
  text = normalizeSonShortcut(normalizeSonArabicCommand(text));
  const jid = m.key.remoteJid;
  if (jid.endsWith('@g.us') && isPublicBotExtractionActive(jid) && (String(text).trim().startsWith('.') || /^\s*\d+\s*$/.test(String(text)))) {
    await sock.sendMessage(jid, { text: '🔒 الفحص جارٍ في هذه المجموعة؛ الأوامر والاختيارات متوقفة مؤقتًا.' }, { quoted: m });
    return true;
  }
  // Exact aliases only: do not shadow existing commands with arguments.
  const sectionAliases = new Map([
  ['.الرئيسية', 'section-1'],
  ['.رئيسيه', 'section-1'],
  ['.ملفي', 'section-2'],
  ['.رتبتي', 'section-3'],
  ['.البنك', 'section-4'],
  ['.المتجر', 'section-5'],
  ['.الوظائف', 'section-6'],
  ['.المزرعة', 'section-7'],
  ['.قسم_الالعاب', 'section-8'],
  ['.الالعاب', 'section-8'],
  ['.المسابقات', 'section-9'],
  ['.قسم_الادارة', 'section-10'],
  ['.الادارة', 'section-10'],
  ['.قسم_الحماية', 'section-11'],
  ['.الحماية', 'section-11'],
  ['.الاحصائيات', 'section-12'],
  ['.تحميلات', 'section-13'],
  ['.وسائط', 'section-14'],
  ['.أنميات', 'section-15'],
  ['.ذكاء', 'section-16'],
  ['.مواقيت', 'section-17'],
  ['.ديني', 'section-18'],
  ['.مطور', 'section-19'],
  ['.قسم_التنصيب', 'section-20'],
  ['.التنصيب', 'section-20']
  ]);
  if (['.قفل الجروب', '.فتح الجروب'].includes(String(text).trim())) {
    if (!jid.endsWith('@g.us') || !await canUseDeveloperTools(sock, m, m.key.participantPn || m.key.participantAlt || m.key.participant || jid)) {
      await sock.sendMessage(jid, { text: '⛔ الأمر لمشرفي المجموعة فقط.' }, { quoted: m });
      return true;
    }
    const closing = String(text).trim() === '.قفل الجروب';
    try {
      await sock.groupSettingUpdate(jid, closing ? 'announcement' : 'not_announcement');
      await sock.sendMessage(jid, { text: closing ? '🔒 تم قفل الجروب، الإرسال للمشرفين فقط.' : '🔓 تم فتح الجروب للجميع.' }, { quoted: m });
    } catch (error) {
      console.error('Group setting failed:', error?.message);
      await sock.sendMessage(jid, { text: '❌ تعذر تغيير أذونات الجروب. تأكد أن البوت مشرف.' }, { quoted: m });
    }
    return true;
  }
  const editorSender = jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  if (await messageEditor(sock, m, text, editorSender)) return true;
  const selectedSectionId = String(text || '').trim().match(/^section-(\d{1,2})$/i)?.[0];
  if (selectedSectionId && await generalCommand(sock, m, '.قسم ' + selectedSectionId)) return true;
  const normalizedSectionAlias = [...sectionAliases.entries()].find(([alias]) => normalizeArabicCommandLetters(alias) === normalizeArabicCommandLetters(String(text).trim()));
  const sectionId = normalizedSectionAlias?.[1];
  if (sectionId && await generalCommand(sock, m, '.قسم ' + sectionId)) return true;
  if (await extraUtilityCommand(sock, m, text)) return true;
  const sender = jid.endsWith('@g.us')
    ? (m.key.participantPn || m.key.participantAlt || m.key.senderPn || m.key.participant || sock.user?.id || jid)
    : (m.key.remoteJidAlt || m.key.senderPn || m.key.participantPn || m.key.participantAlt || m.key.participant || jid);
  if (await handlePendingDownloadSelection(sock, m, text, sender)) return true;
  if (['.رابط الموقع', '.راب الموقع'].includes(String(text || '').trim())) {
    await sock.sendMessage(jid, {
      text: '🌐 رابط موقع SON Malek الرسمي:\n' + publicSiteUrl()
    }, { quoted: m });
    return true;
  }

  if (['.نظام الازرار', '.نظام الأزرار'].includes(String(text || '').trim()) ||
      String(text || '').trim().startsWith('.نظام الازرار ') || String(text || '').trim().startsWith('.نظام الأزرار ')) {
    if (await generalCommand(sock, m, String(text).trim())) return true;
  }

  // Route the public menu before unrelated command handlers.
  // Group-scoped actions still perform their own permission checks.
  const publicMenuAliases = ['.اوامر', '.الأوامر', '.الاوامر', '.القائمة', '.رجوع', '.تحديث القائمة', '.ازرار', '.أزرار'];
  if (publicMenuAliases.includes(String(text || '').trim())) {
    if (jid.endsWith('@g.us')) saveSonMenuOrigin(sock, sender, m);
    console.log('[SON MENU] opening', jid);
    try {
      const handled = await generalCommand(sock, m, String(text).trim());
      console.log('[SON MENU] handled:', handled);
      if (handled) return true;
    } catch (error) {
      console.warn('[SON MENU] failed:', error?.message || error);
      await sock.sendMessage(jid, { text: '📚 الأقسام: .قائمة أقسام\n👑 حسابات المطور: .قائمة المطورين\nℹ️ معلومات البوت: .معلومات البوت' }, { quoted: m });
      return true;
    }
  }

  // Public section navigation must not be intercepted by legacy command guards.
  if (['.اقسام', '.أقسام', '.قائمة أقسام', '.كل الاوامر', '.كل الأوامر', '.المطور', '.البوت', '.قائمة المطورين', '.المطورر', '.معلومات البوت'].includes(String(text).trim()) || String(text).trim().startsWith('.قائمة أقسام ') ||
      ['.قسم ', '.قائمة أوامر '].some(prefix => String(text).trim().startsWith(prefix))) {
    try {
      if (await generalCommand(sock, m, String(text).trim())) return true;
    } catch (error) {
      console.error('[SON SECTIONS]', error?.message || error);
      await sock.sendMessage(jid, { text: 'تعذر فتح القسم الآن. جرّب .اقسام مرة أخرى.' }, { quoted: m });
      return true;
    }
  }
  if (String(text).trim() === '.انمي') {
    if (await animeCommand(sock, m, String(text).trim())) return true;
  }

  if (await sonUserPreferenceCommand(sock, m, text)) return true;
  if (await sonProductivityCommand(sock, m, text)) return true;
  if (await sonDailyDashboardCommand(sock, m, text)) return true;
  if (await sonKnowledgeCommand(sock, m, text)) return true;
  if (await sonTeamCommand(sock, m, text)) return true;
  if (await sonServiceStoreCommand(sock, m, text)) return true;
  if (await sonEventCommand(sock, m, text)) return true;
  if (await sonKnowledgeAdminCommand(sock, m, text)) return true;
  if (await sonQualityCommand(sock, m, text)) return true;
  if (await sonReputationCommand(sock, m, text)) return true;
  if (await sonWorkspaceCommand(sock, m, text)) return true;
  if (await sonEntertainmentCommand(sock, m, text)) return true;
  if (await sonCommunicationCommand(sock, m, text)) return true;
  if (await sonDiagnosticCommand(sock, m, text)) return true;
  if (await sonTranslationCommand(sock, m, text)) return true;
  if (await sonFileManagerCommand(sock, m, text)) return true;
  if (await sonHelpCenterCommand(sock, m, text)) return true;
  if (await sonSupportTicketCommand(sock, m, text)) return true;
  if (await sonTextCatalogCommand(sock, m, text)) return true;
  if (await extraTools(sock, m, text, sender)) return true;
  if (await saveCodeCommand(sock, m, text, sender)) return true;

  // Keep the SON command center in the user's private chat. Group-specific
  // commands themselves remain bound to their original group context.
  const sonText = String(text || '').trim();
  // Active game commands must be routed before the retired legacy-name guard.
  // In particular, .يوغي is a current inline-game command, not a retired alias.
  if (await gamesCommand(sock, m, text)) return true;
  if (isRetiredSonLegacyCommand(sonText)) {
    await sock.sendMessage(jid, { text: 'ℹ️ هذا اسم أمر قديم وتم إيقافه. اكتب .اوامر لعرض الأقسام والأوامر المتاحة.' }, { quoted: m });
    return true;
  }
  const sonMenuRequest = ['.اوامر', '.الأوامر', '.الاوامر'].includes(sonText);
  // Commands that act on a group can be issued from the private SON menu.
  // They are re-bound to the exact group where this user opened the menu;
  // the original group permission checks still run in the target handler.
  if (!jid.endsWith('@g.us') && isGroupScopedSonCommand(sonText)) {
    const origin = getSonMenuOrigin(sock, sender);
    const originGroup = origin?.key?.remoteJid;
    if (typeof originGroup === 'string' && originGroup.endsWith('@g.us')) {
      const groupMessage = {
        ...m,
        key: {
          ...m.key,
          remoteJid: originGroup,
          participant: sender,
          participantPn: sender,
          participantAlt: undefined
        },
        _sonOriginMessage: origin
      };
      return commandHandler(sock, groupMessage, text);
    }
  }
  if (jid.endsWith('@g.us') && sonMenuRequest) {
    saveSonMenuOrigin(sock, sender, m);
    if (await generalCommand(sock, m, sonText)) return true;
  }
  if (await sonLegacySectionMenuCommand(sock, m, sonText)) return true;
  if (['.القائمة','.رجوع','.تحديث القائمة'].includes(sonText)) {
    if (await generalCommand(sock,m,'.اوامر')) return true;
  }
  if (await first100Command(sock, m, text)) return true;
  const trimmed = String(text || '').trim();
  const second100GameAlias = trimmed === '.أسئلة' ? '.معلومات عامة' : trimmed === '.تخمين' ? '.خمن' : trimmed === '.اكس او' ? '.اكس اوه' : text;
  if (await catalogGamesCommand(sock, m, second100GameAlias)) return true;
  if (await sourceCodeCommand(sock, m, text, sender)) return true;
  const pendingKey = String(sock.user?.id || process.env.INSTANCE_NUMBER || 'default') + ':' + String(sender) + ':' + String(jid);
  const pendingBroadcast = pendingBroadcastSelections.get(pendingKey);
  if (pendingBroadcast && !String(text).trim().startsWith('.')) {
    const rawIndex = String(text).trim().replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
    if (/^\d+$/.test(rawIndex)) {
      if (rawIndex === '0' && isRootDeveloper(sender)) {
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
  if (await activityReportCommand(sock, m, text)) return true;
  if (await worldTimeCommand(sock, m, text)) return true;
  if (await jobsCommand(sock, m, text)) return true;
  if (await projectsCommand(sock, m, text)) return true;
  // Farm-specific purchase commands must be checked before the general store's .شراء prefix.
  if (await farmCommand(sock, m, text)) return true;
  if (await storeCommand(sock, m, text)) return true;
  if (!text.startsWith('.') && !['developer:add:confirm','developer:add:cancel'].includes(String(text || '').trim())) {
    if (await competitionCommand(sock, m, text)) return true;
    if (await aiMessage(sock, m, text)) return true;
    if (await groupFeaturesCommand(sock, m, text)) return true;
    return false;
  }
  // أوامر الأعضاء متاحة في الخاص والمجموعات؛ كل أمر يظل خاضعًا لصلاحياته الخاصة.
  const cmd = trimmed.split(/\s+/)[0];
  if (await dragonBallMissionsCommand(sock, m, text)) return true;

  if (cmd === '.استخرجها' || cmd === '.استخرج-ها') {
    if (!isRootDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر .استخرجها متاح للمطور الأصلي فقط.' }, { quoted: m });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '⚠️ استخدم .استخرجها داخل المجموعة بالرد على رسالة القائمة التي تحتوي على الأزرار.' }, { quoted: m });
      return true;
    }
    const context = m.message?.extendedTextMessage?.contextInfo || {};
    const quoted = context.quotedMessage;
    const target = context.participant || context.remoteJid || '';
    if (!quoted || !target || target === sender) {
      await sock.sendMessage(jid, { text: '⚠️ رد على رسالة البوت المستهدف التي تظهر أسفلها الأزرار، ثم اكتب .استخرجها.' }, { quoted: m });
      return true;
    }
    const result = await startPublicBotExtraction(sock, m, target, quoted);
    if (!result.ok) await sock.sendMessage(jid, { text: '⚠️ ' + result.error }, { quoted: m });
    return true;
  }

  if (cmd === '.استخرج') {
    if (!isRootDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر .استخرج متاح للمطور الأصلي فقط.' }, { quoted: m });
      return true;
    }
    if (!jid.endsWith('@g.us')) {
      await sock.sendMessage(jid, { text: '⚠️ استخدم .استخرج داخل المجموعة مع منشن البوت المطلوب.' }, { quoted: m });
      return true;
    }
    const mentioned = m.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
      m.message?.extendedTextMessage?.contextInfo?.mentionedJids || [];
    const target = mentioned.find(value => typeof value === 'string' && value !== sender);
    if (!target) {
      await sock.sendMessage(jid, { text: '⚠️ اكتب .استخرج ثم اعمل منشن للبوت الذي تريد فحصه.' }, { quoted: m });
      return true;
    }
    const result = await startPublicBotExtraction(sock, m, target);
    if (!result.ok) await sock.sendMessage(jid, { text: '⚠️ ' + result.error }, { quoted: m });
    return true;
  }

  if (cmd === '.جروبات') {
    if (!isRootDeveloper(sender)) {
      await sock.sendMessage(jid, { text: '⛔ أمر .جروبات متاح للمطور الأصلي فقط.' }, { quoted: m });
      return true;
    }
    try {
      const groups = readGroupDirectory();
      if (!groups.length) {
        await sock.sendMessage(jid, { text: '⚠️ لا توجد بيانات مجموعات محفوظة للأرقام المرتبطة بعد. تأكد من اتصال الأرقام بالواتساب وانتظر مزامنة قائمة المجموعات.' }, { quoted: m });
        return true;
      }
      const output = formatGroupDirectory(groups);
      for (let offset = 0; offset < output.length; offset += 3500) {
        await sock.sendMessage(jid, { text: output.slice(offset, offset + 3500) }, { quoted: m });
      }
    } catch (error) {
      console.error('Group directory command failed:', error?.stack || error?.message || error);
      await sock.sendMessage(jid, { text: '❌ تعذر استخراج روابط المجموعات. راجع سجلات الاستضافة وحاول مرة أخرى.' }, { quoted: m });
    }
    return true;
  }

  if (cmd === '.نشر') {
    if (!isDeveloper(sender)) {
      const body = trimmed.slice('.نشر'.length).trim();
      if (jid.endsWith('@g.us') && await canUseDeveloperTools(sock, m, sender)) {
        if (!body) {
          await sock.sendMessage(jid, { text: '> 📢 اكتب نص الإعلان بعد الأمر.\n> مثال: .نشر إعلان جديد' }, { quoted: m });
        } else {
          await sock.sendMessage(jid, { text: body }, { quoted: m });
        }
        return true;
      }
      await sock.sendMessage(jid, { text: '> ⛔ النشر الموسع للمطور المعتمد فقط. مشرف الجروب يمكنه النشر داخل جروبه فقط.' }, { quoted: m });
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
    const rootDeveloper = isRootDeveloper(sender);
    await sock.sendMessage(jid, {
      text: '> 📢 اختر جروب النشر:\n\n' + (rootDeveloper ? '0 - كل جروبات نسخ WABAM المرتبطة\n' : '') + list +
        '\n\n> أرسل رقم الجروب فقط. مالك النسخة الثانوية يختار من جروبات نسخته فقط.'
    }, { quoted: m });
    return true;
  }

  if (await competitionCommand(sock, m, text)) return true;
  // islamicMessage already runs once in messageHandler so numeric menu replies
  // are handled before command routing. Do not invoke it a second time here.
  // Route media/download commands before the generic AI search handler.
  // Otherwise `.يوتيوب query` can be mistaken for a web/AI search and return prose.
  if (/^\.(?:تحميل|يوتيوب|فيديو|فديو|صوت|بحث (?:يوتيوب|اغنية|أغنية|اغنيه|فيديو|صوت)|تيك توك|انستجرام|فيسبوك|تويتر|اكس|ساوند كلاود|سبوتيفاي|اغنيه|أغنية|اغنية|اغاني|أغاني)(?:\s|$)/.test(trimmed)) {
    if (await sonDownloadCommand(sock, m, text)) return true;
  }
  const nightAiAlias = trimmed.startsWith('.استرا') ? '.ذكاء' + trimmed.slice('.استرا'.length) : text;
  if (await aiCommand(sock, m, nightAiAlias)) return true;

  sock = editedSocket(sock, trimmed);
  const handlers = [
    () => youtubeCookiesCommand(sock, m, text),
    () => adminCommand(sock, m, text),
    () => moderationCommand(sock, m, text),
    () => sonGroupSecurityCommand(sock, m, text),
    () => sonGroupManagementCommand(sock, m, text),
    () => sonMediaCommand(sock, m, text),
    () => sonDownloadCommand(sock, m, text),
    () => sonMissingCommand(sock, m, text),
    () => sonDeveloperCommand(sock, m, text),
    () => groupFeaturesCommand(sock, m, text),
    () => ownerTools(sock, m, text),
    () => economyCommand(sock, m, text),
    () => rankCommand(sock, m, text.startsWith('.تغيير لقبي') ? '.لقبي' + text.slice('.تغيير لقبي'.length) : text.startsWith('.صورتي') ? '.بروفايل' : text.startsWith('.تغيير صورتي') ? '.تعديل بروفايل' + text.slice('.تغيير صورتي'.length) : text),
    () => animeCommand(sock, m, text),
    () => sonCommunityCommand(sock, m, text),
    () => sonStudyCommand(sock, m, text),
    () => sonDocumentCommand(sock, m, text),
    () => sonScheduleCommand(sock, m, text),
    () => sonPollCommand(sock, m, text),
    () => sonAnnouncementCommand(sock, m, text),
    () => sonEditorialCommand(sock, m, text),
    () => sonMembershipCommand(sock, m, text),
    () => sonAccessPolicyCommand(sock, m, text),
    () => sonReportCommand(sock, m, text),
    () => sonEmpireCommand(sock, m, text),
    () => sonCatalogEntityCommand(sock, m, text),
    () => trimmed.startsWith('.') ? catalogCommand(sock, m, text) : false,
    () => marriageCommand(sock, m, ({ 'الزواج': 'زواج', 'الطلاق': 'طلاق' })[cmd.slice(1)] || cmd.slice(1)),
    () => generalCommand(sock, m, trimmed.startsWith('.ملصق صوت') ? '.ملصق' + trimmed.slice('.ملصق صوت'.length) : text)
  ];
  for (const handler of handlers) if (await handler()) return true;
  if (trimmed.startsWith('.')) {
    const { SON_COMMAND_CATALOG } = await import('../commands/main/commandCatalog.js');
    const catalogCommands = SON_COMMAND_CATALOG.flatMap(section => section.commands || [])
      .sort((a, b) => b.length - a.length);
    const catalogCommand = catalogCommands.find(command =>
      trimmed === command || trimmed.startsWith(command + ' ')
    );
    if (catalogCommand) {
      recordFailure({ name: 'CommandNotHandled', code: 'UNHANDLED' }, trimmed);
      const hasArguments = trimmed.length > catalogCommand.length;
      await sock.sendMessage(jid, { text: hasArguments
        ? '⚠️ الأمر «' + catalogCommand + '» معروف، لكن صيغة الاستخدام غير صحيحة أو غير متاحة هنا. افتح القسم من .اقسام لمعرفة طريقة الاستخدام، أو جرّبه في الخاص/المجموعة المناسبة.'
        : '⚠️ الأمر «' + catalogCommand + '» موجود في القائمة، لكن لا يمكن تنفيذه في هذه المحادثة حاليًا. جرّبه في المكان المناسب أو استخدم .اقسام لعرض البدائل.' }, { quoted: m });
      return true;
    }
    await sock.sendMessage(jid, { text: '❓ الأمر «' + trimmed.split(/\s+/)[0] + '» غير موجود. اكتب .اوامر أو .اقسام لعرض الأوامر الصحيحة.' }, { quoted: m });
    return true;
  }
  return false;
}
