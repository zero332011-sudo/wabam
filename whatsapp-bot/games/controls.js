const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));

function panelSvg({title, subtitle='', lines=[], grid=null}) {
  const width = 720, pad = 34, header = 118;
  const cols = grid?.length ? Math.max(...grid.map(row => row.length)) : 0;
  const maxCell = cols <= 3 ? 180 : cols <= 4 ? 140 : 78;
  const cell = grid?.length ? Math.min(maxCell, Math.floor((width - pad * 2) / cols)) : 0;
  const gridHeight = grid?.length ? grid.length * cell + 24 : 0;
  const lineHeight = 38;
  const height = header + gridHeight + Math.max(1, lines.length) * lineHeight + 70;
  const titleText = esc(title).slice(0, 54);
  const subtitleText = esc(subtitle).slice(0, 80);
  const lineSvg = lines.map((line, i) => `<text x="${pad}" y="${header + gridHeight + 38 + i * lineHeight}" class="line">${esc(line).slice(0, 76)}</text>`).join('');
  let gridSvg = '';
  if (grid?.length) {
    const cols = Math.max(...grid.map(row => row.length));
    const startX = (width - cols * cell) / 2;
    const startY = header + 10;
    gridSvg = grid.map((row, r) => row.map((value, c) => {
      const dark = (r + c) % 2 === 1;
      const x = startX + c * cell, y = startY + r * cell;
      return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${dark ? '#765536' : '#ead8aa'}"/><text x="${x + cell/2}" y="${y + cell/2 + 14}" text-anchor="middle" class="piece">${esc(value || '·')}</text>`;
    }).join('')).join('');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#18233e"/><stop offset="1" stop-color="#070b18"/></linearGradient></defs>
  <rect width="100%" height="100%" rx="34" fill="url(#bg)"/><rect x="12" y="12" width="${width-24}" height="${height-24}" rx="28" fill="none" stroke="#c5a66a" stroke-width="4"/>
  <text x="${width/2}" y="58" text-anchor="middle" class="title">${titleText}</text><text x="${width/2}" y="91" text-anchor="middle" class="sub">${subtitleText}</text>
  ${gridSvg}${lineSvg}<text x="${width/2}" y="${height-22}" text-anchor="middle" class="brand">🌌 WABAM</text>
  <style>.title{font: bold 34px sans-serif;fill:#f4d88e}.sub{font:22px sans-serif;fill:#c6d0e6}.line{font:24px sans-serif;fill:#f4f4f4}.piece{font:48px sans-serif;fill:#171717}.brand{font:18px sans-serif;fill:#9ba8c5}</style></svg>`;
}

export const quick = (label, id) => ({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: String(label).slice(0, 24), id }) });
export const select = (title, rows) => ({
  name: 'single_select',
  buttonParamsJson: JSON.stringify({
    title: String(title).slice(0, 24),
    sections: [{ title: 'لوحة التحكم', rows: rows.slice(0, 50).map(row => ({
      title: String(row.title).slice(0, 24),
      ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
      id: row.id
    })) }]
  })
});

export async function sendGameCard(sock, jid, options = {}) {
  const { title='لعبة WABAM', subtitle='', lines=[], grid=null, buttons=[], options: rows=[], mentions=[] } = options;
  const caption = [`🎮 ${title}`, ...lines].join('\\n');
  const nativeButtons = buttons.slice(0, 2).map(item => quick(item.label, item.id));
  if (rows.length) nativeButtons.push(select('اختر حركة', rows));
  let png = null;
  try {
    const { default: sharp } = await import('sharp');
    png = await sharp(Buffer.from(panelSvg({ title, subtitle, lines, grid }))).png().toBuffer();
  } catch (error) {
    console.warn('Game panel image fallback:', error?.message || error);
  }

  // Put the board image and native-flow controls in the same WhatsApp card when supported.
  if (png && nativeButtons.length && typeof sock.waUploadToServer === 'function') {
    try {
      const { proto, prepareWAMessageMedia, generateWAMessageFromContent } = await import('baileys');
      const media = await prepareWAMessageMedia({ image: png }, { upload: sock.waUploadToServer });
      const interactiveMessage = proto.Message.InteractiveMessage.fromObject({
        header: { title: String(title).slice(0, 48), hasMediaAttachment: true, ...media },
        body: { text: caption },
        footer: { text: '🌌 WABAM' },
        nativeFlowMessage: { buttons: nativeButtons, messageParamsJson: '' }
      });
      const message = generateWAMessageFromContent(jid, {
        viewOnceMessage: {
          message: {
            messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
            interactiveMessage
          }
        }
      }, { userJid: sock.user?.id });
      await sock.relayMessage(jid, message.message, { messageId: message.key.id });
      return;
    } catch (error) {
      console.warn('Combined game card fallback:', error?.message || error);
    }
  }

  if (png) await sock.sendMessage(jid, { image: png, caption, mentions });
  else await sock.sendMessage(jid, { text: caption, mentions });
  if (!nativeButtons.length) return;
  try {
    await sock.sendMessage(jid, {
      interactiveMessage: {
        header: { title: `🎮 ${String(title).slice(0, 48)}`, hasMediaAttachment: false },
        body: { text: 'لوحة التحكم التفاعلية — اختر الإجراء من الأزرار.' },
        footer: { text: '🌌 WABAM' },
        nativeFlowMessage: { buttons: nativeButtons, messageParamsJson: '' }
      },
      mentions
    });
  } catch (error) {
    console.warn('Interactive game controls fallback:', error?.message || error);
    await sock.sendMessage(jid, { text: '🎮 لوحة التحكم متاحة أيضًا بالأوامر النصية.' });
  }
}
