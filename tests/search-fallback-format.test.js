import test from 'node:test';
import assert from 'node:assert/strict';
import { aiCommand, formatReply } from '../whatsapp-bot/commands/ai/ai.js';
import { formatFallbackSearchReply, searchWebFallback } from '../whatsapp-bot/commands/ai/webSearchFallback.js';

const noUrls = text => assert.doesNotMatch(text, /https?:\/\/|www\.|[\w.-]+\.(?:com|org|net|edu|gov|io)(?:\/|\?)[^\s]*/i);
const jsonResponse = data => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });

test('fallback search reply contains useful excerpts and source names, never source URLs', () => {
  const reply = formatFallbackSearchReply({
    snippets: [
      { title: 'مصدر أول', snippet: 'توضح النتيجة أن الماء يغلي قرب 100 درجة مئوية عند مستوى سطح البحر.' },
      { title: 'مصدر ثان', snippet: 'تؤثر الارتفاعات وتغيرات الضغط في درجة الغليان. للمزيد https://example.org/pressure' }
    ],
    citations: [
      { title: 'مصدر أول', url: 'https://example.org/boiling' },
      { title: 'مصدر ثان', url: 'https://example.net/pressure' }
    ]
  });
  assert.match(reply, /إجابة البحث/);
  assert.match(reply, /الماء يغلي قرب 100 درجة مئوية/);
  assert.match(reply, /تؤثر الارتفاعات وتغيرات الضغط/);
  assert.match(reply, /المصادر: مصدر أول، مصدر ثان/);
  noUrls(reply);
});

test('fallback formatter remains transparent when no snippets are available', () => {
  const reply = formatFallbackSearchReply({
    snippets: [],
    citations: [{ title: 'صفحة مرجعية', url: 'https://example.org/page' }]
  });
  assert.match(reply, /لم تتوفر مقتطفات كافية/);
  assert.match(reply, /المصادر: صفحة مرجعية/);
  noUrls(reply);
});

test('Gemini search formatting removes inline URLs and lists source names only', () => {
  const reply = formatReply({
    text: 'ملخص مفيد. راجع https://example.org/report أو [المصدر](https://example.net/page).',
    citations: [{ title: 'تقرير علمي', url: 'https://example.org/report' }, { title: 'https://example.net/page', url: 'https://example.net/page' }]
  }, true);
  assert.match(reply, /ملخص مفيد/);
  assert.match(reply, /المصادر: تقرير علمي، example\.net/);
  noUrls(reply);
});

test('Wikipedia fallback returns plain snippets and no links in its displayed result', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(String(url), /wikipedia\.org/);
    return jsonResponse({ query: { search: [{ title: 'الطاقة الشمسية', snippet: 'تُحوّل الخلايا الشمسية ضوء الشمس إلى كهرباء.' }] } });
  });
  const result = await searchWebFallback('الطاقة الشمسية');
  assert.match(result.text, /تُحوّل الخلايا الشمسية/);
  assert.match(formatFallbackSearchReply(result), /المصادر: الطاقة الشمسية/);
  noUrls(result.text);
  noUrls(formatFallbackSearchReply(result));
});

test('DuckDuckGo API fallback formats excerpts rather than URLs', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('wikipedia.org')) return jsonResponse({ query: { search: [] } });
    assert.match(String(url), /api\.duckduckgo\.com/);
    return jsonResponse({
      AbstractText: 'تشرح المقالة أساسيات الطاقة الشمسية.',
      AbstractURL: 'https://example.org/solar',
      Heading: 'الطاقة الشمسية', RelatedTopics: []
    });
  });
  const result = await searchWebFallback('solar power');
  assert.match(result.text, /تشرح المقالة أساسيات الطاقة الشمسية/);
  assert.match(formatFallbackSearchReply(result), /المصادر: الطاقة الشمسية/);
  noUrls(result.text);
  noUrls(formatFallbackSearchReply(result));
});

test('HTML search fallback extracts snippets and suppresses destination URLs', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const value = String(url);
    if (value.includes('wikipedia.org')) return jsonResponse({ query: { search: [] } });
    if (value.includes('api.duckduckgo.com')) return jsonResponse({});
    assert.match(value, /bing\.com\/search/);
    return new Response('<ol><li class="b_algo"><h2><a href="https://example.org/solar">الطاقة الشمسية</a></h2><p>تنتج الألواح الكهرباء من ضوء الشمس.</p></li></ol>', { status: 200 });
  });
  const result = await searchWebFallback('solar panels');
  assert.match(result.text, /تنتج الألواح الكهرباء/);
  noUrls(result.text);
  noUrls(formatFallbackSearchReply(result));
});

test('provider failures expose only a stable generic error, not URLs', async t => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('failed at https://private.example/path?key=secret'); });
  await assert.rejects(searchWebFallback('a harmless topic'), error => {
    assert.equal(error.message, 'SEARCH_PROVIDERS_FAILED');
    noUrls(error.message);
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
});

test('WhatsApp search failure messages remain generic even when providers throw URL-bearing errors', async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'mock-key';
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });
  t.mock.method(globalThis, 'fetch', async input => {
    if (String(input).includes('generativelanguage.googleapis.com')) {
      return new Response(JSON.stringify({ error: { message: 'Rejected; see https://private.example/api?token=secret' } }), { status: 503 });
    }
    throw new Error('network failed at https://private.example/fallback?token=secret');
  });
  const messages = [];
  const sock = { sendMessage: async (_jid, content) => messages.push(content.text) };
  const handled = await aiCommand(sock, { key: { remoteJid: 'mock-search-failure-987654@s.whatsapp.net' } }, '.بحث موضوع تجريبي');
  assert.equal(handled, true);
  assert.ok(messages.length >= 2);
  for (const message of messages) {
    noUrls(message);
    assert.doesNotMatch(message, /private\.example|secret/);
  }
});
