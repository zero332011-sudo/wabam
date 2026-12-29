import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON profile deletion preserves balances, game progress, property, work and linked-session data', () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-profile-delete-'));
  try {
    const dbFile=path.join(directory,'data.json');
    const script=`
      import { first100Command } from './whatsapp-bot/commands/main/first100.js';
      import { getDB, getUser, saveDB } from './whatsapp-bot/database/db.js';
      const jid='201000000099@s.whatsapp.net';
      const user=getUser(jid);
      Object.assign(user,{
        nickname:'مالك',country:'مصر',city:'القاهرة',bio:'نبذة',
        wallet:1234,bank:5678,xp:987,moneyPoints:45,
        properties:{villa:2},jobProfile:{name:'موظف مكتبي'},
        farm:{level:4},gameStats:{wins:12}
      });
      const db=getDB();
      db.linkedSessions ||= {};
      db.linkedSessions[jid]={number:'201000000099',active:true};
      saveDB(db);
      const message={key:{remoteJid:jid,id:'profile-delete-test'}};
      const sock={sendMessage:async()=>({})};
      const request=await first100Command(sock,message,'.حذف بياناتي');
      const confirmation=await first100Command(sock,message,'.تأكيد حذف بياناتي');
      const saved=getUser(jid),stored=getDB();
      console.log(JSON.stringify({request,confirmation,user:saved,session:stored.linkedSessions[jid]}));
    `;
    const output=execFileSync(process.execPath,['--input-type=module','-e',script],{
      cwd:process.cwd(),encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000
    });
    const result=JSON.parse(output.trim());
    assert.equal(result.request,true);
    assert.equal(result.confirmation,true);
    assert.equal(result.user.wallet,1234);
    assert.equal(result.user.bank,5678);
    assert.equal(result.user.xp,987);
    assert.equal(result.user.moneyPoints,45);
    assert.deepEqual(result.user.properties,{villa:2});
    assert.deepEqual(result.user.jobProfile,{name:'موظف مكتبي'});
    assert.deepEqual(result.user.farm,{level:4});
    assert.deepEqual(result.user.gameStats,{wins:12});
    assert.deepEqual(result.session,{number:'201000000099',active:true});
    assert.equal(result.user.country,undefined);
    assert.equal(result.user.city,undefined);
    assert.equal(result.user.bio,undefined);
    assert.equal(result.user.nickname,'عضو جديد');
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
