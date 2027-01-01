import * as baileys from '@whiskeysockets/baileys';

const PAGE = String.raw`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#080914"><title>SON BOT • FIREWORKS</title>
<style>
*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#080914;color:#fff;font-family:system-ui,sans-serif}
canvas{position:fixed;inset:0;width:100%;height:100%;display:block}
#shade{position:fixed;inset:0;background:radial-gradient(ellipse at 50% 42%,transparent 0%,#08091435 52%,#080914d9 100%);pointer-events:none}
#top{position:fixed;top:max(18px,env(safe-area-inset-top));left:14px;right:14px;text-align:center;pointer-events:none}
#brand{font-size:clamp(12px,3vw,15px);letter-spacing:.42em;color:#a9a7ff;font-weight:800;text-shadow:0 0 18px #7772ff}
#name{margin-top:15px;font:500 clamp(28px,8vw,48px)/1.2 Georgia,serif;letter-spacing:.12em;color:#fff2c9;text-shadow:0 0 14px #f7bd64,0 0 36px #9b70ff;overflow-wrap:anywhere}
#sub{margin-top:8px;font-size:12px;color:#d5d3e9;letter-spacing:.12em}
#bottom{position:fixed;bottom:max(18px,env(safe-area-inset-bottom));left:14px;right:14px;display:flex;justify-content:center;gap:10px;align-items:center}
button{border:1px solid #aaa4ff66;background:#15162ccc;color:#f5edff;border-radius:99px;padding:10px 16px;font:600 12px system-ui;backdrop-filter:blur(12px)}
#hint{position:fixed;bottom:max(64px,calc(env(safe-area-inset-bottom) + 58px));left:0;right:0;text-align:center;color:#b8b5d5;font-size:11px;pointer-events:none}
</style></head><body>
<canvas id="sky"></canvas><div id="shade"></div>
<header id="top"><div id="brand">✦ SON BOT ✦</div><div id="name"></div><div id="sub">A LITTLE CELEBRATION • MADE WITH SON</div></header>
<div id="hint">اضغط على الشاشة لإطلاق عرض جديد ✨</div>
<div id="bottom"><button id="sound" type="button">♫ تشغيل الصوت</button><button id="burst" type="button">✦ عرض جديد</button></div>
<script>
'use strict';
const D=__DATA__;
const canvas=document.getElementById('sky'),ctx=canvas.getContext('2d');
let W=0,H=0,dpr=1,raf=0,lastLaunch=0,audio=null,soundOn=false;
const colors=['#f6c96d','#a99cff','#ff8eaa','#8de3dc','#fff0bd','#c9a6ff'];
const rockets=[],sparks=[];
const rand=(a,b)=>a+Math.random()*(b-a);
function resize(){dpr=Math.min(devicePixelRatio||1,2);W=innerWidth;H=innerHeight;canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr);ctx.setTransform(dpr,0,0,dpr,0,0)}
addEventListener('resize',resize,{passive:true});resize();
const name=document.getElementById('name');name.textContent=D.name||'احتفال';
function tone(freq,when,duration=.45){if(!audio||!soundOn)return;const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.setValueAtTime(freq,when);g.gain.setValueAtTime(.0001,when);g.gain.exponentialRampToValueAtTime(.045,when+.02);g.gain.exponentialRampToValueAtTime(.0001,when+duration);o.connect(g);g.connect(audio.destination);o.start(when);o.stop(when+duration+.02)}
function toggleSound(){try{if(!audio)audio=new(window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume();soundOn=!soundOn;document.getElementById('sound').textContent=soundOn?'♫ إيقاف الصوت':'♫ تشغيل الصوت';if(soundOn)tone(660,audio.currentTime,.2)}catch{soundOn=false}}
function launch(x=rand(W*.15,W*.85),target=rand(H*.18,H*.48)){rockets.push({x,y:H+5,tx:x,ty:target,vy:rand(5.4,8.2),color:colors[Math.random()*colors.length|0]})}
function explode(x,y,color){const count=rand(48,78)|0;for(let i=0;i<count;i++){const a=rand(0,Math.PI*2),speed=rand(1,4.3);sparks.push({x,y,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,life:1,decay:rand(.009,.018),size:rand(1,2.8),color})}if(soundOn&&audio){tone(rand(380,760),audio.currentTime,.55)}}
function frame(){ctx.fillStyle='rgba(8,9,20,.22)';ctx.fillRect(0,0,W,H);
 if(Date.now()-lastLaunch>1250){lastLaunch=Date.now();launch()}
 for(let i=rockets.length-1;i>=0;i--){const r=rockets[i];r.y-=r.vy;ctx.fillStyle=r.color;ctx.fillRect(r.x,r.y,2,9);if(r.y<=r.ty){explode(r.x,r.y,r.color);rockets.splice(i,1)}}
 for(let i=sparks.length-1;i>=0;i--){const p=sparks[i];p.x+=p.vx;p.y+=p.vy;p.vy+=.025;p.vx*=.987;p.vy*=.987;p.life-=p.decay;if(p.life<=0){sparks.splice(i,1);continue}ctx.globalAlpha=Math.max(0,p.life);ctx.fillStyle=p.color;ctx.shadowBlur=12;ctx.shadowColor=p.color;ctx.fillRect(p.x,p.y,p.size,p.size)}
 ctx.globalAlpha=1;ctx.shadowBlur=0;raf=requestAnimationFrame(frame)}
function pointer(e){launch(e.clientX,rand(H*.2,H*.5))}
canvas.addEventListener('pointerdown',pointer,{passive:true});
document.getElementById('sound').addEventListener('click',toggleSound);
document.getElementById('burst').addEventListener('click',()=>{for(let i=0;i<3;i++)setTimeout(()=>launch(rand(W*.18,W*.82),rand(H*.18,H*.45)),i*180)});
for(let i=0;i<3;i++)setTimeout(()=>launch(rand(W*.2,W*.8),rand(H*.2,H*.45)),i*400);
frame();
addEventListener('pagehide',()=>cancelAnimationFrame(raf),{once:true});
</script></body></html>`;

