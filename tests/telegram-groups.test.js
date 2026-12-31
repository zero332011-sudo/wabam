import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleTelegramGroupMessage, handleTelegramGroupNewMembers } from '../src/telegram-groups.js';

function setup(text, options = {}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'wabam-tg-group-'));
  const config={dataDir:root,gamesAppUrl:'https://son.fadehost.app'};
  const calls={replies:[],bans:[],restrictions:[],permissions:[],promotions:[],titles:[],descriptions:[],links:0};
  const ctx={
    chat:{id:-1001234567890,type:'supergroup',title:'Test Group'},
    from:{id:101,first_name:'Tester'},
    message:{message_id:7,text,entities:[],...(options.replyTo?{reply_to_message:{from:{id:options.replyTo,first_name:'Target'}}}:{})},
    api:{
      getChatMember:async(_chatId,id)=>({status:id===999?(options.botAdmin===false?'member':'administrator'):(options.admin===false?'member':'administrator')}),
      getMe:async()=>({id:999}),
      getChat:async id=>({id,first_name:'Target',title:'Test Group'}),
      getChatMemberCount:async()=>3,
      exportChatInviteLink:async()=>{calls.links++;return 'https://t.me/+test'},
      setChatTitle:async(_id,title)=>calls.titles.push(title),
      setChatDescription:async(_id,description)=>calls.descriptions.push(description),
      setChatPermissions:async(_id,permissions)=>calls.permissions.push(permissions),
      banChatMember:async(_id,id)=>calls.bans.push(id),
      restrictChatMember:async(_id,id,opts)=>calls.restrictions.push({id,...opts}),
      promoteChatMember:async(_id,id,opts)=>calls.promotions.push({id,...opts})
    },
    reply:async(message,opts)=>{calls.replies.push({message,opts});return {message_id:8};}
  };
  return {ctx,config,calls,root,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}

test('Telegram group commands menu responds in a group',async()=>{
  const x=setup('.اوامر');
  try{
    assert.equal(await handleTelegramGroupMessage(x.ctx,x.config),true);
    assert.match(x.calls.replies[0].message,/أوامر مجموعات Telegram/);
  }finally{x.cleanup();}
});

test('Telegram .البوت reports live runtime and current group information',async()=>{
  const x=setup('.البوت');
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    const message=x.calls.replies[0].message;
    assert.match(message,/SON BOT — معلومات التشغيل/);
    assert.match(message,/النظام:/);
    assert.match(message,/ذاكرة العملية RSS:/);
    assert.match(message,/المجموعة الحالية: Test Group/);
    assert.match(message,/عدد الأعضاء: 3/);
  }finally{x.cleanup();}
});

test('nickname and group laws persist in the Telegram group store',async()=>{
  const x=setup('.لقبي فارس');
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    const file=path.join(x.root,'shared','telegram-groups.json');
    let data=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(data.users['tg:101'].nickname,'فارس');
    x.ctx.message.text='.تعديل القوانين الاحترام واجب';
    await handleTelegramGroupMessage(x.ctx,x.config);
    data=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(data.groups[String(x.ctx.chat.id)].laws,'الاحترام واجب');
  }finally{x.cleanup();}
});

test('moderation commands require group admin rights and a reply target',async()=>{
  const x=setup('.طرد',{admin:false,replyTo:202});
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    assert.equal(x.calls.bans.length,0);
    assert.match(x.calls.replies[0].message,/مشرفي المجموعة/);
  }finally{x.cleanup();}
});

test('group admin can mute a replied member when the bot is admin',async()=>{
  const x=setup('.كتم',{admin:true,botAdmin:true,replyTo:202});
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    assert.equal(x.calls.restrictions.length,1);
    assert.equal(x.calls.restrictions[0].id,202);
    assert.equal(x.calls.restrictions[0].permissions.can_send_messages,false);
  }finally{x.cleanup();}
});

test('group-wide mute updates default group permissions',async()=>{
  const x=setup('.كتم الجروب');
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    assert.equal(x.calls.permissions.length,1);
    assert.equal(x.calls.permissions[0].can_send_messages,false);
  }finally{x.cleanup();}
});

test('Telegram group welcome can be disabled by an administrator',async()=>{
  const x=setup('.ترحيب إيقاف');
  try{
    await handleTelegramGroupMessage(x.ctx,x.config);
    const file=path.join(x.root,'shared','telegram-groups.json');
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    assert.equal(data.groups[String(x.ctx.chat.id)].welcomeEnabled,false);
    x.ctx.message={message_id:8,new_chat_members:[{id:303,first_name:'New'}]};
    await handleTelegramGroupNewMembers(x.ctx,x.config);
    assert.equal(x.calls.replies.length,1);
  }finally{x.cleanup();}
});
