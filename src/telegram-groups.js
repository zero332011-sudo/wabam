import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { publicSiteUrl } from './public-url.js';

async function getPrayerSchedule(city, country) {
  const url = new URL('https://api.aladhan.com/v1/timingsByCity');
  url.searchParams.set('city', city);
  url.searchParams.set('country', country);
  url.searchParams.set('method', '5');
  const response = await fetch(url);
  if (!response.ok) throw new Error('Prayer time service unavailable');
  const payload = await response.json();
  if (payload?.code !== 200 || !payload?.data?.timings) throw new Error('Invalid prayer time response');
  return payload.data;
}

const digits = value => String(value || '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const keyOf = id => 'tg:' + String(id);
const groupChat = ctx => ['group', 'supergroup'].includes(ctx.chat?.type);
let lastFlushAt = 0;
const storeCache = new Map();
const allPermissions = { can_send_messages:true, can_send_audios:true, can_send_documents:true, can_send_photos:true, can_send_videos:true, can_send_video_notes:true, can_send_voice_notes:true, can_send_polls:true, can_send_other_messages:true, can_add_web_page_previews:true };

function fileOf(config) { return path.resolve(config.dataDir, 'shared', 'telegram-groups.json'); }
function readStore(config) {
  const file = fileOf(config);
  if (storeCache.has(file)) return storeCache.get(file);
  const parse = target => {
    const data = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid Telegram group database');
    return { schemaVersion:1, groups:data.groups || {}, users:data.users || {}, transfers:Array.isArray(data.transfers) ? data.transfers : [] };
  };
  try {
    const data = parse(file);
    storeCache.set(file, data);
    return data;
  } catch (error) {
    try {
      const data = parse(file + '.bak');
      storeCache.set(file, data);
      return data;
    } catch (backupError) {
      if (error?.code === 'ENOENT' && backupError?.code === 'ENOENT') {
        const empty = { schemaVersion:1, groups:{}, users:{}, transfers:[] };
        storeCache.set(file, empty);
        return empty;
      }
      throw error;
    }
  }
}
function writeStore(config, data) {
  const file = fileOf(config);
  fs.mkdirSync(path.dirname(file), { recursive:true });
  if (fs.existsSync(file)) {
    const current = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!current || typeof current !== 'object' || Array.isArray(current)) throw new Error('قاعدة بيانات مجموعات تليجرام غير صالحة؛ تم إيقاف الحفظ.');
    fs.copyFileSync(file, file + '.bak');
  }
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode:0o600 });
  fs.renameSync(temp, file);
  storeCache.set(file, data);
}
function getUser(data, from) {
  const id = keyOf(from.id);
  data.users[id] ||= { id, telegramId:Number(from.id), nickname:[from.first_name,from.last_name].filter(Boolean).join(' ') || 'عضو جديد', rank:1, xp:0, xpMessageCount:0, messages:0, wallet:0, bank:40, warnings:0, lastXpAt:0 };
  return data.users[id];
}
async function admin(ctx, id=ctx.from.id) {
  try { return ['creator','administrator'].includes((await ctx.api.getChatMember(ctx.chat.id,id)).status); }
  catch { return false; }
}
async function botAdmin(ctx) {
  try { const me=await ctx.api.getMe(); return ['creator','administrator'].includes((await ctx.api.getChatMember(ctx.chat.id,me.id)).status); }
  catch { return false; }
}
function target(ctx) {
  const reply=ctx.message?.reply_to_message?.from;
  if (reply && !reply.is_bot) return Number(reply.id);
  const entity=(ctx.message?.entities || []).find(x=>x.type==='text_mention' && x.user?.id);
  return entity ? Number(entity.user.id) : null;
}
function nameOf(user) { return [user?.first_name,user?.last_name].filter(Boolean).join(' ') || user?.username || 'عضو'; }
const menu = [
  '🌀 WABAM — أوامر مجموعات Telegram','',
  '🏠 .رئيسيه | .اوامر | .الاوامر | .البوت',
  '🛡️ .اداره | .معلومات | .رابط | .تغير الاسم الاسم الجديد | .تعديل الوصف النص | .ترقيه (بالرد)',
  '🔨 .طرد (بالرد) | .كتم (بالرد) | .فك كتم (بالرد) | .كتم الجروب | .فك الجروب | .رفع مشرف (بالرد) | .تنزيل مشرف (بالرد)',
  '📜 .قوانين | .تعديل القوانين نص القوانين | .ترحيب تشغيل/إيقاف',
  '👤 .بروفايل | .رتبتي | .رتب | .نقاطي | .متصدرين | .انجازاتي | .لقبي الاسم',
  '💰 .محفظة | .تحويل المبلغ (بالرد)',
  '🎮 .الالعاب | 🖥️ .انمي | 🌅 .صلاه | 📊 .احصائيات',
  '',
  'يجب أن يكون البوت مشرفًا لتنفيذ أوامر الإشراف وتعديل المجموعة.'
].join('\n');

