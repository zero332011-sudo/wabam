import { getDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
import { getTargetJid, jidNumber } from '../../utils/helpers.js';

const COMMANDS = new Set([
  '.الأعضاء','.عضو','.المشرفين','.المالك','.المطورين','.إحصائيات',
  '.نشاط المجموعة','.أكثر الأعضاء نشاطًا','.أقل الأعضاء نشاطًا','.نشاطي في المجموعة',
  '.تقرير المجموعة','.تقرير العضو','.تاريخ الانضمام','.الأعضاء الجدد',
  '.الأعضاء المغادرون','.عدد الرسائل','.أعلى متفاعل','.ترتيب النشاط',
  '.سجل الإدارة','.سجل الطرد','.سجل الكتم','.سجل الترحيب','.سجل الانضمام',
  '.إحصائيات البوت','.تصدير التقرير','.بحث عضو','.معلومات المشرف','.سجل تغييرات المجموعة','.إحصائيات الرسائل'
]);
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const mention = jid => '@' + String(jid || '').split('@')[0].split(':')[0];
const groupOnly = jid => jid.endsWith('@g.us');
const memberCount = metadata => (metadata?.participants || []).length;
const resolveSender = message => {
  const jid = message.key.remoteJid;
  return jid.endsWith('@g.us')
    ? (message.key.participantPn || message.key.participantAlt || message.key.participant || jid)
    : (message.key.remoteJidAlt || message.key.senderPn || message.key.participantPn || message.key.participantAlt || message.key.participant || jid);
};
async function canManage(sock, jid, sender, metadata) {
  if (isDeveloper(sender)) return true;
  return (metadata?.participants || []).some(p =>
    [p.id,p.lid,p.phoneNumber].filter(Boolean).some(id => id === sender || (jidNumber(id) && jidNumber(id) === jidNumber(sender))) &&
    ['admin','superadmin'].includes(p.admin)
  );
}
function getGroupStats(db, jid) {
  const stats = db.messageStats?.[jid] || {};
  const members = Object.entries(stats.members || {}).map(([id,count]) => [id,number(count)]);
  const daily = Object.values(stats.daily || {});
  const total = daily.length
    ? daily.reduce((sum,day) => sum + number(day?.total),0)
    : number(stats.total);
  return { stats, members, total };
}
function formatTop(entries, empty='لا توجد بيانات نشاط مسجلة بعد.') {
  if (!entries.length) return empty;
  return entries.map(([id,count],i) => (i+1)+'. '+mention(id)+' — '+count.toLocaleString('en-US')+' رسالة').join('\n');
}
function logRows(db, keys, jid) {
  for (const key of keys) {
    const value = db[key];
    if (Array.isArray(value)) return value.filter(row => row && (!row.group || row.group === jid)).slice(-20).reverse();
    if (value && typeof value === 'object' && Array.isArray(value[jid])) return value[jid].slice(-20).reverse();
  }
  return [];
}
function formatLogs(rows, empty) {
  if (!rows.length) return empty+'\nلا توجد سجلات محفوظة لهذا النوع في قاعدة البيانات الحالية.';
  return rows.map((row,i) => {
    const who=row.member||row.target||row.user||row.sender||row.jid||'عضو غير محدد';
    const action=row.action||row.type||row.event||'إجراء';
    const reason=row.reason||row.note||'';
    const when=Number(row.at||row.createdAt||row.timestamp||0);
    return (i+1)+'. '+action+' — '+mention(who)+(reason?' — '+String(reason).slice(0,90):'')+(when?' — '+new Date(when).toLocaleString('ar-EG'):'');
  }).join('\n');
}

export async function sonCommunityCommand(sock, message, rawText) {
  const jid=message.key.remoteJid;
  const sender=resolveSender(message);
  const text=String(rawText||'').trim().replace(/\s+/g,' ');
  const command=[...COMMANDS].sort((a,b)=>b.length-a.length).find(x=>text===x||text.startsWith(x+' '));
  if(!command) return false;
  const send=(body,extra={})=>sock.sendMessage(jid,{text:body,...extra},{quoted:message});
  const db=getDB();
  let metadata=null;
  if(groupOnly(jid)) {
    try { metadata=await sock.groupMetadata(jid); }
    catch { await send('❌ تعذر قراءة بيانات المجموعة من واتساب.'); return true; }
  }
  const {members,total}=getGroupStats(db,jid);
  const ranked=[...members].sort((a,b)=>b[1]-a[1]);
  const selfCount=number(db.messageStats?.[jid]?.members?.[sender]);
  const adminOnly=new Set(['.سجل الإدارة','.سجل الطرد','.سجل الكتم','.سجل الترحيب','.سجل الانضمام','.سجل تغييرات المجموعة','.تصدير التقرير']);
  if(adminOnly.has(command)&&(!groupOnly(jid)||!await canManage(sock,jid,sender,metadata))) {
    await send('⛔ هذا التقرير متاح لمشرفي المجموعة أو المطور المعتمد فقط.');
    return true;
  }
  if(command==='.إحصائيات البوت') {
    const uptime=Math.floor(process.uptime());
    const groups=Object.keys(db.groups||{}).length;
    await send('📊 『 SON BOT — إحصائيات البوت 』\n👤 الحسابات المسجلة: '+Object.keys(db.users||{}).length+
      '\n👥 المجموعات المسجلة: '+groups+'\n🔗 أرقام مرتبطة: '+(Array.isArray(db.linkedNumbers)?db.linkedNumbers.length:'غير متاح')+
      '\n⏱️ مدة التشغيل: '+Math.floor(uptime/3600)+' ساعة و'+Math.floor(uptime%3600/60)+' دقيقة.');
    return true;
  }
  if(command==='.المطورين') {
    const devs=Array.isArray(db.developers)?[...new Set(db.developers)]:[];
    await send('👑 『 مطورو SON BOT 』\n'+(devs.length?devs.map((id,i)=>(i+1)+'. '+mention(id)).join('\n'):'لا توجد قائمة مطورين محفوظة.') ,{mentions:devs});
    return true;
  }
  if(!groupOnly(jid)) {
    await send('👥 هذا الأمر يعرض بيانات المجموعة. استخدمه داخل مجموعة واتساب.');
    return true;
  }
  if(command==='.الأعضاء') {
    await send('👥 عدد أعضاء المجموعة: '+memberCount(metadata)+' عضو.');
    return true;
  }
  if(command==='.المشرفين') {
    const admins=(metadata.participants||[]).filter(p=>['admin','superadmin'].includes(p.admin));
    await send('🛡️ مشرفو المجموعة ('+admins.length+')\n'+(admins.length?admins.map((p,i)=>(i+1)+'. '+mention(p.id||p.lid||p.phoneNumber)).join('\n'):'لا يوجد مشرفون ظاهرون.'),{mentions:admins.map(p=>p.id||p.lid||p.phoneNumber).filter(Boolean)});
    return true;
  }
  if(command==='.المالك') {
    const owner=metadata.owner||metadata.subjectOwner;
    await send(owner?'👑 مالك المجموعة: '+mention(owner):'ℹ️ واتساب لم يوفّر هوية مالك المجموعة في بياناتها الحالية.',owner?{mentions:[owner]}:{});
    return true;
  }
  if(command==='.بحث عضو') {
    const query=text.slice(command.length).trim().replace(/^@/,'').toLowerCase();
    if(!query){await send('اكتب رقم العضو أو اعمل منشن له بعد الأمر: .بحث عضو 201...');return true;}
    const matches=(metadata.participants||[]).filter(member=>{
      const ids=[member.id,member.lid,member.phoneNumber].filter(Boolean);
      return ids.some(id=>String(id).toLowerCase().includes(query)||jidNumber(id).includes(query));
    }).slice(0,15);
    await send('🔎 نتائج البحث عن العضو ('+matches.length+')\n'+(matches.length?matches.map((member,i)=>(i+1)+'. '+mention(member.id||member.lid||member.phoneNumber)+' — '+(member.admin==='superadmin'?'مالك':member.admin==='admin'?'مشرف':'عضو')).join('\n'):'لم يتم العثور على عضو مطابق.'),{mentions:matches.map(x=>x.id||x.lid||x.phoneNumber).filter(Boolean)});
    return true;
  }
  if(command==='.معلومات المشرف') {
    const admins=(metadata.participants||[]).filter(p=>['admin','superadmin'].includes(p.admin));
    await send('🛡️ معلومات مشرفي المجموعة ('+admins.length+')\n'+(admins.length?admins.map((p,i)=>(i+1)+'. '+mention(p.id||p.lid||p.phoneNumber)+' — '+(p.admin==='superadmin'?'مالك المجموعة':'مشرف')).join('\n'):'لا يوجد مشرفون ظاهرون.'),{mentions:admins.map(p=>p.id||p.lid||p.phoneNumber).filter(Boolean)});
    return true;
  }
  if(command==='.سجل تغييرات المجموعة') {
    const rows=logRows(db,['groupAuditLogs','groupSettingsHistory','adminLogs'],jid).slice(0,30);
    await send('🧾 سجل تغييرات المجموعة\n'+formatLogs(rows,'لا توجد تغييرات محفوظة في السجل الحالي.'));
    return true;
  }
  if(command==='.إحصائيات الرسائل') {
    const daily=Object.entries(db.messageStats?.[jid]?.daily||{}).sort((a,b)=>a[0].localeCompare(b[0])).slice(-7);
    const lines=daily.map(([date,value])=>date+' — '+number(value?.total)+' رسالة');
    await send('📈 إحصائيات الرسائل\n💬 الإجمالي المسجل: '+total.toLocaleString('en-US')+'\n👥 أعضاء نشطون: '+members.length+'\n📅 آخر 7 أيام:\n'+(lines.length?lines.join('\n'):'لا توجد بيانات يومية محفوظة.'));
    return true;
  }
  if(command==='.عضو'||command==='.تقرير العضو'||command==='.تاريخ الانضمام') {
    const target=getTargetJid(message);
    if(!target){await send('👤 اعمل منشن للعضو أو رد على رسالته ثم أعد الأمر.');return true;}
    const member=(metadata.participants||[]).find(p=>[p.id,p.lid,p.phoneNumber].filter(Boolean).some(id=>id===target||(jidNumber(id)&&jidNumber(id)===jidNumber(target))));
    if(!member){await send('⚠️ العضو غير موجود في قائمة أعضاء المجموعة الحالية.');return true;}
    if(command==='.تاريخ الانضمام') {
      const joined=member.joinedAt||member.joinedTimestamp||member.addedAt;
      await send(joined?'📅 تاريخ الانضمام: '+new Date(Number(joined)>1e12?Number(joined):Number(joined)*1000).toLocaleString('ar-EG'):'ℹ️ واتساب لم يوفّر تاريخ انضمام هذا العضو.',{mentions:[target]});
      return true;
    }
    const count=number(db.messageStats?.[jid]?.members?.[target]||db.messageStats?.[jid]?.members?.[member.id]||0);
    const title=command==='.تقرير العضو'?'📄 تقرير العضو':'👤 معلومات العضو';
    await send(title+'\nالهوية: '+(member.id||member.lid||target)+'\nالصفة: '+(member.admin==='superadmin'?'مالك/منشئ المجموعة':member.admin==='admin'?'مشرف':'عضو')+'\nالرسائل المسجلة: '+count,{mentions:[target]});
    return true;
  }
  if(command==='.نشاطي في المجموعة') {
    await send('📈 نشاطك في هذه المجموعة: '+selfCount.toLocaleString('en-US')+' رسالة مسجلة.');
    return true;
  }
  if(command==='.عدد الرسائل') {
    await send('💬 إجمالي الرسائل المسجلة للمجموعة: '+total.toLocaleString('en-US')+' رسالة.\nملاحظة: الرقم يعتمد على فترة الاحتفاظ بإحصائيات البوت.');
    return true;
  }
  if(command==='.أكثر الأعضاء نشاطًا'||command==='.أعلى متفاعل'||command==='.ترتيب النشاط') {
    await send('🏆 『 ترتيب نشاط المجموعة 』\n'+formatTop(ranked.slice(0,10)));
    return true;
  }
  if(command==='.أقل الأعضاء نشاطًا') {
    const bottom=[...ranked].filter(([,count])=>count>0).sort((a,b)=>a[1]-b[1]).slice(0,10);
    await send('📉 『 أقل الأعضاء نشاطًا بين المسجلين 』\n'+formatTop(bottom,'لا توجد بيانات نشاط كافية.'));
    return true;
  }
  if(command==='.نشاط المجموعة'||command==='.تقرير المجموعة'||command==='.إحصائيات') {
    await send('📊 『 تقرير نشاط المجموعة 』\n👥 الأعضاء الحاليون: '+memberCount(metadata)+
      '\n💬 الرسائل المسجلة: '+total.toLocaleString('en-US')+
      '\n👤 أعضاء لديهم نشاط مسجل: '+members.length+
      '\n🏆 أعلى المتفاعلين:\n'+formatTop(ranked.slice(0,5)));
    return true;
  }
  if(command==='.الأعضاء الجدد'||command==='.الأعضاء المغادرون') {
    const rows=logRows(db,['groupMemberEvents','groupEvents','memberEvents'],jid)
      .filter(row=>command==='.الأعضاء الجدد'?['join','add','joined','participant-add'].includes(String(row.type||row.action||row.event).toLowerCase()):['leave','remove','left','participant-remove'].includes(String(row.type||row.action||row.event).toLowerCase()));
    await send((command==='.الأعضاء الجدد'?'🆕 الأعضاء الجدد':'🚪 الأعضاء المغادرون')+'\n'+formatLogs(rows,'لا تتوفر أحداث انضمام/مغادرة محفوظة.'));
    return true;
  }
  if(command==='.سجل الإدارة'||command==='.سجل الطرد'||command==='.سجل الكتم'||command==='.سجل الترحيب'||command==='.سجل الانضمام') {
    const rows=logRows(db,['groupAuditLogs','adminLogs','moderationLogs','groupMemberEvents'],jid);
    const kind=command==='.سجل الطرد'?'kick':command==='.سجل الكتم'?'mute':command==='.سجل الترحيب'?'welcome':command==='.سجل الانضمام'?'join':null;
    const filtered=kind?rows.filter(row=>String(row.type||row.action||row.event||'').toLowerCase().includes(kind)):rows;
    await send('📚 '+command.slice(1)+'\n'+formatLogs(filtered,'لا توجد سجلات محفوظة.'));
    return true;
  }
  if(command==='.تصدير التقرير') {
    const report=['SON BOT — تقرير المجموعة','المجموعة: '+String(metadata.subject||jid),'الأعضاء: '+memberCount(metadata),'الرسائل المسجلة: '+total,'أعضاء لديهم نشاط: '+members.length,'','أكثر الأعضاء نشاطًا:',formatTop(ranked.slice(0,10))].join('\n');
    await send(report);
    return true;
  }
  return false;
}
