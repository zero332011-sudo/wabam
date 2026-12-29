import test from 'node:test';
import assert from 'node:assert/strict';
import { publicSiteUrl, DEFAULT_PUBLIC_SITE_URL } from '../src/public-url.js';

test('public site URL is detected from Altare automatically', () => {
  assert.equal(publicSiteUrl('', { ALTARE_URL: 'https://wabam.go.altare.global/' }), 'https://wabam.go.altare.global');
  assert.equal(publicSiteUrl('anime.html', { ALTARE_URL: 'https://my-bot.go.altare.global' }), 'https://my-bot.go.altare.global/anime.html');
});

test('explicit SON_WEBSITE_URL wins and bare domains get https', () => {
  assert.equal(publicSiteUrl('', { SON_WEBSITE_URL: 'son.example.com', ALTARE_URL: 'https://x.go.altare.global' }), 'https://son.example.com');
  assert.equal(publicSiteUrl('', { RAILWAY_PUBLIC_DOMAIN: 'app.up.railway.app' }), 'https://app.up.railway.app');
});

test('invalid values fall back to the default site', () => {
  assert.equal(publicSiteUrl('', {}), DEFAULT_PUBLIC_SITE_URL);
  assert.equal(publicSiteUrl('', { SON_WEBSITE_URL: 'ftp://bad', ALTARE_URL: 'https://user:pw@x.y' }), DEFAULT_PUBLIC_SITE_URL);
});
