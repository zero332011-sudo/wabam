import { getDB, saveDB } from '../../database/db.js';
import { isDeveloper } from '../../utils/permissions.js';
const sessions = new Map();
const normalize = s => String(s || '').trim().replace(/\s+/g,' ');
export async function messageEditor(sock,m,text,sender) {
 const jid=m.key.remoteJid;
 if(jid.endsWith('@g.us') && normalize(text)==='.تحديد الرسائل' && isDeveloper(sender)){await sock.sendMessage(jid,{text:'🔒 تعديل نصوص الردود يتم من الخاص فقط حتى لا تظهر قائمة الأوامر في المجموعة.'},{quoted:m});return true;}
 if(jid.endsWith('@g.us') || !isDeveloper(sender)) return false;
 const key=String(sock.user?.id || '')+':'+sender;
 const db=getDB(); db.messageOverrides ||= {};
 const t=normalize(text);
 const send=body=>sock.sendMessage(jid,{text:body},{quoted:m});
 if(t==='.تحديد الرسائل'){
  const { SON_COMMAND_CATALOG }=await import('../main/commandCatalog.js');
  const sections=SON_COMMAND_CATALOG.map((s,i)=>({name:s.title||s.name||('قسم '+(i+1)),commands:s.commands||[]}));
  const entries=[...new Set(sections.flatMap(s=>s.commands))].filter(x=>typeof x==='string');
  sessions.set(key,{entries,expires:Date.now()+600000});
  const lines=entries.map((x,i)=>(i+1)+' - '+x);
  for(let i=0;i<lines.length;i+=65) await send(lines.slice(i,i+65).join('\n'));
  await send('✏️ اختار رقم الأمر، أو اكتب اسم الأمر كاملًا. للإلغاء .إلغاء التعديل');
  return true;
 }
 const state=sessions.get(key);
 if(!state || state.expires<Date.now()){sessions.delete(key);return false;}
 if(t==='.إلغاء التعديل'){sessions.delete(key);await send('تم إلغاء التعديل.');return true;}
 if(state.selected){
  // Sending another bot command means the developer moved on: cancel edit mode
  // instead of saving the command itself as the new reply text.
  if(t!=='.حذف التعديل'&&state.entries.includes(t)){sessions.delete(key);return false;}
  if(t==='.حذف التعديل'){delete db.messageOverrides[state.selected];}
  else {if(String(text).length>12000){await send('النص طويل جدًا.');return true;} db.messageOverrides[state.selected]=String(text);}
  saveDB(db);sessions.delete(key);await send('✅ تم حفظ نص الرد.');return true;
 }
 const n=Number(t.replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
 const selected=Number.isInteger(n)&&n>0?state.entries[n-1]:state.entries.find(x=>normalize(x)===t);
 if(!selected){if(t.startsWith('.'))return false;await send('اختار رقمًا من القائمة.');return true;}
 state.selected=selected;state.expires=Date.now()+600000;
 await send('✏️ الأمر: '+selected+'\nابعت نص الرد الجديد في رسالة منفصلة. لحذف التعديل اكتب .حذف التعديل');return true;
}
export function editedSocket(sock,command) {
 const db=getDB();const value=db.messageOverrides?.[command];
 if(typeof value!=='string')return sock;
 let used=false;
 return new Proxy(sock,{get(target,prop){
  if(prop==='sendMessage')return (jid,payload,options)=>{
   if(!used && payload && typeof payload.text==='string'){used=true;return target.sendMessage(jid,{...payload,text:value},options);}
   return target.sendMessage(jid,payload,options);
  };
  return Reflect.get(target,prop);
 }});
}
