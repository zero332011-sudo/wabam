import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { publicSiteUrl } from '../../src/public-url.js';
import { embedYugiohImages } from './yugiohImages.js';

const GAME_APP_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../games-app/public/play.html'
);
const SITE_APP_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../games-app/public/index.html'
);
const CHESS_HTML_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  './html/chess.html'
);
const XO_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './html/xo-computer.html');
const YUGIOH_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './html/yugioh-whatsapp.html');
const LUDO_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './html/ludo.html');
const SPY_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './html/spy.html');
const GUESS_HTML_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), './html/guess.html');
const INLINE_GAMES = new Set(['chess', 'ludo', 'xo', 'guess', 'spy', 'yugioh', 'site']);
const MAX_INLINE_HTML_BYTES = 960 * 1024;

async function readChessHtml() {
  const html = await readFile(CHESS_HTML_PATH, 'utf8');
  if (!html.trim()) throw new Error('ملف الشطرنج فارغ.');
  if (Buffer.byteLength(html, 'utf8') > MAX_INLINE_HTML_BYTES) {
    throw new Error('ملف الشطرنج أكبر من الحد الآمن للعرض داخل المحادثة.');
  }
  return html;
}

export function buildGamesInlineHtml(html, game = '', options = {}) {
  if (typeof html !== 'string' || !html.trim()) throw new Error('ملف الألعاب فارغ.');
  const selected = String(game || '').trim();
  if (selected && !INLINE_GAMES.has(selected)) throw new Error('اللعبة المطلوبة غير مدعومة داخل الغرف.');
  let base = '';
  if (selected !== 'chess' && selected !== 'yugioh' && selected !== 'guess' && selected !== 'spy' && selected !== 'xo' && selected !== 'ludo') {
    const rawBase = publicSiteUrl();
    try {
      const parsed = new URL(rawBase);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error();
      base = parsed.href.endsWith('/') ? parsed.href : parsed.href + '/';
    } catch {
      throw new Error('رابط SON Games يجب أن يكون HTTPS صالحًا.');
    }
  }
  const escapedBase = base ? base.replace(/&/g, '&amp;').replace(/"/g, '&quot;') : '';
  const siteUrl = base ? new URL('/?auth=1', base).href : '';
  const multiplayer = Boolean(options.multiplayer);
  const challengeCommand = String(options.challengeCommand || '').trim();
  const bootstrap = (selected === 'chess' || selected === 'yugioh' || selected === 'guess' || selected === 'spy' || selected === 'xo' || selected === 'ludo' ? '' : '<base href="' + escapedBase + '">') +
    (selected === 'site'
      ? '<script>window.SON_INLINE_SITE=true;</script>'
      : '<script>window.SON_INLINE_GAME=' + JSON.stringify(selected) + ';window.SON_INLINE_MODE=true;window.SON_INLINE_MULTIPLAYER=' + JSON.stringify(multiplayer) + ';document.documentElement.classList.add(\'son-whatsapp-inline\');</script>');
  // Keep the inline-game mode in HTML attributes as a fallback for WhatsApp
  // clients that sanitize or fail to preserve the bootstrap script.
  const challengeBar = !multiplayer && selected && selected !== 'site'
    ? '<style id="son-challenge-style">.son-challenge{display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:#211b35;border:1px solid #8067aa;border-radius:12px;padding:8px;margin:0 0 10px;font:14px Arial;color:#f5cf83}.son-challenge button{background:#7953a8;color:#fff;border:1px solid #a78bd0;border-radius:9px;padding:8px 12px;font:inherit;cursor:pointer}.son-challenge small{color:#d9cbed}</style><script>window.addEventListener("DOMContentLoaded",function(){var m=document.querySelector("main")||document.body,b=document.createElement("div");b.className="son-challenge";b.innerHTML="<small>لعب فردي — تحدّى لاعبًا من أعلى اللوحة</small>";var x=document.createElement("button");x.type="button";x.textContent="@ تحدي لاعب";x.onclick=function(){alert("للتحدي الجماعي: اكتب ' + challengeCommand.replace(/'/g, "\\'") + ' @ ثم اختر اللاعب بالمنشن في نفس المحادثة.");};b.appendChild(x);m.insertBefore(b,m.firstChild);});</script>'
    : '';
  const sourceHtml = selected && selected !== 'site'
    ? html
      // Set the inline state in ordinary markup as well as the bootstrap script.
      // WhatsApp renderers may delay or omit scripts injected into the document head.
      .replace(/<html(\s[^>]*)?>/i, tag => {
        let next = tag.replace(/>$/, ' data-son-inline-mode="true" data-son-inline-game="' + selected + '">');
        if (!/\bclass\s*=/.test(next)) next = next.replace(/>$/, ' class="son-whatsapp-inline">');
        else next = next.replace(/class=(["'])(.*?)\1/i, (match, quote, value) => 'class=' + quote + (value + ' son-whatsapp-inline').trim() + quote);
        return next;
      })
      .replace(/<body(\s[^>]*)?>/i, tag => {
        if (/\bclass\s*=/.test(tag)) return tag.replace(/class=(["'])(.*?)\1/i, (match, quote, value) => 'class=' + quote + (value + ' authenticated').trim() + quote).replace(/>$/, ' data-son-inline-mode="true" data-son-inline-game="' + selected + '">');
        return tag.replace(/>$/, ' class="authenticated" data-son-inline-mode="true" data-son-inline-game="' + selected + '">');
      })
    : html;
  const whatsappGameHtml = selected && selected !== 'site' && selected !== 'chess' && multiplayer
    ? sourceHtml
      .replace('<h2>🎙️ غرفة اللعب والمحادثة</h2>', '<h2>🎮 لوحة تحكم اللعبة</h2>')
      .replace('الغرفة تظل مفتوحة بعد انتهاء المباراة؛ الشات والمايك لا يتوقفان إلا عند مغادرة الغرفة.', 'تحكم في جلسة اللعب واللاعبين والمشاهدين والحركات من هذه اللوحة داخل واتساب.')
      .replace('رمز الغرفة', 'رمز الجلسة')
      .replace('الموجودون داخل الغرفة', 'المشاركون في الجلسة')
      .replace('👥 أعضاء الغرفة', '👥 اللاعبون')
      .replace('🎲 اللعبة المشتركة', '🎮 لوحة اللعبة')
    : sourceHtml;
  // Standalone game pages may omit <head>; add one so the bootstrap script
  // always has a valid insertion point instead of crashing the command.
  let documentHtml = whatsappGameHtml;
  if (!/<head(?:\s[^>]*)?>/i.test(documentHtml)) {
    documentHtml = /<html(?:\s[^>]*)?>/i.test(documentHtml)
      ? documentHtml.replace(/<html(?:\s[^>]*)?>/i, tag => tag + '<head></head>')
      : '<head></head>' + documentHtml;
  }
  const head = documentHtml.match(/<head(?:\s[^>]*)?>/i);
  if (!head) throw new Error('ملف SON Games لا يحتوي على head صالح.');
  const whatsappGameShell = selected && selected !== 'site' && selected !== 'chess'
    ? '<style id="son-whatsapp-game-only">html.son-whatsapp-inline:not([data-son-inline-game="yugioh"]) body>main>header,html.son-whatsapp-inline #authPanel,html.son-whatsapp-inline #home,html.son-whatsapp-inline #homeTop,html.son-whatsapp-inline #homeButton{display:none!important}html.son-whatsapp-inline body>main{padding:6px 6px 12px!important;max-width:none!important}html.son-whatsapp-inline #roomPanel{display:block!important;margin:0!important;border:1px solid #303a46!important;border-radius:14px!important;background:#151a21!important;box-shadow:none!important}html.son-whatsapp-inline #roomPanel>h2{font-size:18px!important;margin:2px 0 6px!important}html.son-whatsapp-inline #roomPanel>p{font-size:12px!important;line-height:1.5!important}html.son-whatsapp-inline #roomPanel .room-controls{display:flex!important;flex-wrap:wrap!important;gap:6px!important}html.son-whatsapp-inline #roomPanel button{min-height:36px!important}html.son-whatsapp-inline #onlineGame{margin-top:10px!important}html.son-whatsapp-inline #game{margin:0!important}html.son-whatsapp-inline #game.hidden{display:none!important}</style>'
    : '';
  const output = documentHtml.slice(0, head.index + head[0].length) + bootstrap + whatsappGameShell + challengeBar + documentHtml.slice(head.index + head[0].length);
  if (Buffer.byteLength(output, 'utf8') > MAX_INLINE_HTML_BYTES) throw new Error('ملف الألعاب أكبر من الحد الآمن للعرض داخل المحادثة.');
  return output;
}

export async function sendGamesHtmlApp(sock, jid, quoted, game = '', options = {}) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  const selected = String(game || '').trim();
  // WhatsApp games use the game client only. The website page is loaded
  // exclusively by the explicit .الموقع command.
  const multiplayer = Boolean(options?.opponentJid);
  const raw = selected === 'site'
    ? await readFile(SITE_APP_PATH, 'utf8')
    : multiplayer
      ? await readFile(GAME_APP_PATH, 'utf8')
    : selected === 'chess'
      ? await readChessHtml()
      : selected === 'xo'
        ? await readFile(XO_HTML_PATH, 'utf8')
        : selected === 'ludo'
          ? await readFile(LUDO_HTML_PATH, 'utf8')
        : selected === 'spy'
        ? await readFile(SPY_HTML_PATH, 'utf8')
        : selected === 'guess'
        ? await readFile(GUESS_HTML_PATH, 'utf8')
        : selected === 'yugioh'
        ? await embedYugiohImages(await readFile(YUGIOH_HTML_PATH, 'utf8'))
        : await readFile(GAME_APP_PATH, 'utf8');
  const html = buildGamesInlineHtml(raw, selected, {
    multiplayer,
    challengeCommand: options?.challengeCommand || ''
  });
  const siteBase = publicSiteUrl();
  const siteUrl = selected === 'site' ? siteBase + '/?auth=1' : '';
  const data = buildChessInlinePayload(html, siteUrl);
  const payload = {
    messageContextInfo: {
      deviceListMetadata: {},
      deviceListMetadataVersion: 2,
      botMetadata: { messageDisclaimerText: '', richResponseSourcesMetadata: {} }
    },
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          messageType: 1,
          unifiedResponse: { data: Buffer.from(JSON.stringify(data), 'utf8').toString('base64') },
          contextInfo: {
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid: '0@bot' },
            forwardOrigin: 4
          }
        }
      }
    }
  };
  try {
    await sock.relayMessage(jid, payload, { messageId: sock.generateMessageTag() });
    if (multiplayer && options?.opponentJid) {
      await sock.sendMessage(jid, {
        text: '🎮 تم فتح لوحة اللعب الجماعي للعبة ' + selected + '.\n' + '📣 دعوة إلى اللاعب المحدد للانضمام وبدء المباراة.',
        mentions: [options.opponentJid]
      }, { ...(quoted ? { quoted } : {}) });
    }
    return { mode: multiplayer ? 'multiplayer' : 'inline', game: game || 'menu', opponentJid: options?.opponentJid || null, size: Buffer.byteLength(html, 'utf8') };
  } catch (error) {
    console.error('[SON Games HTML App] inline relay failed:', error?.message || error);
    if (selected === 'site') {
      await sock.sendMessage(jid, {
        text: '⚠️ تعذر عرض موقع SON داخل واجهة واتساب على هذا الإصدار. لم أرسل ملفًا أو رابطًا يفتح المتصفح؛ حدّث واتساب وحاول مرة أخرى.'
      }, { ...(quoted ? { quoted } : {}) });
      return { mode: 'inline-unavailable', game: 'site', size: Buffer.byteLength(html, 'utf8') };
    }
    await sock.sendMessage(jid, {
      text: '⚠️ تعذر عرض لوحة اللعبة داخل واتساب على هذا الإصدار. لم أرسل ملفًا أو رابطًا للموقع أو المتصفح؛ حدّث واتساب وحاول مرة أخرى.'
    }, { ...(quoted ? { quoted } : {}) });
    return { mode: 'inline-unavailable', game: selected || 'menu', size: Buffer.byteLength(html, 'utf8') };
  }
}

