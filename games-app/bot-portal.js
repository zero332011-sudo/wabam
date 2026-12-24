import fs from 'node:fs';
import path from 'node:path';
import { commandPreviewGroups } from './command-previews.js';
export function createBotPortal({ dataRoot, currentSession, readBody, sendJson }) {
  const file = path.join(dataRoot, 'games', 'bot-portal.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if(e.code === 'ENOENT') return {}; throw e; } };
  const write = data => { fs.mkdirSync(path.dirname(file), {recursive:true}); const tmp=file+'.tmp'; fs.writeFileSync(tmp, JSON.stringify(data), {mode:0o600}); fs.renameSync(tmp,file); };
  return async (req,res,url) => {
    if (!url.pathname.startsWith('/api/bot/portal/')) return false;
    const reply=(status,obj)=>{sendJson(res,status,obj);return true;};
    const user=currentSession(req)?.session?.user;
    if (!user || user.role==='guest' || !user.name) return reply(401,{ok:false,error:'سجّل الدخول بحساب SON أولاً.'});
    const key=JSON.stringify([user.role || 'player',user.name]);
    const action=url.pathname.slice('/api/bot/portal/'.length);
    if (action==='commands' && req.method==='GET') {
      const commands=commandPreviewGroups.flatMap(g=>(g.commands||[]).map(c=>({category:g.category,command:c.command,description:c.description,aliases:c.aliases||[]})));
      return reply(200,{ok:true,commands});
    }
    try {
      if (action==='settings' && req.method==='GET') return reply(200,{ok:true,settings:read()[key]?.settings || {prefix:'.',games:true,anime:true}});
      if (action==='activity' && req.method==='GET') return reply(200,{ok:true,activity:read()[key]?.activity || []});
      if (action==='settings' && req.method==='POST') {
        const origin=req.headers.origin;
        if (!origin || new URL(origin).host !== req.headers.host) return reply(403,{ok:false,error:'طلب غير مسموح.'});
        const b=await readBody(req,2000);
        if (!['.','!','/',''].includes(b.prefix) || typeof b.games!=='boolean' || typeof b.anime!=='boolean') return reply(400,{ok:false,error:'إعدادات غير صالحة.'});
        const data=read(), old=data[key] || {};
        const settings={prefix:b.prefix,games:b.games,anime:b.anime};
        data[key]={settings,activity:[{type:'settings_saved',at:new Date().toISOString()},...(old.activity||[])].slice(0,100)};
        write(data); return reply(200,{ok:true,settings});
      }
      return reply(404,{ok:false,error:'غير موجود.'});
    } catch { return reply(500,{ok:false,error:'تعذر حفظ أو قراءة البيانات.'}); }
  };
}