function canSendInlineHtml() {
  return typeof baileys.generateBotHtmlResponse === 'function' &&
    typeof baileys.generateWAMessageFromContent === 'function' &&
    typeof baileys.generateMessageIDV2 === 'function' &&
    Boolean(baileys.proto?.Message?.ProtocolMessage?.Type);
}

async function sendInlineHtml(sock, jid, content, options = {}) {
  const { generateBotHtmlResponse, generateWAMessageFromContent, generateMessageIDV2, proto } = baileys;
  const generated = generateBotHtmlResponse({ ...content, rich: false }, options);
  const waMsg = generateWAMessageFromContent(jid, generated, options);
  await sock.relayMessage(jid, waMsg.message, { ...options, messageId: waMsg.key.id });

  const userJid = sock.authState?.creds?.me?.id || sock.user?.id;
  const editContent = proto.Message.fromObject({
    botForwardedMessage: {
      message: {
        protocolMessage: {
          key: { remoteJid: jid, fromMe: true, id: waMsg.key.id },
          type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
          editedMessage: waMsg.message
        }
      }
    }
  });
  const editMessage = generateWAMessageFromContent(jid, editContent, {
    logger: sock.logger,
    userJid,
    messageId: generateMessageIDV2(userJid || jid)
  });
  await sock.relayMessage(jid, editMessage.message, { ...options, messageId: editMessage.key.id });
  return waMsg;
}

export async function sendSonFireworks(sock, jid, quoted, rawName = '') {
  const name = String(rawName || '').trim().slice(0, 40) || 'احتفال';
  const html = PAGE.replace('__DATA__', () => JSON.stringify({ name }).replace(/</g, '\\u003c'));
  const content = { title: 'SON BOT • FIREWORKS', rich: false, html };
  try {
    if (canSendInlineHtml()) {
      await sendInlineHtml(sock, jid, content, { quoted });
      return true;
    }
    if (typeof sock.sendRichHtml === 'function') {
      await sock.sendRichHtml(jid, content, { quoted });
      return true;
    }
    await sock.sendMessage(jid, { text: '🎆 لوحة SON BOT التفاعلية غير مدعومة في إصدار واتساب الحالي.' }, { quoted });
    return true;
  } catch (error) {
    console.error('[SON FIREWORKS ERROR]', error?.stack || error);
    await sock.sendMessage(jid, { text: '🎆 ' + name + String.fromCharCode(10) + 'تعذر فتح اللوحة التفاعلية على هذا الاتصال.' }, { quoted });
    return true;
  }
}
