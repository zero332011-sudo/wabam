import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { normalizeAnswer } from '../utils/helpers.js';

const rounds = new Map();
const dir = fileURLToPath(new URL('../anime/images', import.meta.url));
const aliasesFile = fileURLToPath(new URL('../anime/guessAliases.json', import.meta.url));

export async function eyeGame(sock, m, text) {
  const jid = m.key.remoteJid;
  if (!jid?.endsWith('@g.us') || !text) return false;
  const cmd = text.trim();
  if (cmd === '.عين' || cmd === '.عين مشوشه' || cmd === '.عين مشوشة') {
    if (rounds.has(jid)) {
      await sock.sendMessage(jid, { text: '👁️ فيه جولة شغالة بالفعل.' }, { quoted: m });
      return true;
    }
    const aliases = JSON.parse(await fs.readFile(aliasesFile, 'utf8'));
    const files = await fs.readdir(dir);
    const imageFor = name => ['.jpg', '.jpeg', '.png', '.webp'].map(ext => name + ext).find(file => files.includes(file));
    const pool = Object.entries(aliases).filter(([name, list]) => Array.isArray(list) && imageFor(name));
    if (!pool.length) {
      await sock.sendMessage(jid, { text: '❌ مفيش صور شخصيات متاحة.' });
      return true;
    }
    const [name, list] = pool[Math.floor(Math.random() * pool.length)];
    const image = await fs.readFile(path.join(dir, imageFor(name)));
    const source = await sharp(image).rotate().toBuffer();
    const meta = await sharp(source).metadata();
    const width = meta.width, height = meta.height;
    const crop = { left: Math.floor(width * .08), top: Math.floor(height * .20), width: Math.max(1, Math.floor(width * .84)), height: Math.max(1, Math.floor(height * .22)) };
    let picture = sharp(source).extract(crop);
    if (cmd !== '.عين') picture = picture.blur(12);
    const buffer = await picture.jpeg().toBuffer();
    const game = { answers: new Set([name, ...list].map(normalizeAnswer)), name: list[0] || name, timer: null };
    rounds.set(jid, game);
    try {
      await sock.sendMessage(jid, { image: buffer, caption: '👁️ عين مين؟\nاكتب اسم الشخصية خلال 30 ثانية!' }, { quoted: m });
    } catch (e) { rounds.delete(jid); throw e; }
    game.timer = setTimeout(() => {
      if (rounds.get(jid) !== game) return;
      rounds.delete(jid);
      sock.sendMessage(jid, { text: '⏰ انتهى الوقت! الشخصية: ' + game.name }).catch(console.error);
    }, 30000);
    return true;
  }
  const game = rounds.get(jid);
  if (!game || cmd.startsWith('.') || !game.answers.has(normalizeAnswer(cmd))) return false;
  clearTimeout(game.timer);
  rounds.delete(jid);
  const who = m.key.participant || jid;
  await sock.sendMessage(jid, { text: '🎉 إجابة صحيحة يا @' + who.split('@')[0] + '! الشخصية: ' + game.name, mentions: [who] }, { quoted: m });
  return true;
}
