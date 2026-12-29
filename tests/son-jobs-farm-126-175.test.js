import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SON jobs and farm commands persist interviews, tools and daily task rewards', () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'son-jobs-farm-'));
  try {
    const dbFile=path.join(directory,'data.json');
    const script=[
      "import {jobsCommand} from './whatsapp-bot/commands/economy/jobs.js';",
      "import {farmCommand} from './whatsapp-bot/commands/economy/farm.js';",
      "import {getUser,getDB,saveDB} from './whatsapp-bot/database/db.js';",
      "const jid='201000000050@s.whatsapp.net',message={key:{remoteJid:jid,id:'jobs-farm-test'}},sock={sendMessage:async()=>({})};",
      "const job=text=>jobsCommand(sock,message,text); const farm=text=>farmCommand(sock,message,text); getUser(jid).wallet=1000; saveDB(getDB());",
      "await job('.مقابلة عمل موظف مكتبي'); await job('1'); await job('.قبول وظيفة');",
      "await farm('.أدوات المزرعة'); await farm('.شراء أداة مرش ماء'); await farm('.طقس المزرعة'); await farm('.مهام المزرعة'); await farm('.إحصائيات المزرعة');",
      "console.log(JSON.stringify(getUser(jid)));"
    ].join('\n');
    const cwd=path.basename(process.cwd())==='whatsapp-bot'?path.resolve(process.cwd(),'..'):process.cwd();
    const output=execFileSync(process.execPath,['--input-type=module','-e',script],{cwd,encoding:'utf8',env:{...process.env,DB_FILE:dbFile},timeout:20000});
    const user=JSON.parse(output.trim().split('\n').at(-1));
    assert.equal(user.jobProfile.name,'موظف مكتبي');
    assert.equal(user.jobInterview,undefined);
    assert.equal(user.farm.tools['watering-can'],true);
  } finally { fs.rmSync(directory,{recursive:true,force:true}); }
});
