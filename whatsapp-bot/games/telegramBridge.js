import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const GAME_FILES = {
  xo: { file: '../../games-app/public/play.html', name: 'إكس أو', fileName: 'WABAM-XO.html', marker: true },
  guess: { file: '../../games-app/public/play.html', name: 'خمن شخصية', fileName: 'WABAM-Guess.html', marker: true },
  spy: { file: '../../games-app/public/play.html', name: 'الجاسوس', fileName: 'WABAM-Spy.html', marker: true },
  ludo: { file: '../../games-app/public/play.html', name: 'لودو مصغّرة', fileName: 'WABAM-Ludo.html', marker: true },
  duel: { file: '../../games-app/public/play.html', name: 'المبارزة', fileName: 'WABAM-Duel.html', marker: true },
  chess: { file: '../../games-app/public/chess.html', name: 'الشطرنج', fileName: 'WABAM-Chess.html', marker: false }
};

export async function sendTelegramGameToWhatsApp(sock, message, gameId) {
  const game = GAME_FILES[gameId];
  if (!game) throw new Error('اللعبة المطلوبة غير موجودة في مكتبة Telegram.');
  const source = new URL(game.file, import.meta.url);
  let content = await fs.readFile(source, 'utf8');
  if (game.marker) {
    const marker = "window.WABAM_GAME = 'all';";
    if (!content.includes(marker)) throw new Error('ملف اللعبة لا يحتوي على علامة اختيار اللعبة.');
    content = content.replace(marker, "window.WABAM_GAME = " + JSON.stringify(gameId) + ";");
  }
  if (!content.trim()) throw new Error('ملف اللعبة فارغ.');
  const jid = message.key.remoteJid;
  const target = message.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0] || null;
  const caption = [
    '🎮 لعبة WABAM: ' + game.name,
    '📥 تم إرسال اللعبة كملف مباشر من مكتبة ألعاب Telegram.',
    '1) اضغط تنزيل على الملف.',
    '2) افتحه باستخدام متصفح الهاتف.',
    '3) ابدأ اللعب؛ لا يوجد رابط خارجي ولا تحتاج إلى فتح Telegram.',
    gameId === 'chess' ? '♟️ تحتاج لعبة الشطرنج إلى اتصال إنترنت لتحميل مكتبتها عند فتح الملف.' :
      '👥 الألعاب الجماعية في هذا الملف تعمل محليًا على جهاز واحد؛ مرّر الهاتف بين اللاعبين.'
  ].join('\n');
  await sock.sendMessage(jid, {
    document: Buffer.from(content, 'utf8'),
    mimetype: 'application/octet-stream',
    fileName: game.fileName,
    caption,
    ...(target ? { mentions: [target] } : {})
  }, { quoted: message });
  return true;
}
