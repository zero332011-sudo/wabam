import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const pages = ['index.html', 'games.html', 'play.html', 'bot.html', 'anime.html'];
for (const page of pages) {
  const htmlPath = new URL('../games-app/public/' + page, import.meta.url);
  const html = fs.readFileSync(fileURLToPath(htmlPath), 'utf8');
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]);
  if (!scripts.length) throw new Error('No inline script found in ' + page + '.');
  if (page === 'play.html' && !html.includes("window.WABAM_GAME = 'all';")) throw new Error('Game selection marker is missing.');
  for (const source of scripts) new Function(source);
}
console.log('Game, bot simulator, and anime HTML inline-script syntax checks passed.');
