import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const htmlPath = new URL('../games-app/public/play.html', import.meta.url);
const html = fs.readFileSync(fileURLToPath(htmlPath), 'utf8');
const scripts = [...html.matchAll(/<script\\b[^>]*>([\\s\\S]*?)<\\/script>/gi)].map(match => match[1]);
if (!scripts.length) throw new Error('No inline game script found in play.html.');
if (!html.includes("window.WABAM_GAME = 'all';")) throw new Error('Game selection marker is missing.');
for (const source of scripts) new Function(source);
console.log('Telegram/WhatsApp game HTML syntax check passed.');
