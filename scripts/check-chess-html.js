import fs from 'node:fs';
import vm from 'node:vm';

for (const page of ['chess.html', 'chess-ai.html']) {
  const htmlUrl = new URL('../games-app/public/' + page, import.meta.url);
  const html = fs.readFileSync(htmlUrl, 'utf8');
  const inlineScripts = [...html.matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)];
  if (!inlineScripts.length) throw new Error('No inline chess script found in ' + page + '.');
  for (const [index, match] of inlineScripts.entries()) {
    new vm.Script(match[1], { filename: page + ':inline-' + (index + 1) });
  }
}
process.stdout.write('Chess boards inline script syntax: OK\\n');
