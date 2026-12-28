import test from 'node:test';
import assert from 'node:assert/strict';
import { buildYouTubeSearchQuery, normalizeYouTubeSearchItems, parseYouTubeSearchOutput } from '../whatsapp-bot/system/youtubeSearch.js';

test('YouTube search asks yt-dlp for the latest 40 public search results',()=>{
  assert.equal(buildYouTubeSearchQuery('dragon ball'),'ytsearchdate40:dragon ball');
  assert.equal(buildYouTubeSearchQuery('anime',12),'ytsearchdate12:anime');
  assert.throws(()=>buildYouTubeSearchQuery('x'),/YOUTUBE_SEARCH_QUERY_INVALID/);
});

test('YouTube search rejects restricted queries without attempting an authenticated session',()=>{
  assert.throws(()=>buildYouTubeSearchQuery('سلاح'),/YOUTUBE_SEARCH_RESTRICTED/);
});

test('YouTube results are normalized, deduplicated, and limited to validated video IDs',()=>{
  const rows=normalizeYouTubeSearchItems([
    {id:'abcdefghijk',title:'Video one',channel:'Channel',duration:95,upload_date:'20261228',view_count:1234},
    {id:'abcdefghijk',title:'Duplicate'},
    {id:'not-a-video-id',title:'Invalid'},
    {id:'ZYXWVUTSRQP',title:'Video two'}
  ],40);
  assert.equal(rows.length,2);
  assert.equal(rows[0].url,'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(rows[0].duration,'1:35');
  assert.equal(rows[0].uploadDate,'2026-12-28');
  assert.equal(rows[0].viewCount,1234);
  assert.equal(rows[1].title,'Video two');
});

test('YouTube JSON parser reads flat playlist entries and handles invalid payloads',()=>{
  const rows=parseYouTubeSearchOutput(JSON.stringify({entries:[{id:'abcdefghijk',title:'Result'}]}));
  assert.equal(rows.length,1);
  assert.equal(rows[0].title,'Result');
  assert.throws(()=>parseYouTubeSearchOutput('{broken'),/YOUTUBE_SEARCH_INVALID_RESPONSE/);
});
