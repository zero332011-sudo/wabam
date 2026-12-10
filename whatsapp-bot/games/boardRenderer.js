import sharp from 'sharp';

const escapeXml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
}[char]));

export async function renderGameBoard({ title = 'WABAM GAMES', subtitle = '', grid }) {
  if (!Array.isArray(grid) || !grid.length || !grid.some(row => Array.isArray(row) && row.length)) return null;
  const rows = grid.length;
  const cols = Math.max(...grid.map(row => Array.isArray(row) ? row.length : 0));
  if (!cols || rows > 12 || cols > 12) return null;

  const cell = Math.max(76, Math.min(150, Math.floor(900 / Math.max(rows, cols))));
  const boardWidth = cols * cell;
  const boardHeight = rows * cell;
  const width = Math.max(720, boardWidth + 96);
  const height = boardHeight + 270;
  const left = Math.round((width - boardWidth) / 2);
  const top = 170;
  const fontSize = Math.round(cell * (rows >= 7 ? 0.55 : 0.72));

  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const value = String(grid[r]?.[c] || '');
      const x = left + c * cell;
      const y = top + r * cell;
      const chessLike = rows === 8 && cols === 8;
      const fill = chessLike
        ? ((r + c) % 2 ? '#55745f' : '#e7dfc8')
        : ((r + c) % 2 ? '#263d59' : '#314d70');
      const color = chessLike && /[♔♕♖♗♘♙]/u.test(value) ? '#fff9e9'
        : chessLike && /[♚♛♜♝♞♟]/u.test(value) ? '#101820'
        : '#f8fbff';
      cells.push(
        '<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" fill="' + fill + '" stroke="#172235" stroke-width="3"/>',
        value ? '<text x="' + (x + cell / 2) + '" y="' + (y + cell * 0.69) + '" text-anchor="middle" font-family="Arial, sans-serif" font-size="' + fontSize + '" font-weight="700" fill="' + color + '" stroke="#182334" stroke-opacity=".18" stroke-width="1">' + escapeXml(value) + '</text>' : ''
      );
    }
  }

  const safeTitle = escapeXml(title).slice(0, 90);
  const safeSubtitle = escapeXml(subtitle).slice(0, 130);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#101827"/><stop offset="1" stop-color="#263d5b"/></linearGradient>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#b88a42"/><stop offset=".5" stop-color="#f1d49a"/><stop offset="1" stop-color="#b88a42"/></linearGradient>
    </defs>
    <rect width="100%" height="100%" rx="34" fill="url(#bg)"/>
    <rect x="22" y="22" width="${width - 44}" height="${height - 44}" rx="28" fill="none" stroke="url(#gold)" stroke-width="3"/>
    <text x="${width / 2}" y="82" text-anchor="middle" font-family="Arial, sans-serif" font-size="36" font-weight="800" fill="#f4d9a6">${safeTitle}</text>
    <text x="${width / 2}" y="128" text-anchor="middle" font-family="Arial, sans-serif" font-size="23" fill="#d7e3f2">${safeSubtitle}</text>
    ${cells.join('')}
    <text x="${width / 2}" y="${height - 48}" text-anchor="middle" font-family="Arial, sans-serif" font-size="21" font-weight="700" fill="#e5c78f">WABAM • GAME ARENA</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
