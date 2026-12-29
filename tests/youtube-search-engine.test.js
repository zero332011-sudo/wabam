import test from 'node:test';
import assert from 'node:assert/strict';
import { searchYouTubeVideos } from '../whatsapp-bot/commands/downloads/youtubeSearch.js';

const video = {
  id: 'abcdefghijk',
  title: { toString: () => 'نتيجة تجريبية' },
  author: { name: 'قناة تجريبية' },
  duration: { seconds: 125 },
  view_count: '1.2K'
};

test('YouTube.js is the primary search engine and returns normalized results', async () => {
  let searchedQuery = '';
  let fallbackCalled = false;
  const results = await searchYouTubeVideos('  اختبار   بحث  ', 10, {
    createClient: async () => ({
      search: async query => {
        searchedQuery = query;
        return { videos: [video], has_continuation: false };
      }
    }),
    fallbackSearch: async () => {
      fallbackCalled = true;
      return [];
    }
  });

  assert.equal(searchedQuery, 'اختبار بحث');
  assert.equal(fallbackCalled, false);
  assert.equal(results.length, 1);
  assert.equal(results[0].id, 'abcdefghijk');
  assert.equal(results[0].title, 'نتيجة تجريبية');
  assert.equal(results[0].duration, '2:05');
  assert.equal(results[0].viewCount, 1200);
});

test('public yt-dlp fallback is used when anonymous YouTube.js search fails', async () => {
  let fallbackArgs;
  const results = await searchYouTubeVideos('  بحث احتياطي  ', 7, {
    createClient: async () => {
      throw new Error('simulated anonymous search failure');
    },
    fallbackSearch: async (...args) => {
      fallbackArgs = args;
      return [{ id: 'fallback1234' }];
    }
  });

  assert.deepEqual(fallbackArgs, ['بحث احتياطي', 7]);
  assert.deepEqual(results, [{ id: 'fallback1234' }]);
});

test('fallback is used when YouTube.js returns no public video results', async () => {
  let fallbackCalled = false;
  const results = await searchYouTubeVideos('بحث بلا نتائج', 5, {
    createClient: async () => ({
      search: async () => ({ videos: [], has_continuation: false })
    }),
    fallbackSearch: async () => {
      fallbackCalled = true;
      return [{ id: 'fallback1234' }];
    }
  });

  assert.equal(fallbackCalled, true);
  assert.equal(results[0].id, 'fallback1234');
});
