import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON store supports invoices, property resale and player marketplace transfers',()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-store-expanded-'));
 try{
  const dbFile=path.join(directory,'data.json');
  const script=`
   import {storeCommand} from './whatsapp-bot/commands/economy/store.js';
   import {getDB,getUser,saveDB} from './whatsapp-bot/database/db.js';
   const seller='201000000010@s.whatsapp.net',buyer='201000000011@s.whatsapp.net';
   const sent=[];
   const sock={sendMessage:async(...args)=>{sent.push(args);return {};}};
   const msg=jid=>({key:{remoteJid:jid,id:'store-test'}});
   const a=getUser(seller),b=getUser(buyer);
   a.wallet=1000;a.properties={villa:1};
   b.wallet=200000;saveDB(getDB());
   const run=(jid,cmd)=>storeCommand(sock,msg(jid),cmd);
   const invoices=await run(seller,'.فواتيري');
   const list=await run(seller,'.سيارات');
   const listing=await run(seller,'.عرض للبيع فيلا 100000');
   const id=getDB().marketplace[0].id;
   const market=await run(buyer,'.سوق');
   const purchase=await run(buyer,'.شراء من لاعب '+id);
   console.log(JSON.stringify({invoices,list,listing,market,purchase,seller:a,buyer:b,marketplace:getDB().marketplace}));
  `;
  const cwd=path.basename(process.cwd())==='whatsapp-bot'?path.resolve(process.cwd(),'..'):process.cwd();
  const output=execFileSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000});
  const result=JSON.parse(output.trim().split('\\n').at(-1));
  assert.equal(result.invoices,true);assert.equal(result.list,true);assert.equal(result.listing,true);
  assert.equal(result.market,true);assert.equal(result.purchase,true);
  assert.equal(result.seller.properties.villa,0);
  assert.equal(result.buyer.properties.villa,1);
  assert.equal(result.seller.wallet,101000);
  assert.equal(result.marketplace[0].status,'sold');
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
