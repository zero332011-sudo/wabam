// Smoke test: sends every catalogued command through the real messageHandler
// with a mocked WhatsApp socket and no network. Usage:
//   node scripts/command-smoke-test.mjs [private|group] ['.cmd1|.cmd2']
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const ROOT=new URL('../whatsapp-bot', import.meta.url).pathname;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wabam-smoke-'));
process.env.DATA_DIR=tmp; process.env.SHARED_DATA_DIR=tmp+'/shared';
process.env.OWNER_NUMBER='201032219184';
process.chdir(tmp);
// mock network
globalThis.fetch=async()=>{throw new Error('NETWORK_DISABLED_IN_HARNESS')};
const { messageHandler } = await import(ROOT+'/handlers/messageHandler.js');
const { SON_COMMANDS } = await import(ROOT+'/commands/main/commandCatalog.js');
const DEV='201032219184@s.whatsapp.net', GROUP='120363000000000000@g.us', BOT='201000000000@s.whatsapp.net';
let sent=[];
const sock=new Proxy({
  user:{id:BOT,lid:'1111@lid'},
  sendMessage:async(j,c)=>{sent.push(c);return {key:{id:'X'+sent.length,remoteJid:j,fromMe:true},message:{}}},
  relayMessage:async(j,msg)=>{sent.push({relay:Object.keys(msg||{}).join(',')});return 'R'},
  groupMetadata:async()=>({id:GROUP,subject:'Test',participants:[{id:DEV,admin:'superadmin'},{id:BOT,admin:'admin'},{id:'201111111111@s.whatsapp.net',admin:null}]}),
  groupParticipantsUpdate:async()=>[], groupSettingUpdate:async()=>{}, groupUpdateSubject:async()=>{}, groupUpdateDescription:async()=>{},
  groupInviteCode:async()=>'ABC', groupRevokeInvite:async()=>'DEF', profilePictureUrl:async()=>{throw new Error('no pic')},
  updateProfileStatus:async()=>{}, updateProfileName:async()=>{}, readMessages:async()=>{}, sendPresenceUpdate:async()=>{},
  onWhatsApp:async(n)=>[{exists:true,jid:n}], groupFetchAllParticipating:async()=>({}), fetchStatus:async()=>({status:''}),
  updateBlockStatus:async()=>{}, groupLeave:async()=>{}, ev:{on(){},off(){}}, ws:{on(){}}, authState:{creds:{me:{id:BOT}}}
},{get(t,k){ if(k in t) return t[k]; if(k==='then') return undefined; return async()=>({}); }});
const out=[];
const ctxs=process.argv[2]==='private'?['private']:process.argv[2]==='group'?['group']:['private','group'];
const only=process.argv[3]?new Set(process.argv[3].split('|')):null;
for(const ctx of ctxs){
 for(const cmd of SON_COMMANDS){
  if(only&&!only.has(cmd)) continue;
  sent=[];
  const jid=ctx==='group'?GROUP:DEV;
  const m={key:{remoteJid:jid,id:'M'+Math.random(),fromMe:false,participant:ctx==='group'?DEV:undefined},pushName:'Dev',message:{conversation:cmd},messageTimestamp:Math.floor(Date.now()/1000)};
  let status, err='';
  const origErr=console.error, origLog=console.log, origWarn=console.warn; let herr='';console.log=console.warn=()=>{};console.error=(...a)=>{const t=a.map(String).join(' ');if(t.includes('HANDLER ERROR'))herr+=t.slice(0,300)};
  try{
   const r=await Promise.race([messageHandler(sock,{type:'notify',messages:[m]}).then(()=>true),new Promise(r=>setTimeout(()=>r('__TIMEOUT'),8000))]);
   status=r==='__TIMEOUT'?'timeout':(r?'handled':'unhandled');
  }catch(e){status='threw';err=String(e?.stack||e).split('\n').slice(0,3).join(' | ')}
  console.error=origErr;console.log=origLog;console.warn=origWarn;
  const reply=sent.map(c=>c.text||c.caption||Object.keys(c).join(',')).join(' || ').replace(/\s+/g,' ').slice(0,220);
  if(herr){status='threw';err=herr}
  out.push({ctx,cmd,status,err,replies:sent.length,reply});
 }
}
const outFile=path.join(os.tmpdir(),'wabam-smoke-'+(process.argv[2]||'all')+'.json');fs.writeFileSync(outFile,JSON.stringify(out,null,1));console.log('results:',outFile);
const c={};for(const o of out){c[o.ctx+':'+o.status]=(c[o.ctx+':'+o.status]||0)+1}
console.log(JSON.stringify(c));
const bad=out.filter(o=>o.status!=='handled'||!o.replies||/لم يُنفّذ في هذه المحادثة|لا يمكن تنفيذه في هذه المحادثة|الأمر .* غير موجود/.test(o.reply));
for(const o of bad) console.log('FAIL',o.ctx,o.cmd,o.status,o.replies?'':'(no reply)',o.err||o.reply.slice(0,120));
process.exitCode=bad.length?1:0;
setTimeout(()=>process.exit(process.exitCode||0),100);