export function buildChessInlinePayload(html, url = '') {
  return {
    response_id: randomUUID(),
    sections: [{
      __typename: 'GenAIUnifiedResponseSection',
      view_model: {
        __typename: 'GenAISingleLayoutViewModel',
        primitive: {
          __typename: 'GenAIaeacdsnwHtmlPrimitive',
          payload: html,
          url,
          trusted_sources: []
        }
      }
    }],
    embedded_screens: []
  };
}

/**
 * Legacy attachment fallback retained for clients that cannot render the
 * inline HTML primitive. Also used by the Telegram bridge below.
 */
export async function sendChessHtmlDocument(sock, jid, quoted) {
  if (!jid) throw new Error('المحادثة المستهدفة غير محددة.');
  const html = Buffer.from(await readChessHtml(), 'utf8');
  let jpegThumbnail;
  try {
    const thumbnailPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../games-app/public/board.jpg'
    );
    jpegThumbnail = await readFile(thumbnailPath);
  } catch {
    // The attachment still sends if board.jpg has not been added yet.
  }
  await sock.sendMessage(jid, {
    document: html,
    mimetype: 'application/octet-stream',
    fileName: 'الشطرنج.html',
    ...(jpegThumbnail ? { jpegThumbnail } : {}),
    caption: '♟️ الشطرنج — افتح الملف إذا لم تظهر اللوحة داخل المحادثة.'
  }, {
    ...(quoted ? { quoted } : {}),
    contextInfo: { isForwarded: true, forwardingScore: 999 }
  });
  return {
    fileName: 'الشطرنج.html',
    size: html.length,
    mimetype: 'application/octet-stream',
    hasThumbnail: Boolean(jpegThumbnail)
  };
}

