import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON mini-games accept answers and persist rewards and history',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-mini-games-'));
 try{
  const dbFile=path.join(directory,'data.json');
  const script=`
   import {catalogGamesCommand} from './whatsapp-bot/commands/games/catalogGames.js';
   import {getUser} from './whatsapp-bot/database/db.js';
   const jid='201000000040@s.whatsapp.net',message={key:{remoteJid:jid,id:'mini-game-test'}};
   const sent=[],sock={sendMessage:async(...args)=>{sent.push(args);return {};}};
   const run=text=>catalogGamesCommand(sock,message,text);
   await run('.رياضيات');
   const mathAnswer=getUser(jid).activeMiniGame.answers[0];
   const math=await run(mathAnswer);
   await run('.ألغاز');
   const riddleAnswer=getUser(jid).activeMiniGame.answers[0];
   const riddle=await run('.حل لغز '+riddleAnswer);
   const user=getUser(jid);
   console.log(JSON.stringify({math,riddle,wallet:user.wallet,xp:user.xp,stats:user.gameStats,history:user.gameHistory}));
  `;
  const cwd=path.basename(process.cwd())==='whatsapp-bot'?path.resolve(process.cwd(),'..'):process.cwd();
  const output=execFileSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000});
  const result=JSON.parse(output.trim().split('\\n').at(-1));
  assert.equal(result.math,true);assert.equal(result.riddle,true);
  assert.equal(result.wallet,20);assert.equal(result.xp,10);
  assert.equal(result.stats.wins,2);assert.equal(result.history.length,2);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
