import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-cookies-'));
process.env.WABAM_DATA_DIR = dir;
delete process.env.YT_DLP_COOKIES_FILE; delete process.env.YOUTUBE_COOKIES_FILE; delete process.env.YOUTUBE_COOKIES;
const mod = await import('../whatsapp-bot/commands/downloads/youtubeCookies.js');

const sample = '# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t1999999999\tSID\tabc\n.youtube.com\tTRUE\t/\tTRUE\t1999999999\tHSID\tdef\n';

test('parseCookiesTxt accepts Netscape cookies.txt with YouTube cookies', () => {
  const parsed = mod.parseCookiesTxt(sample);
  assert.ok(parsed.ok);
  assert.ok(parsed.youtube >= 2);
});

test('parseCookiesTxt rejects random text', () => {
  assert.equal(mod.parseCookiesTxt('hello world').ok, false);
});

test('youtubeCookieArgs is empty without cookies and returns --cookies after saving', async () => {
  assert.deepEqual(mod.youtubeCookieArgs(), []);
  await mod.saveYouTubeCookies(sample);
  const args = mod.youtubeCookieArgs();
  assert.equal(args[0], '--cookies');
  assert.ok(fs.existsSync(args[1]));
  assert.equal(fs.statSync(args[1]).mode & 0o077, 0);
  await mod.deleteStoredYouTubeCookies();
  assert.deepEqual(mod.youtubeCookieArgs(), []);
});
