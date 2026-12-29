import {getDB,getUser,saveDB} from '../../database/db.js';
const normalize=value=>String(value||'').normalize('NFKC').toLocaleLowerCase('ar').replace(/[ًٌٍَُِّْـ]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]/gu,'');
const send=(sock,jid,message,text)=>sock.sendMessage(jid,{text},{quoted:message});
const random=(max)=>Math.floor(Math.random()*max);
const WORDS=['مدرسة','مغامرة','مجرة','مكتبة','برمجة','بطولة','صداقة','مزرعة'];
const RIDDLES=[{q:'شيء له أسنان ولا يعض، ما هو؟',a:['المشط']},{q:'ما الشيء الذي كلما أخذت منه كبر؟',a:['الحفرة']},{q:'ما الذي يكتب ولا يقرأ؟',a:['القلم']}];
const QUIZ=[{q:'ما أكبر كوكب في المجموعة الشمسية؟',a:['المشتري','jupiter']},{q:'كم عدد قارات العالم؟',a:['7','سبع','سبعة']},{q:'ما عاصمة اليابان؟',a:['طوكيو','tokyo']}];
const TRUE_FALSE=[{q:'الشمس نجم. (صح أم خطأ؟)',a:['صح','صحيح']},{q:'عدد أيام الأسبوع ثمانية. (صح أم خطأ؟)',a:['خطأ','خطا','غلط']},{q:'الماء يتكون من الهيدروجين والأكسجين. (صح أم خطأ؟)',a:['صح','صحيح']}];
function ensure(user){user.gameStats||={played:0,wins:0,losses:0,points:0};user.gameHistory||=[];return user;}
function start(user,type,question,answers,prompt){user.activeMiniGame={type,question,answers:answers.map(normalize),startedAt:Date.now(),expiresAt:Date.now()+120000};return prompt;}
export async function catalogGamesCommand(sock,message,rawText){
 const jid=message.key.remoteJid;
 const sender=jid.endsWith('@g.us')?(message.key.participantPn||message.key.participantAlt||message.key.senderPn||message.key.participant||jid):(message.key.remoteJidAlt||message.key.senderPn||message.key.participantPn||message.key.participantAlt||message.key.participant||jid);
 const text=String(rawText||'').trim(),db=getDB(),user=ensure(getUser(sender));
 const sendText=body=>send(sock,jid,message,body);
 const commands=['.حجر ورقة مقص','.ذاكرة','.رياضيات','.كلمات','.ترتيب كلمات','.صح خطأ','.معلومات عامة','.ألغاز','.حل لغز','.نتيجة اللعبة','.سجل الألعاب','.إحصائيات الألعاب','.أفضل لاعب','.نقاط الألعاب','.مكافآت الألعاب','.تدريب اللعبة','.قواعد اللعبة','.لعب','.لعبة'];
 if(!text.startsWith('.')&&user.activeMiniGame){
  const game=user.activeMiniGame;
  if(Date.now()>Number(game.expiresAt||0)){delete user.activeMiniGame;saveDB(db);await sendText('⌛ انتهى وقت اللعبة. ابدأ جولة جديدة من قائمة الألعاب.');return true;}
  const answer=normalize(text);
  if(!game.answers.includes(answer)){await sendText('❌ إجابة غير صحيحة. حاول مرة أخرى قبل انتهاء الوقت.');return true;}
  delete user.activeMiniGame;user.gameStats.played++;user.gameStats.wins++;user.gameStats.points+=10;user.wallet=Number(user.wallet||0)+10;user.xp=Number(user.xp||0)+5;
  user.gameHistory.push({type:game.type,question:game.question,won:true,at:Date.now(),points:10});if(user.gameHistory.length>100)user.gameHistory=user.gameHistory.slice(-100);
  saveDB(db);await sendText('🏆 إجابة صحيحة! حصلت على 10 ج و5 XP.');return true;
 }
 if(!text.startsWith('.'))return false;
 const cmd=commands.find(x=>text===x||text.startsWith(x+' '));
 if(!cmd)return false;
 if(cmd==='.حجر ورقة مقص'){
  const choice=text.slice(cmd.length).trim();
  if(!choice){await sendText('اكتب اختيارك: .حجر ورقة مقص حجر أو ورقة أو مقص');return true;}
  const choices=['حجر','ورقة','مقص'],player=choices.find(x=>normalize(x)===normalize(choice));
  if(!player){await sendText('الاختيار يجب أن يكون حجر أو ورقة أو مقص.');return true;}
  const bot=choices[random(3)],win=player===bot?0:((player==='حجر'&&bot==='مقص')||(player==='ورقة'&&bot==='حجر')||(player==='مقص'&&bot==='ورقة')?1:-1);
  user.gameStats.played++;if(win>0){user.gameStats.wins++;user.gameStats.points+=5;user.wallet=Number(user.wallet||0)+5;}else if(win<0)user.gameStats.losses++;user.gameHistory.push({type:'حجر ورقة مقص',won:win>0,at:Date.now(),points:win>0?5:0});saveDB(db);
  await sendText('🎮 اختيارك: '+player+'\nاختيار SON BOT: '+bot+'\n'+(win>0?'🏆 فزت! +5 ج':win===0?'🤝 تعادل!':'حاول مرة أخرى!'));return true;
 }
 if(cmd==='.ذاكرة'){
  const sequence=Array.from({length:4},()=>['🍎','🚀','⭐','🐱','⚽','🌙'][random(6)]);
  const answer=sequence.join('');
  const prompt=start(user,'ذاكرة','احفظ الرموز بالترتيب', [answer,sequence.join(' ')], '🧠 احفظ هذه الرموز ثم أرسلها بالترتيب خلال دقيقتين:\n'+sequence.join(' '));
  saveDB(db);await sendText(prompt);return true;
 }
 if(cmd==='.رياضيات'){
  const a=random(20)+1,b=random(20)+1,answer=String(a+b);
  const prompt=start(user,'رياضيات',a+' + '+b,[answer],'🧮 احسب: '+a+' + '+b+'\nأرسل الناتج.');
  saveDB(db);await sendText(prompt);return true;
 }
 if(cmd==='.كلمات'||cmd==='.ترتيب كلمات'){
  const word=WORDS[random(WORDS.length)],scrambled=[...word].sort(()=>Math.random()-.5).join(' ');
  start(user,'كلمات',scrambled,[word],'🔤 رتّب الحروف لتكوين كلمة صحيحة:\n'+scrambled+'\nأرسل الكلمة كاملة.');
  saveDB(db);await sendText('🔤 رتّب الحروف لتكوين كلمة صحيحة:\n'+scrambled+'\nأرسل الكلمة كاملة.');return true;
 }
 if(cmd==='.صح خطأ'||cmd==='.معلومات عامة'){
  const question=cmd==='.صح خطأ'?TRUE_FALSE[random(TRUE_FALSE.length)]:QUIZ[random(QUIZ.length)];
  start(user,cmd.slice(1),question.q,question.a,'❓ '+question.q+'\nأرسل إجابتك.');
  saveDB(db);await sendText('❓ '+question.q+'\nأرسل إجابتك.');return true;
 }
 if(cmd==='.ألغاز'){
  const riddle=RIDDLES[random(RIDDLES.length)];
  start(user,'لغز',riddle.q,riddle.a,'🧩 '+riddle.q+'\nأرسل إجابتك أو استخدم .حل لغز إجابتك.');
  saveDB(db);await sendText('🧩 '+riddle.q+'\nأرسل إجابتك أو استخدم .حل لغز إجابتك.');return true;
 }
 if(cmd==='.حل لغز'){
  const game=user.activeMiniGame;
  const answer=normalize(text.slice(cmd.length));
  if(!game||game.type!=='لغز'){await sendText('ابدأ لغزًا أولًا باستخدام .ألغاز.');return true;}
  if(!answer){await sendText('اكتب إجابتك بعد الأمر: .حل لغز إجابتك');return true;}
  if(!game.answers.includes(answer)){await sendText('❌ إجابة غير صحيحة. حاول مرة أخرى.');return true;}
  delete user.activeMiniGame;user.gameStats.played++;user.gameStats.wins++;user.gameStats.points+=10;user.wallet=Number(user.wallet||0)+10;user.xp=Number(user.xp||0)+5;
  user.gameHistory.push({type:'لغز',won:true,at:Date.now(),points:10});saveDB(db);await sendText('🏆 إجابة صحيحة! حصلت على 10 ج و5 XP.');return true;
 }
 if(cmd==='.نتيجة اللعبة'){await sendText('🎮 آخر نتيجة: '+(user.gameHistory.at(-1)?.won?'فوز 🏆':'لا توجد نتيجة فوز مسجلة')+'\nإجمالي المباريات: '+user.gameStats.played+'\nالفوز: '+user.gameStats.wins+'\nالخسارة: '+user.gameStats.losses);return true;}
 if(cmd==='.سجل الألعاب'){await sendText('📜 سجل الألعاب\n'+(user.gameHistory.slice(-12).reverse().map(x=>'• '+x.type+' — '+(x.won?'فوز':'خسارة')+' — '+new Date(x.at).toLocaleDateString('ar-EG')).join('\n')||'لا توجد مباريات مسجلة.'));return true;}
 if(cmd==='.إحصائيات الألعاب'||cmd==='.نقاط الألعاب'){await sendText('📊 إحصائياتك\nالمباريات: '+user.gameStats.played+'\nالفوز: '+user.gameStats.wins+'\nالخسارة: '+user.gameStats.losses+'\nنقاط الألعاب: '+user.gameStats.points);return true;}
 if(cmd==='.أفضل لاعب'){
  const top=Object.entries(db.users||{}).map(([id,u])=>({id,points:Number(u.gameStats?.points||0)})).sort((a,b)=>b.points-a.points).slice(0,10);
  await sendText('🏆 أفضل لاعبي SON BOT\n'+(top.length?top.map((x,i)=>(i+1)+'. '+x.id.split('@')[0]+' — '+x.points+' نقطة').join('\n'):'لا توجد نتائج بعد.'));return true;
 }
 if(cmd==='.مكافآت الألعاب'){await sendText('🎁 مكافآت الألعاب\nالفوز في لعبة سريعة: 5–10 ج حسب اللعبة.\nكل إجابة صحيحة: +5 XP.');return true;}
 if(cmd==='.تدريب اللعبة'||cmd==='.قواعد اللعبة'||cmd==='.لعب'||cmd==='.لعبة'){
  await sendText('🎮 ألعاب SON BOT\n• .حجر ورقة مقص حجر\n• .ذاكرة\n• .رياضيات\n• .كلمات\n• .صح خطأ\n• .معلومات عامة\n• .ألغاز\nأجب برسالة عادية بعد بدء الجولة. مدة الجولة دقيقتان.');return true;
 }
 return false;
}
