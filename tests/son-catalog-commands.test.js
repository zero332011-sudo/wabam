import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON profile and virtual wallet commands persist safely without resetting balances', () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-catalog-'));
  try {
    const dbFile=path.join(directory,'data.json');
    const script=`
      import { catalogCommand } from './whatsapp-bot/system/catalogCommands.js';
      import { getDB,getUser,saveDB } from './whatsapp-bot/database/db.js';
      const jid='201000000002@s.whatsapp.net';
      const message={key:{remoteJid:jid,id:'catalog-test'}};
      const sent=[];
      const sock={sendMessage:async(...args)=>{sent.push(args);return {};}};
      const user=getUser(jid); user.wallet=1000; user.bank=100; saveDB(getDB());
      const run=command=>catalogCommand(sock,message,command);
      const deposit=await run('.إيداع 100');
      const daily=await run('.يومي');
      const country=await run('.بلدي مصر');
      const bio=await run('.تعديل النبذة اختبار');
      const deletionRequest=await run('.حذف بياناتي');
      const deletionConfirm=await run('.تأكيد حذف بياناتي');
      console.log(JSON.stringify({deposit,daily,country,bio,deletionRequest,deletionConfirm,wallet:user.wallet,bank:user.bank,profile:user.profile}));
    `;
    const output=execFileSync(process.execPath,['--input-type=module','-e',script],{
      cwd:(fs.existsSync(path.join(process.cwd(),'whatsapp-bot'))?process.cwd():path.resolve(process.cwd(),'..')),encoding:'utf8',env:{...process.env,DB_FILE:dbFile}
    });
    const result=JSON.parse(output.trim().split('\\n').at(-1));
    assert.equal(result.deposit,true);
    assert.equal(result.daily,true);
    assert.equal(result.country,true);
    assert.equal(result.bio,true);
    assert.equal(result.deletionRequest,true);
    assert.equal(result.deletionConfirm,true);
    assert.equal(result.bank,200);
    assert.equal(result.wallet,1150);
    assert.equal(result.profile.country,undefined);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
