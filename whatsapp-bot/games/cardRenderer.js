import sharp from 'sharp';

const WIDTH = 1000;
const COLORS = {
  background: '#101827',
  panel: '#172438',
  border: '#344761',
  text: '#f4f7fb',
  muted: '#b7c5d8',
  lightSquare: '#e8d7bd',
  darkSquare: '#80634d',
  cellText: '#182333'
};

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[char]);
}

function wrapLines(values, limit = 58) {
  const result = [];
  for (const raw of values || []) {
    const text = String(raw ?? '').trim();
    if (!text) continue;
    const words = text.split(/\s+/);
    let line = '';
    for (const word of words) {
      if (!line) line = word;
      else if ([...line, ...word].length + 1 <= limit) line += ' ' + word;
      else { result.push(line); line = word; }
    }
    if (line) result.push(line);
  }
  return result.slice(0, 12);
}

export async function renderGameCard({ title, subtitle, lines = [], grid = null }) {
  const textLines = wrapLines(lines);
  const rows = Array.isArray(grid)
    ? grid.map(row => Array.isArray(row) ? row.map(cell => String(cell ?? '')) : [])
    : [];
  const columnCount = Math.max(0, ...rows.map(row => row.length));
  const isChess = rows.length === 8 && rows.every(row => row.length === 8);
  const cell = isChess ? 88 : rows.length === 3 && columnCount === 3 ? 190 : Math.min(180, Math.floor(850 / Math.max(1, columnCount)));
  const boardWidth = columnCount * cell;
  const boardX = Math.floor((WIDTH - boardWidth) / 2);
  const textTop = 195;
  const boardTop = textTop + textLines.length * 43 + (rows.length ? 28 : 0);
  const height = Math.max(310, rows.length ? boardTop + rows.length * cell + 70 : boardTop + 90);
  const pieces = [];

  pieces.push(`<rect width="${WIDTH}" height="${height}" rx="34" fill="${COLORS.background}"/>`);
  pieces.push(`<rect x="22" y="22" width="956" height="${height - 44}" rx="28" fill="${COLORS.panel}" stroke="${COLORS.border}" stroke-width="3"/>`);
  pieces.push(`<text x="500" y="88" text-anchor="middle" font-size="48" font-weight="700" fill="${COLORS.text}" direction="rtl">${escapeXml(title || 'لعبة WABAM')}</text>`);
  if (subtitle) pieces.push(`<text x="500" y="137" text-anchor="middle" font-size="27" fill="${COLORS.muted}" direction="rtl">${escapeXml(subtitle)}</text>`);
  textLines.forEach((line, index) => {
    const y = textTop + index * 43;
    pieces.push(`<text x="500" y="${y}" text-anchor="middle" font-size="25" fill="${COLORS.text}" direction="rtl" unicode-bidi="plaintext">${escapeXml(line)}</text>`);
  });

  if (rows.length && columnCount) {
    pieces.push(`<rect x="${boardX - 8}" y="${boardTop - 8}" width="${boardWidth + 16}" height="${rows.length * cell + 16}" rx="18" fill="#0b1220" stroke="${COLORS.border}" stroke-width="3"/>`);
    rows.forEach((row, rowIndex) => {
      for (let column = 0; column < columnCount; column++) {
        const x = boardX + column * cell;
        const y = boardTop + rowIndex * cell;
        const value = row[column] || '';
        const squareFill = (rowIndex + column) % 2 === 0 ? COLORS.lightSquare : COLORS.darkSquare;
        pieces.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${squareFill}" stroke="#4d3c30" stroke-width="1.5"/>`);
        if (value) {
          const fontSize = isChess ? 57 : cell < 100 ? 24 : 38;
          pieces.push(`<text x="${x + cell / 2}" y="${y + cell / 2 + fontSize * 0.34}" text-anchor="middle" font-size="${fontSize}" font-weight="700" fill="${isChess ? '#17202b' : COLORS.cellText}" direction="rtl">${escapeXml(value)}</text>`);
        }
      }
    });
  } else {
    pieces.push(`<rect x="72" y="${boardTop - 18}" width="856" height="74" rx="18" fill="#22344c" stroke="${COLORS.border}" stroke-width="2"/>`);
    pieces.push(`<text x="500" y="${boardTop + 29}" text-anchor="middle" font-size="27" fill="${COLORS.muted}" direction="rtl">WABAM • GAME PANEL</text>`);
  }

  pieces.push(`<text x="500" y="${height - 34}" text-anchor="middle" font-size="20" fill="${COLORS.muted}">🌌 WABAM</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}"><g font-family="Noto Sans, Arial, sans-serif">${pieces.join('')}</g></svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 8 }).toBuffer();
}
