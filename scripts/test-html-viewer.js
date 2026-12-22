import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = path.join(root, 'games-app/public/chess.html');
const html = await readFile(htmlPath, 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(html.trim().length > 0, 'chess.html is empty');
assert(Buffer.byteLength(html, 'utf8') <= 960 * 1024, 'HTML exceeds the conservative inline payload budget');
assert(!/\b(?:src|href)\s*=\s*["']?https?:\/\//i.test(html), 'Remote src/href resource found');
assert(!/\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon|new\s+EventSource/.test(html), 'Network API found in HTML');
assert(!/\b(?:localStorage|sessionStorage|indexedDB|document\.cookie|caches)\b/.test(html), 'Persistent storage API found in HTML');

const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
assert(scripts.length > 0, 'No inline JavaScript found');
for (const [index, match] of scripts.entries()) {
  new vm.Script(match[1], { filename: 'chess.html:inline-' + (index + 1) });
}

const payload = {
  response_id: randomUUID(),
  sections: [{
    __typename: 'GenAIUnifiedResponseSection',
    view_model: {
      __typename: 'GenAISingleLayoutViewModel',
      primitive: {
        __typename: 'GenAIaeacdsnwHtmlPrimitive',
        payload: html,
        url: '',
        trusted_sources: []
      }
    }
  }],
  embedded_screens: []
};

const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
assert(decoded.sections[0].view_model.primitive.payload === html, 'Inline HTML payload did not round-trip');
assert(decoded.sections[0].view_model.primitive.url === '', 'HTML primitive URL must remain empty');
assert(Array.isArray(decoded.embedded_screens) && decoded.embedded_screens.length === 0, 'Unexpected embedded screens');

process.stdout.write([
  'Chess HTML offline preflight: OK',
  'Inline scripts: ' + scripts.length,
  'HTML bytes: ' + Buffer.byteLength(html, 'utf8'),
  'Payload JSON bytes: ' + Buffer.byteLength(JSON.stringify(payload), 'utf8'),
  'WhatsApp session/network: NOT USED (offline validation only)'
].join(String.fromCharCode(10)) + String.fromCharCode(10));
