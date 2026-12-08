import { renderGameCard } from './cardRenderer.js';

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

  const body = [
    subtitle ? '🎮 ' + subtitle : '🎮 لوحة التحكم',
    boardText(grid),
    ...lines
  ].filter(Boolean).join('\n').slice(0, 1024);

  // The PNG is a real rendered game board, not a text grid. The current
  // baileys-buttons helper sends native-flow controls as a separate message;
  // this keeps both the image and the tap actions reliable with upstream Baileys.
  let imageSent = false;
  try {
    const image = await renderGameCard({ title, subtitle, lines, grid });
    await sock.sendMessage(jid, {
      image,
      caption: '🌌 WABAM • استخدم أزرار التحكم في الرسالة التالية.'
    });
    imageSent = true;
  } catch (error) {
    console.warn('Game PNG rendering failed; using text panel:', error?.stack || error?.message || error);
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

  const controlText = imageSent
    ? [subtitle ? '🎮 ' + subtitle : '🎮 لوحة التحكم', ...lines].filter(Boolean).join('\n').slice(0, 1024)
    : ['🎮 ' + title, body].filter(Boolean).join('\n').slice(0, 1024);

  try {
    const {
      sendButtons, sendList, sendInteractive, sendFooterOnly,
      quickReply, singleSelectButton
    } = await import('baileys-buttons');

    if (quickButtons.length && listRows.length) {
      const nativeButtons = quickButtons.map(item => quickReply(item.id, item.displayText));
      nativeButtons.push(singleSelectButton('اختر حركة', [{
        title: 'لوحة التحكم',
        rows: listRows
      }]));
      await sendInteractive(sock, jid, {
        title: String(title).slice(0, 60),
        text: controlText,
        footer: '🌌 WABAM',
        buttons: nativeButtons,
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
    console.warn('Interactive game controls failed; using text fallback:', error?.stack || error?.message || error);
    await sock.sendMessage(jid, {
      text: [controlText, '⚠️ استخدم أوامر اللعبة المكتوبة إذا لم تظهر أزرار التحكم.'].filter(Boolean).join('\n'),
      mentions
    });
    return false;
  }
}
