import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON friend challenge can be invited, accepted and completed by its two players',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-challenge-'));
 try{
  const dbFile=path.join(directory,'data.json');
  const script=`
   import {competitionCommand} from './whatsapp-bot/system/competition.js';
   import {getDB,getUser,saveDB} from './whatsapp-bot/database/db.js';
   const group='120000000000000000@g.us',a='201000000020@s.whatsapp.net',b='201000000021@s.whatsapp.net';
   const sent=[],sock={sendMessage:async(...args)=>{sent.push(args);return {};}};
   const msg=(sender,mentioned=[])=>({key:{remoteJid:group,participant:sender,id:'challenge-test'},message:{extendedTextMessage:{contextInfo:{mentionedJid:mentioned}}}});
   const run=(sender,command,mentioned=[])=>competitionCommand(sock,msg(sender,mentioned),command);
   await run(a,'.تحدي صديق @لاعب',[b]);
   const db=getDB(),challenge=db.friendChallenges[0];
   const accepted=await run(b,'.قبول تحدي '+challenge.id);
   const answer=await run(b,'.اجابة '+challenge.answer[0]);
   console.log(JSON.stringify({accepted,answer,challenge,user:getUser(b),scores:db.competitionScores[group]}));
  `;
  const cwd=path.basename(process.cwd())==='whatsapp-bot'?path.resolve(process.cwd(),'..'):process.cwd();
  const output=execFileSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000});
  const result=JSON.parse(output.trim().split('\\n').at(-1));
  assert.equal(result.accepted,true);assert.equal(result.answer,true);
  assert.equal(result.challenge.status,'completed');
  assert.equal(result.challenge.winner,'201000000021@s.whatsapp.net');
  assert.equal(result.user.wallet,10);
  assert.equal(result.scores['201000000021@s.whatsapp.net'],10);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
