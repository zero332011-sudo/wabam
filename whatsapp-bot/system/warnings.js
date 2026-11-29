import {getDB,saveDB} from '../database/db.js';
import {jidNumber} from '../utils/helpers.js';
export function addWarning(group,jid) {
 const db=getDB(); db.users[jid]||={jid,nickname:'عضو جديد',rank:1,bank:40,wallet:0,hearts:3,warnings:0};
 const u=db.users[jid]; u.warnings=(u.warnings||0)+1; let muted=false;
 if(u.warnings>=3){db.muted[jid]={group,until:Date.now()+30*60*1000,manual:false};u.warnings=0;muted=true;}
 saveDB(db); return {warnings:u.warnings,muted};
}
export function isMuted(jid,group) {
 const db=getDB(),key=db.muted[jid]?jid:Object.keys(db.muted).find(x=>jidNumber(x)&&jidNumber(x)===jidNumber(jid));
 if(!key)return false;
 const mute=db.muted[key]; if(mute.group&&group&&mute.group!==group)return false;
 if(Number(mute.until)>0&&Number(mute.until)<=Date.now()){delete db.muted[key];saveDB(db);return false;}
 return true;
}
export function removeMute(jid) {
 const db=getDB(); for(const key of Object.keys(db.muted))if(key===jid||(jidNumber(key)&&jidNumber(key)===jidNumber(jid)))delete db.muted[key]; saveDB(db);
}