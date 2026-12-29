import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON job interview, numeric answer and offer acceptance create a persisted job profile',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-jobs-'));
 try{
  const dbFile=path.join(directory,'data.json');
  const script=`
   import {jobsCommand} from './whatsapp-bot/commands/economy/jobs.js';
   import {getDB,getUser} from './whatsapp-bot/database/db.js';
   const jid='201000000030@s.whatsapp.net',message={key:{remoteJid:jid,id:'jobs-test'}};
   const sent=[],sock={sendMessage:async(...args)=>{sent.push(args);return {};}};
   const run=text=>jobsCommand(sock,message,text);
   const interview=await run('.مقابلة عمل موظف مكتبي');
   const answer=await run('1');
   const accepted=await run('.قبول وظيفة');
   console.log(JSON.stringify({interview,answer,accepted,user:getUser(jid),db:getDB()}));
  `;
  const cwd=path.basename(process.cwd())==='whatsapp-bot'?path.resolve(process.cwd(),'..'):process.cwd();
  const output=execFileSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000});
  const result=JSON.parse(output.trim().split('\n').at(-1));
  assert.equal(result.interview,true);assert.equal(result.answer,true);assert.equal(result.accepted,true);
  assert.equal(result.user.jobProfile.name,'موظف مكتبي');
  assert.equal(result.user.jobInterview,undefined);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
