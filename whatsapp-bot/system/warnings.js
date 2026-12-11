import {getDB,saveDB} from '../database/db.js';
import {jidNumber} from '../utils/helpers.js';

export function addWarning(group,jid) {
 const db=getDB(); db.users[jid]||={jid,nickname:'عضو جديد',rank:1,bank:40,wallet:0,hearts:3,warnings:0};
 const u=db.users[jid]; u.warnings=(u.warnings||0)+1; let muted=false;
 if(u.warnings>=3){db.muted[jid]={group,until:Date.now()+30*60*1000,manual:false,aliases:[jid]};u.warnings=0;muted=true;}
 saveDB(db); return {warnings:u.warnings,muted};
}

const identityValues = (jid, aliases = []) => [...new Set([jid, ...(Array.isArray(aliases) ? aliases : [aliases])]
 .filter(value => typeof value === 'string' && value.length))];
const sameIdentity = (a, b) => a === b || (jidNumber(a) && jidNumber(a) === jidNumber(b));

export function isMuted(jid,group,aliases=[]) {
 const candidates=identityValues(jid,aliases);
 const db=getDB();
 let changed=false;
 for(const [key,mute] of Object.entries(db.muted||{})) {
  if(mute.group&&group&&mute.group!==group) continue;
  if(Number(mute.until)>0&&Number(mute.until)<=Date.now()) {
   delete db.muted[key];
   changed=true;
   continue;
  }
  const stored=identityValues(key,mute.aliases||[]);
  if(candidates.some(candidate=>stored.some(alias=>sameIdentity(candidate,alias)))) {
   if(changed) saveDB(db);
   return true;
  }
 }
 if(changed) saveDB(db);
 return false;
}

export function removeMute(jid) {
 const db=getDB();
 for(const [key,mute] of Object.entries(db.muted||{})) {
  const stored=identityValues(key,mute.aliases||[]);
  if(stored.some(alias=>sameIdentity(alias,jid))) delete db.muted[key];
 }
 saveDB(db);
}
