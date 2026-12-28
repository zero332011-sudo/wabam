import test from 'node:test';
import assert from 'node:assert/strict';
import { downloadMedia, formatMediaAttribution, getMediaSearchQueries, isSafePublicAddress, searchMediaProviders, runDownloadEngineFallback, isYouTubeAccessRestricted, classifyPlatformMediaUrl, buildYtDlpArgs } from '../whatsapp-bot/system/mediaSearch.js';

const jsonResponse = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
const noUrls = text => assert.doesNotMatch(text, /https?:\/\/|www\.|[\w.-]+\.(?:com|org|net|edu|gov|io)\b/i);

test('Arabic sound-effect spelling expands to English Kamehameha and related audio searches', () => {
  assert.deepEqual(getMediaSearchQueries('كا مي ها مي هاااااا'), [
    'Dragon Ball Kamehameha sound effect',
    'Kamehameha sound effect',
    'anime energy blast sound effect'
  ]);
  assert.deepEqual(getMediaSearchQueries('Kamehameha'), [
    'Dragon Ball Kamehameha sound effect',
    'Kamehameha sound effect',
    'anime energy blast sound effect'
  ]);
  assert.deepEqual(getMediaSearchQueries('rain ambience'), ['rain ambience']);
});

test('Wikimedia and Openverse are searched with each synonym while filters remain enforced', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'commons.wikimedia.org') {
      const pages = [
        { title: 'File:Commons sound.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/audio/good-commons.ogg', mime: 'audio/ogg', size: 1_000_000, extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' } } }] },
        { title: 'File:Unlicensed sound.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/audio/unlicensed.ogg', mime: 'audio/ogg', size: 1_000, extmetadata: { LicenseShortName: { value: 'All rights reserved' } } }] },
        { title: 'File:Oversize sound.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/audio/oversize.ogg', mime: 'audio/ogg', size: 20_000_000, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } } }] },
        { title: 'File:Wrong MIME sound.ogg', imageinfo: [{ url: 'https://upload.wikimedia.org/audio/wrong-mime.ogg', mime: 'application/octet-stream', size: 1_000, extmetadata: { LicenseShortName: { value: 'CC BY 4.0' } } }] }
      ];
      return jsonResponse({ query: { pages } });
    }
    if (url.hostname === 'api.openverse.org') {
      return jsonResponse({ results: [
        { title: 'Openverse sound', url: 'https://media.example/audio/openverse.mp3', filetype: 'mp3', filesize: 2_000_000, license: 'by', creator: 'Artist' },
        { title: 'Non-open sound', url: 'https://media.example/audio/restricted.mp3', filetype: 'mp3', filesize: 1_000, license: 'all-rights-reserved' },
        { title: 'Openverse oversize sound', url: 'https://media.example/audio/large.mp3', filetype: 'mp3', filesize: 20_000_000, license: 'by' },
        { title: 'Openverse wrong MIME', url: 'https://media.example/audio/unknown.bin', filetype: 'bin', filesize: 1_000, license: 'by' }
      ] });
    }
    throw new Error('Unexpected fetch destination');
  });

  const results = await searchMediaProviders('كا مي ها مي هاااااا', 'audio');
  const commonsQueries = requests.filter(url => url.hostname === 'commons.wikimedia.org').map(url => url.searchParams.get('gsrsearch'));
  const openverseQueries = requests.filter(url => url.hostname === 'api.openverse.org').map(url => url.searchParams.get('q'));
  for (const term of getMediaSearchQueries('كا مي ها مي هاااااا')) {
    assert.ok(commonsQueries.includes(term), `Wikimedia should search ${term}`);
    assert.ok(openverseQueries.includes(term), `Openverse should search ${term}`);
  }
  assert.ok(results.some(item => item.source === 'Wikimedia Commons' && item.license === 'CC BY-SA'));
  assert.ok(results.some(item => item.source === 'Openverse' && item.license === 'by'));
  assert.ok(results.every(item => item.mime.startsWith('audio/')));
  assert.ok(results.every(item => item.size > 0 && item.size <= 12 * 1024 * 1024));
  assert.ok(results.every(item => !/unlicensed|oversize|wrong-mime|restricted/i.test(item.url)));
});

