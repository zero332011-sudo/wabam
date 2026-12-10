import { renderGameBoard } from './boardRenderer.js';

function boardText(grid) {
  if (!Array.isArray(grid) || !grid.length) return '';
  return grid.map(row => row.map(cell => String(cell || '·')).join(' │ ')).join('\n');
}

export async function sendGameCard(sock, jid, options = {}) {
  const {
    title = 'لعبة WABAM',
    subtitle = '',
    lines = [],
    grid = null,
    buttons = [],
    options: rows = [],
    mentions = []
  } = options;

  const board = boardText(grid);
  const body = [
    subtitle ? '🎮 ' + subtitle : '🎮 لوحة التحكم',
    ...lines
  ].filter(Boolean).join('\n').slice(0, 900);

  // Send a large, refreshed board image as a native WhatsApp image message.
  // Controls remain native WhatsApp interactive replies in a separate message.
  if (Array.isArray(grid) && grid.length) {
    try {
      const image = await renderGameBoard({ title, subtitle, grid });
      if (image) {
        await sock.sendMessage(jid, {
          image,
          caption: body || '🎮 لوحة اللعب',
          mentions
        });
      }
    } catch (error) {
      console.warn('Game board image rendering failed; continuing with text controls:', error?.stack || error?.message || error);
    }
  }

  const quickButtons = buttons.slice(0, 2).map(item => ({
    id: String(item.id),
    displayText: String(item.label).slice(0, 24)
  }));
  const listRows = rows.slice(0, 10).map(row => ({
    id: String(row.id),
    title: String(row.title).slice(0, 24),
    ...(row.description ? { description: String(row.description).slice(0, 72) } : {})
  }));

  const controlText = ['🎮 اختر حركتك من لوحة التحكم:', ...(!grid ? [body] : [])].filter(Boolean).join('\n').slice(0, 1024);
  try {
    const { sendButtons, sendList, sendInteractive, sendFooterOnly, quickReply, singleSelectButton } = await import('baileys-buttons');
    if (quickButtons.length && listRows.length) {
      const interactiveButtons = quickButtons.map(item => quickReply(item.id, item.displayText));
      interactiveButtons.push(singleSelectButton('اختر حركة', [{
        title: 'لوحة التحكم',
        rows: listRows
      }]));
      await sendInteractive(sock, jid, {
        title: String(title).slice(0, 60),
        text: controlText,
        footer: '🌌 WABAM',
        buttons: interactiveButtons,
        ai: false
      });
    } else if (quickButtons.length) {
      await sendButtons(sock, jid, {
        title: String(title).slice(0, 60),
        text: controlText,
        footer: '🌌 WABAM',
        buttons: quickButtons,
        ai: false
      });
    } else if (listRows.length) {
      await sendList(sock, jid, {
        title: String(title).slice(0, 60),
        text: controlText,
        footer: '🌌 WABAM',
        buttonText: 'اختر حركة',
        sections: [{ title: 'لوحة التحكم', rows: listRows }],
        ai: false
      });
    } else {
      await sendFooterOnly(sock, jid, {
        title: String(title).slice(0, 60),
        text: controlText,
        footer: '🌌 WABAM',
        ai: false
      });
    }
    return true;
  } catch (error) {
    console.warn('Interactive game panel failed; using text fallback:', error?.stack || error?.message || error);
    await sock.sendMessage(jid, {
      text: ['🎮 ' + title, controlText, '⚠️ إذا لم تظهر الأزرار استخدم الأوامر المكتوبة في قائمة الألعاب.'].filter(Boolean).join('\n'),
      mentions
    });
    return false;
  }
}