export async function handleTelegramGroupMessage(ctx, config, showLibrary) {
  if (!ctx.from || !groupChat(ctx) || !ctx.message?.text) return false;
  const text=digits(String(ctx.message.text).trim());
  const isCommand=text.startsWith('.') || text.startsWith('/');
  let data;
  try { data=readStore(config); }
  catch (error) {
    console.error('Telegram group database read failed:',error?.message || error);
    if (isCommand) await ctx.reply('⚠️ تعذر قراءة بيانات مجموعات تليجرام؛ لم يتم تعديل أي بيانات.');
    return isCommand;
  }
  const chatId=String(ctx.chat.id);
  data.groups[chatId] ||= { title:ctx.chat.title || '', laws:'', messages:0, members:{} };
  const group=data.groups[chatId];
  const user=getUser(data,ctx.from);
  group.title=ctx.chat.title || group.title || '';
  group.messages=Number(group.messages || 0)+1;
  group.members ||= {};
  group.members[user.id]=Number(group.members[user.id] || 0)+1;
  user.messages=Number(user.messages || 0)+1;
  const previousXpMessages=Math.max(0,Math.floor(Number(user.xpMessageCount)||0));
  const nextXpMessages=previousXpMessages+1;
  user.xpMessageCount=nextXpMessages;
  user.xp=Math.max(0,Number(user.xp)||0)+Math.floor(nextXpMessages/10)-Math.floor(previousXpMessages/10);
  const previousRank=Math.max(1,Math.min(50,Math.floor(Number(user.rank)||1)));
  if(previousRank<45) user.rank=Math.max(previousRank,Math.min(42,1+Math.floor(nextXpMessages/100)));
  if (isCommand || Date.now()-lastFlushAt>=30000) { writeStore(config,data); lastFlushAt=Date.now(); }
  if (!isCommand) return false;

  const normalized=text.replace(/^\/([^\s@]+)(?:@\w+)?/,'.$1').replace(/\s+/g,' ').trim();
  let command=normalized.split(' ')[0];
  for (const multi of ['.فك كتم','.كتم الجروب','.فك الجروب','.رفع مشرف','.تنزيل مشرف','.الغاء مشرف','.إلغاء مشرف','.مشرف']) {
    if (normalized===multi || normalized.startsWith(multi+' ')) { command=multi; break; }
  }
  const args=normalized.slice(command.length).trim();
  const send=message=>ctx.reply(message,{reply_to_message_id:ctx.message.message_id});
  const needAdmin=async()=>{if(await admin(ctx))return true;await send('⛔ الأمر متاح لمشرفي المجموعة فقط.');return false;};
  const needBotAdmin=async()=>{if(await botAdmin(ctx))return true;await send('❌ لازم ترفع البوت إلى مشرف مع الصلاحيات المطلوبة.');return false;};
  const targetId=target(ctx);
  const targetChat=targetId ? await ctx.api.getChat(targetId).catch(()=>null) : null;

  if (['.اوامر','.الاوامر','.رئيسيه','.رئيسية','.help'].includes(command)) { await send(menu); return true; }
  if (command==='.اداره' || command==='.إدارة') { await send('🛡️ إدارة المجموعة\n.معلومات | .رابط | .تغير الاسم الاسم الجديد | .تعديل الوصف النص\n.قوانين | .تعديل القوانين النص\nالإشراف: .طرد / .كتم / .فك كتم / .رفع مشرف / .تنزيل مشرف — بالرد على العضو.'); return true; }
  if (command==='.الالعاب' || command==='.الألعاب') { await send('🎮 ألعاب SON\n'+(config.gamesAppUrl || publicSiteUrl())); return true; }
  if (['.انمي','.الانمي','.الأنمي'].includes(command)) { if(showLibrary) await showLibrary(ctx); else await send('🖥️ مكتبة الأنمي: '+publicSiteUrl('anime.html')); return true; }
  if (command==='.البوت' || command==='.معلومات البوت') {
    const bytes = value => (value / 1024 / 1024).toFixed(1) + ' MB';
    const gib = value => (value / 1024 / 1024 / 1024).toFixed(2) + ' GB';
    const cpus = os.cpus();
    const memory = process.memoryUsage();
    const uptime = Math.floor(process.uptime());
    const duration = [Math.floor(uptime / 3600), Math.floor(uptime % 3600 / 60), uptime % 60]
      .map(value => String(value).padStart(2, '0')).join(':');
    let containerMemory = 'غير متاح';
    for (const [limitPath, currentPath] of [
      ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory.current'],
      ['/sys/fs/cgroup/memory/memory.limit_in_bytes', '/sys/fs/cgroup/memory/memory.usage_in_bytes']
    ]) {
      try {
        const [limitRaw, currentRaw] = await Promise.all([
          fs.promises.readFile(limitPath, 'utf8'), fs.promises.readFile(currentPath, 'utf8')
        ]);
        const limit = BigInt(limitRaw.trim()), current = BigInt(currentRaw.trim());
        if (limit > 0n && limit < 1152921504606846976n) {
          containerMemory = bytes(Number(current)) + ' / ' + bytes(Number(limit));
          break;
        }
      } catch {}
    }
    let cpuLimit = null;
    try {
      const raw = (await fs.promises.readFile('/sys/fs/cgroup/cpu.max','utf8')).trim().split(/\\s+/);
      if (raw.length >= 2 && raw[0] !== 'max') {
        const quota = Number(raw[0]), period = Number(raw[1]);
        if (quota > 0 && period > 0) cpuLimit = quota / period;
      }
    } catch {}
    if (cpuLimit === null) {
      try {
        const [quotaRaw, periodRaw] = await Promise.all([
          fs.promises.readFile('/sys/fs/cgroup/cpu/cpu.cfs_quota_us','utf8'),
          fs.promises.readFile('/sys/fs/cgroup/cpu/cpu.cfs_period_us','utf8')
        ]);
        const quota = Number(quotaRaw.trim()), period = Number(periodRaw.trim());
        if (quota > 0 && period > 0) cpuLimit = quota / period;
      } catch {}
    }
    let disk = 'غير متاح';
    try {
      const stats = await fs.promises.statfs(config.dataDir);
      const total = Number(stats.blocks) * Number(stats.bsize);
      const free = Number(stats.bavail) * Number(stats.bsize);
      if (total > 0) disk = gib(total - free) + ' مستخدم / ' + gib(total) + ' إجمالي / ' + gib(free) + ' متاح (نظام الملفات المشترك)';
    } catch {}
    const me = await ctx.api.getMe().catch(() => null);
    const memberCount = await ctx.api.getChatMemberCount(ctx.chat.id).catch(() => null);
    const knownGroups = Object.values(data.groups).filter(item => item && item.title).length;
    const lines = [
      '🌀 SON BOT — معلومات التشغيل',
      '━━━━━━━━━━━━━━━━',
      '🤖 البوت: ' + (me?.username ? '@' + me.username : (me?.first_name || 'WABAM Telegram')),
      '🟢 الحالة: يعمل',
      '⏱️ مدة التشغيل: ' + duration,
      '',
      '💻 النظام',
      '• النظام: ' + os.platform() + ' ' + os.arch(),
      '• Node.js: ' + process.version,
      '• معرّف العملية: ' + process.pid,
      '• المعالج: ' + (cpus[0]?.model || 'غير متاح'),
      '• المعالجات المنطقية الظاهرة: ' + cpus.length,
      '• حد المعالج للحاوية: ' + (cpuLimit ? cpuLimit.toFixed(2) + ' vCPU' : 'غير متاح'),
      '• متوسط الحمل (دقيقة): ' + os.loadavg()[0].toFixed(2),
      '',
      '🧠 الذاكرة',
      '• ذاكرة العملية RSS: ' + bytes(memory.rss),
      '• ذاكرة JavaScript: ' + bytes(memory.heapUsed) + ' / ' + bytes(memory.heapTotal),
      '• ذاكرة الحاوية (مستخدم / حد): ' + containerMemory,
      '',
      '💾 التخزين',
      '• ' + disk,
      '• ملاحظة: مساحة نظام الملفات ليست بالضرورة حصة التطبيق المخصصة.',
      '',
      '👥 المجموعة الحالية: ' + (ctx.chat.title || 'غير معروف'),
      '• عدد الأعضاء: ' + (memberCount ?? 'غير متاح'),
      '• المجموعات التي رصدها البوت: ' + knownGroups,
      '• الرسائل المسجلة في هذه المجموعة: ' + Number(group.messages || 0)
    ];
    await send(lines.join('\n'));
    return true;
  }
  if (command==='.حاله' || command==='.حالة') { await send('🟢 WABAM Telegram يعمل\n⏱️ مدة التشغيل: '+Math.floor(process.uptime())+' ثانية'); return true; }
  if (command==='.معلومات') {
    const count=await ctx.api.getChatMemberCount(ctx.chat.id).catch(()=>null);
    const chat=await ctx.api.getChat(ctx.chat.id).catch(()=>ctx.chat);
    await send('📋 معلومات المجموعة\n🏷️ الاسم: '+(chat.title || 'غير متاح')+'\n🆔 المعرّف: '+chatId+'\n👥 الأعضاء: '+(count ?? 'غير متاح')+'\n📝 الوصف: '+(chat.description || 'لا يوجد وصف'));
    return true;
  }
  if (command==='.احصائيات') {
    const top=Object.entries(group.members).sort((a,b)=>b[1]-a[1]).slice(0,10);
    await send('📊 إحصائيات المجموعة\n💬 الرسائل: '+group.messages+'\n👥 الأعضاء المرصودون: '+Object.keys(group.members).length+'\n🏆 النشاط:\n'+(top.map((x,i)=>(i+1)+'. '+(data.users[x[0]]?.nickname || x[0])+' — '+x[1]).join('\n') || 'لا توجد بيانات.'));
    return true;
  }
  if (command==='.قوانين') { await send('📜 قوانين المجموعة\n'+(group.laws || 'لم تُضف قوانين مخصصة بعد.')); return true; }
  if(command==='.ترحيب') {
    if(!await needAdmin())return true;
    const value=args.trim();
    if(!['تشغيل','إيقاف','ايقاف','إلغاء'].includes(value)){await send('استخدم: .ترحيب تشغيل أو .ترحيب إيقاف');return true;}
    group.welcomeEnabled=!['إيقاف','ايقاف','إلغاء'].includes(value);
    writeStore(config,data);
    await send(group.welcomeEnabled?'✅ تم تشغيل الترحيب بالأعضاء الجدد.':'🔕 تم إيقاف الترحيب بالأعضاء الجدد.');
    return true;
  }
  if ((command==='.تعديل' && args.startsWith('القوانين')) || command==='.تعديل_القوانين') {
    if(!await needAdmin())return true;
    const laws=args.replace(/^القوانين\s*/,'').trim();
    if(!laws){await send('اكتب: .تعديل القوانين نص القوانين');return true;}
    group.laws=laws.slice(0,3500);writeStore(config,data);await send('✅ تم حفظ قوانين المجموعة.');return true;
  }
  if (command==='.رابط') {
    if(!await needAdmin() || !await needBotAdmin())return true;
    try{await send('🔗 رابط المجموعة:\n'+await ctx.api.exportChatInviteLink(ctx.chat.id));}
    catch{await send('❌ تعذر استخراج الرابط. تأكد من صلاحية دعوة المستخدمين.');}
    return true;
  }
  if ((command==='.تغير' && args.startsWith('الاسم')) || command==='.تغير_الاسم') {
    if(!await needAdmin() || !await needBotAdmin())return true;
    const title=args.replace(/^الاسم\s*/,'').trim();
    if(!title){await send('اكتب: .تغير الاسم الاسم الجديد');return true;}
    try{await ctx.api.setChatTitle(ctx.chat.id,title.slice(0,128));await send('✅ تم تغيير اسم المجموعة.');}
    catch{await send('❌ تعذر تغيير الاسم.');}
    return true;
  }
  if ((command==='.تعديل' && args.startsWith('الوصف')) || command==='.تعديل_الوصف') {
    if(!await needAdmin() || !await needBotAdmin())return true;
    const description=args.replace(/^الوصف\s*/,'').trim();
    if(!description){await send('اكتب: .تعديل الوصف الوصف الجديد');return true;}
    try{await ctx.api.setChatDescription(ctx.chat.id,description.slice(0,255));await send('✅ تم تحديث وصف المجموعة.');}
    catch{await send('❌ تعذر تحديث الوصف.');}
    return true;
  }
  if(command==='.لقبي') {
    if(!args){await send('لقبك الحالي: '+user.nickname+'\nاكتب: .لقبي الاسم الجديد');return true;}
    const norm=value=>String(value || '').normalize('NFKC').toLocaleLowerCase('ar').replace(/[ًٌٍَُِّْـ]/g,'');
    if(Object.entries(data.users).some(([id,item])=>id!==user.id && norm(item.nickname)===norm(args))){await send('⛔ اللقب مستخدم بالفعل.');return true;}
    user.nickname=args.slice(0,30);writeStore(config,data);await send('✅ تم تسجيل لقبك: '+user.nickname);return true;
  }
  if(command==='.نقاطي') {
    await send('⭐ نقاطك: '+Number(user.xp||0)+' XP\n💬 رسائلك المسجلة: '+Number(user.xpMessageCount||0)+'\n👑 رتبتك: '+Number(user.rank||1));
    return true;
  }
  if(command==='.انجازاتي') {
    await send('🏆 إنجازاتك في المجموعة\n👑 الرتبة: '+Number(user.rank||1)+'\n⭐ الخبرة: '+Number(user.xp||0)+' XP\n💬 الرسائل: '+Number(user.xpMessageCount||0)+'\n⚠️ التحذيرات: '+Number(user.warnings||0));
    return true;
  }
  if(command==='.متصدرين') {
    const leaders=Object.entries(group.members).map(([id,count])=>({id,count,profile:data.users[id]||{}}))
      .sort((a,b)=>Number(b.profile.xp||0)-Number(a.profile.xp||0)||b.count-a.count).slice(0,10);
    await send('🏆 متصدرو الخبرة في المجموعة\n'+(leaders.map((item,index)=>(index+1)+'. '+(item.profile.nickname||item.id)+' — '+Number(item.profile.xp||0)+' XP').join('\n')||'لا توجد بيانات بعد.'));
    return true;
  }
  if(command==='.ترقيه') {
    if(!targetId){await send('استخدم الأمر بالرد على العضو: .ترقيه 10');return true;}
    if(targetId===ctx.from.id){await send('⛔ لا يمكنك ترقية نفسك.');return true;}
    const isBotOwner=Number(ctx.from.id)===Number(config.ownerId);
    if(!isBotOwner&&!await admin(ctx)){await send('⛔ الترقية متاحة لمشرفي المجموعة أو المطور الأصلي فقط.');return true;}
    const requestedRank=Number(digits(args).match(/\d+/)?.[0]||NaN);
    const profile=data.users[keyOf(targetId)] ||= {id:keyOf(targetId),telegramId:targetId,nickname:nameOf(targetChat),rank:1,xp:0,xpMessageCount:0,messages:0,wallet:0,bank:40,warnings:0};
    const oldRank=Math.max(1,Math.min(50,Number(profile.rank)||1));
    const allowed=isBotOwner?[45,46,47,48,49].includes(requestedRank):(Number.isInteger(requestedRank)&&requestedRank>=2&&requestedRank<=42);
    if(!allowed){await send(isBotOwner?'رتب المطور المعتمدة من 45 إلى 49 فقط.':'مشرف المجموعة يستطيع الترقية إلى الرتب 2–42 فقط.');return true;}
    if(oldRank>=requestedRank){await send('⚠️ لا يمكن خفض الرتبة أو تكرارها.');return true;}
    if(oldRank===50||targetId===Number(config.ownerId)){await send('⛔ رتبة المطور محمية ولا يمكن تغييرها.');return true;}
    profile.rankHistory=Array.isArray(profile.rankHistory)?profile.rankHistory:[];
    profile.rankHistory.push({from:oldRank,to:requestedRank,by:ctx.from.id,at:Date.now()});
    if(profile.rankHistory.length>50)profile.rankHistory=profile.rankHistory.slice(-50);
    profile.rank=requestedRank;
    writeStore(config,data);
    await send('✅ تمت ترقية '+(profile.nickname||nameOf(targetChat))+' من رتبة '+oldRank+' إلى رتبة '+requestedRank+'.');
    return true;
  }
  if(['.بروفايل','.رتبتي','.لقب'].includes(command)) {
    const id=targetId ? keyOf(targetId) : user.id;
    const profile=data.users[id] || (targetId ? {nickname:nameOf(targetChat),rank:1,xp:0,messages:0,wallet:0,bank:0,warnings:0} : user);
    await send('👤 الملف الشخصي\nالاسم: '+(profile.nickname || nameOf(targetChat))+'\n👑 الرتبة: '+Number(profile.rank || 1)+'\n⭐ الخبرة: '+Number(profile.xp || 0)+' XP\n💬 الرسائل: '+Number(profile.messages || 0)+'\n💵 المحفظة: '+Number(profile.wallet || 0)+' ج\n🏦 البنك: '+Number(profile.bank || 0)+' ج\n⚠️ التحذيرات: '+Number(profile.warnings || 0));
    return true;
  }
  if(command==='.رتب') {
    const rows=Object.entries(group.members).map(([id,count])=>({id,count,profile:data.users[id] || {}})).sort((a,b)=>Number(b.profile.rank || 1)-Number(a.profile.rank || 1)||b.count-a.count).slice(0,20);
    await send('🏅 رتب أعضاء المجموعة\n'+(rows.map((x,i)=>(i+1)+'. '+(x.profile.nickname || x.id)+' — رتبة '+Number(x.profile.rank || 1)+' | '+Number(x.profile.xp || 0)+' XP').join('\n') || 'لا توجد بيانات.'));
    return true;
  }
  if(command==='.محفظة' || command==='.محفظه') { await send('💵 المحفظة: '+Number(user.wallet || 0)+' ج\n🏦 البنك: '+Number(user.bank || 0)+' ج');return true; }
  if(command==='.تحويل') {
    if(!targetId){await send('استخدم الأمر بالرد على رسالة المستلم: .تحويل 40');return true;}
    const amount=Number(args.split(' ')[0]);
    if(!Number.isSafeInteger(amount)||amount<=0){await send('⚠️ اكتب مبلغًا صحيحًا. مثال: .تحويل 40');return true;}
    const recipient=keyOf(targetId);
    if(recipient===user.id){await send('⛔ لا يمكنك التحويل لنفسك.');return true;}
    data.users[recipient] ||= {id:recipient,telegramId:targetId,nickname:nameOf(targetChat),rank:1,xp:0,messages:0,wallet:0,bank:40,warnings:0};
    if(Number(user.wallet || 0)<amount){await send('❌ رصيد محفظتك غير كافٍ.');return true;}
    user.wallet=Number(user.wallet || 0)-amount;data.users[recipient].wallet=Number(data.users[recipient].wallet || 0)+amount;
    data.transfers.push({from:user.id,to:recipient,amount,at:Date.now(),platform:'telegram'});writeStore(config,data);
    await send('✅ تم تحويل '+amount+' ج إلى '+nameOf(targetChat)+'.');return true;
  }
  if(command==='.كتم الجروب' || command==='.فك الجروب') {
    if(!await needAdmin() || !await needBotAdmin())return true;
    try {
      if(command==='.كتم الجروب') {
        const chat=await ctx.api.getChat(ctx.chat.id);
        group.previousPermissions=chat.permissions || allPermissions;
        const muted={...group.previousPermissions,can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false};
        await ctx.api.setChatPermissions(ctx.chat.id,muted);
        writeStore(config,data);
        await send('🔒 تم تقييد إرسال الرسائل في المجموعة. استخدم .فك الجروب لاستعادة الصلاحيات السابقة.');
      } else {
        await ctx.api.setChatPermissions(ctx.chat.id,group.previousPermissions || allPermissions);
        delete group.previousPermissions;
        writeStore(config,data);
        await send('🔓 تم استعادة صلاحيات الرسائل السابقة للمجموعة.');
      }
    } catch { await send('❌ تعذر تغيير صلاحيات الرسائل الافتراضية للمجموعة.'); }
    return true;
  }
  if(['.طرد','.كتم','.فك كتم','.رفع مشرف','.تنزيل مشرف','.الغاء مشرف','.إلغاء مشرف','.مشرف'].includes(command)) {
    if(!await needAdmin())return true;
    if(!targetId){await send('👤 استخدم الأمر بالرد على رسالة العضو.');return true;}
    if(targetId===ctx.from.id || targetId===(await ctx.api.getMe()).id){await send('⛔ لا يمكن تنفيذ الأمر على نفسك أو على البوت.');return true;}
    if(!await needBotAdmin())return true;
    try {
      if(command==='.طرد'){await ctx.api.banChatMember(ctx.chat.id,targetId);await send('🚪 تم طرد العضو.');}
      else if(command==='.كتم'){const chat=await ctx.api.getChat(ctx.chat.id);const base={...allPermissions,...(chat.permissions || {})};const muted={...base,can_send_messages:false,can_send_audios:false,can_send_documents:false,can_send_photos:false,can_send_videos:false,can_send_video_notes:false,can_send_voice_notes:false,can_send_polls:false,can_send_other_messages:false,can_add_web_page_previews:false};await ctx.api.restrictChatMember(ctx.chat.id,targetId,{permissions:muted});await send('🔇 تم كتم العضو.');}
      else if(command==='.فك كتم'){const chat=await ctx.api.getChat(ctx.chat.id);await ctx.api.restrictChatMember(ctx.chat.id,targetId,{permissions:chat.permissions || allPermissions});await send('🔊 تم فك كتم العضو وإعادته لصلاحيات المجموعة.');}
      else if(['.رفع مشرف','.مشرف'].includes(command)){await ctx.api.promoteChatMember(ctx.chat.id,targetId,{can_manage_chat:true,can_delete_messages:true,can_restrict_members:true,can_invite_users:true,can_pin_messages:true});await send('🛡️ تم إرسال ترقية العضو إلى مشرف.');}
      else{await ctx.api.promoteChatMember(ctx.chat.id,targetId,{can_change_info:false,can_delete_messages:false,can_invite_users:false,can_restrict_members:false,can_pin_messages:false,can_promote_members:false,can_manage_video_chats:false});await send('⬇️ تم تنزيل صلاحيات المشرف.');}
    } catch { await send('❌ فشلت العملية. تأكد أن البوت مشرف ويملك الصلاحية المطلوبة.'); }
    return true;
  }
  if(command==='.منشن'){await send('ℹ️ تليجرام لا يتيح للبوت استخراج قائمة جميع أعضاء المجموعة تلقائيًا. استخدم الرد على رسالة العضو لتنفيذ أمر عليه.');return true;}
  if(command==='.صلاه' || (command==='.مواقيت' && args==='الصلاة')) {
    try{const schedule=await getPrayerSchedule('Sohag','Egypt');const t=schedule.timings;await send('🌅 مواقيت الصلاة — سوهاج\n📅 '+schedule.date+'\n🌄 الفجر: '+t.Fajr+'\n☀️ الظهر: '+t.Dhuhr+'\n🌤️ العصر: '+t.Asr+'\n🌇 المغرب: '+t.Maghrib+'\n🌙 العشاء: '+t.Isha);}
    catch{await send('❌ تعذر جلب مواقيت الصلاة الآن.');}
    return true;
  }
  if(command==='.استخرج' || command==='.استخرجها' || command==='.تنصيب'){await send('🔒 هذا الأمر خاص بربط أرقام واتساب، ويُستخدم في الخاص مع البوت فقط.');return true;}
  return false;
}

export async function handleTelegramGroupNewMembers(ctx, config) {
  if (!groupChat(ctx) || !Array.isArray(ctx.message?.new_chat_members)) return false;
  let data;
  try { data=readStore(config); }
  catch (error) {
    console.error('Telegram welcome database read failed:',error?.message || error);
    return false;
  }
  const chatId=String(ctx.chat.id);
  data.groups[chatId] ||= { title:ctx.chat.title || '', laws:'', messages:0, members:{} };
  const group=data.groups[chatId];
  if (group.welcomeEnabled === false) return true;
  group.members ||= {};
  const names=[];
  for (const member of ctx.message.new_chat_members) {
    if (member.is_bot) continue;
    const user=getUser(data,member);
    group.members[user.id] ||= 0;
    names.push(nameOf(member));
  }
  writeStore(config,data);
  if (names.length) await ctx.reply('🌟 أهلاً وسهلاً بالأعضاء الجدد:\n'+names.join('\n')+'\n\nاكتب .لقبي لتسجيل لقبك، واكتب .اوامر لعرض أوامر المجموعة.');
  return true;
}