test('media attribution shows text source and license only, never a source link', () => {
  const caption = formatMediaAttribution({
    title: 'Kamehameha sound effect https://media.example/audio.mp3',
    creator: 'Artist at www.creator.example/profile',
    license: 'CC BY-SA', source: 'Wikimedia Commons', pageUrl: 'https://commons.wikimedia.org/wiki/File:Sound'
  });
  assert.match(caption, /Wikimedia Commons/);
  assert.match(caption, /CC BY-SA/);
  assert.match(caption, /Kamehameha sound effect/);
  noUrls(caption);
});

test('media downloads reject non-HTTPS, private-address, credentialed, and non-standard-port URLs', async () => {
  for (const url of [
    'http://upload.wikimedia.org/media.mp3',
    'https://127.0.0.1/private.mp3',
    'https://10.0.0.1/private.mp3',
    'https://localhost/private.mp3',
    'https://user:pass@upload.wikimedia.org/media.mp3',
    'https://upload.wikimedia.org:444/media.mp3'
  ]) {
    await assert.rejects(downloadMedia({ url, mime: 'audio/mpeg' }, 'audio'), /UNTRUSTED_MEDIA_HOST/);
  }
});

test('media address validation accepts public IPs and rejects reserved IPv4/IPv6 ranges', () => {
  for (const address of ['8.8.8.8', '1.1.1.1', '2606:4700::1111', '2001:4860:4860::8888']) {
    assert.equal(isSafePublicAddress(address), true, address);
  }
  for (const address of [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.1.1',
    '172.31.255.255', '192.0.2.1', '192.88.99.1', '198.51.100.1', '203.0.113.2', '224.0.0.1',
    '::', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1', '2001:2::1',
    '2001:db8::1', '2002::1', '3fff::1', '3fff:0fff::1'
  ]) {
    assert.equal(isSafePublicAddress(address), false, address);
  }
});


test('platform downloader falls through to the next engine after a recoverable failure', async () => {
  const calls = [];
  const result = await runDownloadEngineFallback({
    primary: async () => { calls.push('primary'); throw new Error('ENGINE_UNAVAILABLE'); },
    fallback: async () => { calls.push('fallback'); return 'fallback-result'; }
  });
  assert.equal(result, 'fallback-result');
  assert.deepEqual(calls, ['primary', 'fallback']);
});

test('platform downloader never tries another engine after an access restriction or cancellation', async () => {
  for (const message of ['YOUTUBE_ACCESS_RESTRICTED', 'MEDIA_CANCELLED']) {
    let fallbackCalled = false;
    await assert.rejects(runDownloadEngineFallback({
      primary: async () => { throw new Error(message); },
      fallback: async () => { fallbackCalled = true; return 'must-not-run'; }
    }), new RegExp(message));
    assert.equal(fallbackCalled, false, message);
  }
});

test('platform downloader preserves the primary error and records the fallback error', async () => {
  const primaryError = new Error('PRIMARY_FAILED');
  const fallbackError = new Error('FALLBACK_FAILED');
  await assert.rejects(runDownloadEngineFallback({
    primary: async () => { throw primaryError; },
    fallback: async () => { throw fallbackError; }
  }), error => error === primaryError && error.fallbackError === fallbackError);
});


test('YouTube access denials are classified so fallback engines do not retry restricted requests', () => {
  for (const message of [
    "Sign in to confirm you're not a bot",
    'HTTP Error 403: Forbidden',
    'This is a private video',
    'Members-only content',
    'Video unavailable',
    'DRM protected stream'
  ]) assert.equal(isYouTubeAccessRestricted(message), true, message);
  assert.equal(isYouTubeAccessRestricted('Requested format is not available; trying a different public format'), false);
});


test('shared youtu.be link with si query is accepted as a YouTube video source', () => {
  const sharedUrl = 'https://youtu.be/0gK_1nZh5fE?si=M0pGI6FF9HiPch1z';
  const parsed = classifyPlatformMediaUrl(sharedUrl);
  assert.ok(parsed);
  assert.equal(parsed.platform, 'youtube');
  assert.equal(parsed.url.href, sharedUrl);
  const args = buildYtDlpArgs({ url: parsed.url.href, kind: 'video', quality: 'auto', outputDir: '/tmp/wabam-test' });
  assert.equal(args.at(-1), sharedUrl);
});

test('recoverable YouTube format errors are not mistaken for access restrictions', () => {
  assert.equal(isYouTubeAccessRestricted('Requested format is not available; try a different format'), false);
  assert.equal(isYouTubeAccessRestricted('This video is unavailable in your country'), true);
});
