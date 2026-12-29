import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPlatformMediaUrl } from '../whatsapp-bot/commands/downloads/mediaSearch.js';
import { SNAP_TUBE_REFERENCE_SITES, getMediaSourceName, isSnapTubeReferenceSite } from '../whatsapp-bot/commands/downloads/mediaSourceRegistry.js';

test('SnapTube site directory is retained as reference metadata, not treated as a universal downloader allowlist',()=>{
  assert.equal(SNAP_TUBE_REFERENCE_SITES.length,48);
  assert.equal(isSnapTubeReferenceSite('https://vimeo.com/123456'),true);
  assert.equal(isSnapTubeReferenceSite('https://example.org/video'),false);
  assert.equal(classifyPlatformMediaUrl('https://bit.ly/22uQgg6'),null);
  assert.equal(classifyPlatformMediaUrl('https://liveleak.com/video'),null);
});

test('known yt-dlp sources from the SnapTube reference are classified by the bot',()=>{
  const cases=[
    ['https://vimeo.com/123456','vimeo'],
    ['https://www.dailymotion.com/video/x123','dailymotion'],
    ['https://ok.ru/video/123','okru'],
    ['https://www.youku.com/v_show/id_X.html','youku'],
    ['https://www.iq.com/play/example','iqiyi'],
    ['https://videos.sapo.pt/abc','sapo']
  ];
  for(const [url,platform] of cases) assert.equal(classifyPlatformMediaUrl(url)?.platform,platform,url);
  assert.equal(getMediaSourceName('dailymotion'),'Dailymotion');
});

test('unsupported legacy and short-link hosts are not enabled by the source registry',()=>{
  for(const url of ['https://metacafe.com/watch/1','https://vine.com/v/1','https://bit.ly/example','https://goo.gl/example']){
    assert.equal(classifyPlatformMediaUrl(url),null,url);
  }
});