export async function sendChessHtmlApp(sock, jid, quoted) {
  return sendGamesHtmlApp(sock, jid, quoted, 'chess');
}

/**
 * Backwards-compatible bridge used by the Telegram process manager.
 * It intentionally keeps sending a downloadable HTML file.
 */
export async function sendChessAppFileFromTelegram(sock, jid, ownerJid) {
  const result = await sendChessHtmlDocument(sock, jid);
  if (ownerJid) {
    await sock.sendMessage(jid, {
      text: '♟️ تم إرسال ملف لوحة الشطرنج إلى المجموعة.',
      mentions: [ownerJid]
    });
  }
  return { ...result, groupName: '' };
}

/**
 * Compatibility entry point for Telegram-started chess requests.
 * The current board is local to the opened client and does not synchronize
 * moves between two separate WhatsApp clients.
 */
export async function startChessFromTelegram(sock, jid, ownerJid, opponentJid) {
  if (!ownerJid || !opponentJid) {
    throw new Error('لازم تحديد لاعبي الشطرنج قبل إرسال اللوحة.');
  }
  const result = await sendChessHtmlDocument(sock, jid);
  await sock.sendMessage(jid, {
    text: '♟️ تم إرسال لوحة الشطرنج إلى المجموعة. افتح الملف للعب على نفس الجهاز؛ النسخة الحالية لا تزامن النقلات بين جهازين.',
    mentions: [ownerJid, opponentJid]
  });
  return { ...result, groupName: '' };
}
