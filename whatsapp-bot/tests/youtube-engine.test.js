import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildYouTubeSearchQuery,
  normalizeYouTubeSearchItems,
  parseYouTubeSearchOutput
} from '../system/youtubeSearch.js';
import {
  buildYtDlpArgs,
  classifyYouTubeDownloadError
} from '../system/mediaSearch.js';

const validId = '0gK_1nZh5fE';

test('YouTube search requests are capped at 40 results', () => {
  assert.equal(buildYouTubeSearchQuery('anime openings', 100), 'ytsearch40:anime openings');
});

test('YouTube search allows a smaller requested result count', () => {
  assert.equal(buildYouTubeSearchQuery('anime openings', 8), 'ytsearch8:anime openings');
});

test('YouTube search normalizes whitespace', () => {
  assert.equal(buildYouTubeSearchQuery('  anime   openings  ', 5), 'ytsearch5:anime openings');
});

test('YouTube search rejects a too-short query', () => {
  assert.throws(() => buildYouTubeSearchQuery('a'), /YOUTUBE_SEARCH_QUERY_INVALID/);
});

test('YouTube search rejects an excessively long query', () => {
  assert.throws(() => buildYouTubeSearchQuery('x'.repeat(121)), /YOUTUBE_SEARCH_QUERY_INVALID/);
});

test('YouTube search normalization drops invalid and duplicate video IDs', () => {
  const items = normalizeYouTubeSearchItems([
    { id: validId, title: 'First' },
    { id: 'bad id', title: 'Invalid' },
    { id: validId, title: 'Duplicate' }
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'First');
  assert.equal(items[0].url, 'https://www.youtube.com/watch?v=' + validId);
});

test('YouTube search normalization limits output to 40 entries', () => {
  const entries = Array.from({ length: 50 }, (_, i) => ({
    id: 'abcdefgh' + String(i).padStart(3, '0'),
    title: 'Video ' + i
  }));
  assert.equal(normalizeYouTubeSearchItems(entries, 100).length, 40);
});

test('YouTube search parser accepts yt-dlp JSON output', () => {
  const items = parseYouTubeSearchOutput(JSON.stringify({
    entries: [{ id: validId, title: 'Public video', channel: 'Example' }]
  }));
  assert.equal(items.length, 1);
  assert.equal(items[0].channel, 'Example');
});

test('YouTube search parser safely returns no entries for empty result data', () => {
  assert.deepEqual(parseYouTubeSearchOutput({ entries: [] }), []);
});

test('YouTube search parser rejects malformed JSON', () => {
  assert.throws(() => parseYouTubeSearchOutput('{broken'), /YOUTUBE_SEARCH_INVALID_RESPONSE/);
});

test('YouTube video download arguments use the selected quality and MP4 conversion', () => {
  const args = buildYtDlpArgs({
    url: 'https://www.youtube.com/watch?v=' + validId,
    kind: 'video',
    quality: 'medium',
    outputDir: '/tmp/wabam-youtube-test'
  });
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--recode-video'));
  assert.ok(args.includes('mp4'));
  assert.equal(args.at(-1), 'https://www.youtube.com/watch?v=' + validId);
});

test('YouTube audio download arguments request audio extraction', () => {
  const args = buildYtDlpArgs({
    url: 'https://youtu.be/' + validId,
    kind: 'audio',
    quality: 'low',
    outputDir: '/tmp/wabam-youtube-test'
  });
  assert.ok(args.includes('--extract-audio'));
  assert.ok(args.includes('--audio-format'));
  assert.ok(args.includes('mp3'));
  assert.equal(args.at(-1), 'https://youtu.be/' + validId);
});

test('YouTube downloader arguments do not enable cookies or account authentication', () => {
  for (const kind of ['audio', 'video']) {
    const args = buildYtDlpArgs({
      url: 'https://www.youtube.com/watch?v=' + validId,
      kind,
      quality: 'auto',
      outputDir: '/tmp/wabam-youtube-test'
    }).map(String);
    const forbidden = ['--cookies', '--cookies-from-browser', '--username', '--password', '--netrc', '--video-password'];
    for (const flag of forbidden) assert.equal(args.includes(flag), false, 'unexpected auth flag: ' + flag);
  }
});

test('YouTube downloader rejects unsupported media kinds', () => {
  assert.throws(() => buildYtDlpArgs({
    url: 'https://www.youtube.com/watch?v=' + validId,
    kind: 'image',
    outputDir: '/tmp/wabam-youtube-test'
  }), /UNSUPPORTED_MEDIA_KIND/);
});

test('YouTube access verification errors are classified as restricted', () => {
  assert.equal(classifyYouTubeDownloadError('Sign in to confirm you are not a bot'), 'YOUTUBE_ACCESS_RESTRICTED');
});

test('YouTube private video errors are classified as restricted', () => {
  assert.equal(classifyYouTubeDownloadError('This is a private video'), 'YOUTUBE_ACCESS_RESTRICTED');
});

test('YouTube unavailable video errors receive a stable category', () => {
  assert.equal(classifyYouTubeDownloadError('Video unavailable'), 'YOUTUBE_VIDEO_UNAVAILABLE');
});

test('YouTube outdated downloader errors receive a stable category', () => {
  assert.equal(classifyYouTubeDownloadError('Please update yt-dlp'), 'YOUTUBE_ENGINE_OUTDATED');
});

test('YouTube network failures receive a stable category', () => {
  assert.equal(classifyYouTubeDownloadError('HTTP Error 429: Too Many Requests'), 'YOUTUBE_NETWORK_ERROR');
});
