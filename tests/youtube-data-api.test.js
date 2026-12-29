import test from 'node:test';
import assert from 'node:assert/strict';
import { searchYouTubeVideos } from '../whatsapp-bot/commands/downloads/youtubeSearch.js';

test('official YouTube Data API v3 is preferred and normalizes public search results', async () => {
  let requestedUrl = '';
  let anonymousCalled = false;
  const results = await searchYouTubeVideos('  اختبار   رسمي  ', 40, {
    googleApiKey: 'test-key',
    googleApiFetch: async url => {
      requestedUrl = String(url);
      return {
        ok: true,
        json: async () => ({
          items: [{
            id: { videoId: 'abcdefghijk' },
            snippet: {
              title: 'نتيجة رسمية',
              channelTitle: 'قناة الاختبار',
              publishedAt: '2026-12-28T10:00:00Z'
            }
          }]
        })
      };
    },
    createClient: async () => {
      anonymousCalled = true;
      throw new Error('should not be called after official results');
    }
  });

  const parsed = new URL(requestedUrl);
  assert.equal(parsed.hostname, 'www.googleapis.com');
  assert.equal(parsed.pathname, '/youtube/v3/search');
  assert.equal(parsed.searchParams.get('key'), 'test-key');
  assert.equal(parsed.searchParams.get('q'), 'اختبار رسمي');
  assert.equal(parsed.searchParams.get('maxResults'), '40');
  assert.equal(parsed.searchParams.get('type'), 'video');
  assert.equal(anonymousCalled, false);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 'abcdefghijk');
  assert.equal(results[0].title, 'نتيجة رسمية');
  assert.equal(results[0].channel, 'قناة الاختبار');
  assert.equal(results[0].uploadDate, '2026-12-28');
});

test('anonymous YouTube.js is used when official API fails', async () => {
  let anonymousCalled = false;
  const results = await searchYouTubeVideos('fallback query', 5, {
    googleApiKey: 'invalid-test-key',
    googleApiFetch: async () => ({ ok: false, status: 403 }),
    createClient: async () => ({
      search: async () => ({
        videos: [{
          id: 'ZYXWVUTSRQP',
          title: 'Anonymous fallback result',
          author: { name: 'Fallback channel' },
          duration: { seconds: 65 },
          view_count: '2K'
        }],
        has_continuation: false
      })
    }),
    fallbackSearch: async () => {
      anonymousCalled = true;
      return [];
    }
  });

  assert.equal(anonymousCalled, false);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 'ZYXWVUTSRQP');
  assert.equal(results[0].title, 'Anonymous fallback result');
});

test('public yt-dlp fallback remains available when Google and YouTube.js fail', async () => {
  let fallbackArgs;
  const results = await searchYouTubeVideos('last fallback', 3, {
    googleApiKey: 'invalid-test-key',
    googleApiFetch: async () => ({ ok: false, status: 403 }),
    createClient: async () => { throw new Error('anonymous engine unavailable'); },
    fallbackSearch: async (...args) => {
      fallbackArgs = args;
      return [{ id: 'fallback1234' }];
    }
  });

  assert.deepEqual(fallbackArgs, ['last fallback', 3]);
  assert.deepEqual(results, [{ id: 'fallback1234' }]);
});
