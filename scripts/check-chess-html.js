import fs from 'node:fs';
import vm from 'node:vm';

const htmlUrl = new URL('../games-app/public/chess.html', import.meta.url);
const html = fs.readFileSync(htmlUrl, 'utf8');
const inlineScripts = [...html.matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)];
if (!inlineScripts.length) throw new Error('No inline chess script found.');
for (const [index, match] of inlineScripts.entries()) {
  new vm.Script(match[1], { filename: 'chess.html:inline-' + (index + 1) });
}
process.stdout.write('Chess Mini App inline script syntax: OK\\n');
