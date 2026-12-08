const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));

function boardText(grid) {
  if (!Array.isArray(grid) || !grid.length) return '';
  return grid.map(row => row.map(cell => String(cell || '·')).join(' │ ')).join('\n');
}

export const quick = (label, id) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({
    display_text: String(label).slice(0, 24),
    id: String(id)
  })
});

export const select = (title, rows) => ({
  name: 'single_select',
  buttonParamsJson: JSON.stringify({
    title: String(title).slice(0, 24),
    sections: [{
      title: 'لوحة التحكم',
      rows: rows.slice(0, 10).map(row => ({
        title: String(row.title).slice(0, 24),
        ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
        id: String(row.id)
      }))
    }]
  })
});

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
    board,
    ...lines
  ].filter(Boolean).join('\n');

  const nativeButtons = buttons.slice(0, 2).map(item => quick(item.label, item.id));
  if (rows.length) nativeButtons.push(select('اختر حركة', rows));

  try {
    const { proto, generateWAMessageFromContent } = await import('baileys');
    const interactiveMessage = proto.Message.InteractiveMessage.fromObject({
      header: {
        title: String(title).slice(0, 60),
        hasMediaAttachment: false
      },
      body: { text: body.slice(0, 1024) },
      footer: { text: '🌌 WABAM' },
      nativeFlowMessage: {
        buttons: nativeButtons,
        messageParamsJson: ''
      }
    });

    const message = generateWAMessageFromContent(jid, {
      viewOnceMessage: {
        message: {
          messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2
          },
          interactiveMessage
        }
      }
    }, { userJid: sock.user?.id });

    await sock.relayMessage(jid, message.message, {
      messageId: message.key.id,
      additionalAttributes: {}
    });
    return true;
  } catch (error) {
    console.warn('Interactive game panel failed; using text fallback:', error?.stack || error?.message || error);
    await sock.sendMessage(jid, {
      text: ['🎮 ' + title, body, '⚠️ إذا لم تظهر الأزرار استخدم الأوامر المكتوبة في قائمة الألعاب.'].filter(Boolean).join('\n'),
      mentions
    });
    return false;
  }
}
