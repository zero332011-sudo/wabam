const restrictedQuery = /(?:\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine|porn|pornography|xxx|nude|nudity|self[- ]?harm|suicide|steroid|anabolic|diet pills|laxative|dnp)\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار|اباحي|إباحي|عري|محتوى جنسي|إيذاء النفس|انتحار|ستيرويد|منشطات|حبوب تنحيف|ملينات)/i;

function decode(value = '') {
  return String(value)
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}
function stripHtml(value = '') {
  return decode(String(value).replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

// Search answers are plain text in WhatsApp: never render URLs, including links embedded in snippets.
export function stripSearchUrls(value = '') {
  return String(value)
    .replace(/\[([^\]]+)\]\(\s*https?:\/\/[^)]+\)/gi, '$1')
    .replace(/(?:https?:\/\/|www\.)[^\s<>"'`]+/gi, '')
    .replace(/\b[a-z0-9][a-z0-9.-]*\.(?:com|org|net|edu|gov|io|co|uk|wikipedia)\b(?:\/[^\s<>"'`]*)?/gi, '')
    .replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.;:!?،؛])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}
function cleanText(value = '') { return stripSearchUrls(stripHtml(value)); }
function unwrapUrl(raw) {
  try {
    const url = new URL(decode(raw), 'https://www.google.com');
    for (const key of ['uddg', 'url', 'q']) {
      const value = url.searchParams.get(key);
      if (value && /^https?:\/\//i.test(value)) return value;
    }
    if (url.pathname === '/url' && url.searchParams.has('q')) return url.searchParams.get('q');
    return url.href;
  } catch { return ''; }
}
function queryTerms(query) {
  return String(query || '').toLocaleLowerCase('ar')
    .replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي')
    .split(/[^\p{L}\p{N}]+/u).filter(token => token.length > 2);
}
function relevanceScore(query, item) {
  const terms = queryTerms(query);
  if (!terms.length) return 0;
  const haystack = (String(item.title || '') + ' ' + String(item.snippet || ''))
    .toLocaleLowerCase('ar').replace(/[ًٌٍَُِّْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');
  return terms.reduce((score, term) => score + (haystack.includes(term) ? 1 : 0), 0);
}
function rankRelevant(query, items) {
  return items.map(item => ({ item, score: relevanceScore(query, item) }))
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(row => row.item);
}

export function isSearchAllowed(query) { return !restrictedQuery.test(String(query || '')); }

function sourceName(item) {
  const title = cleanText(item?.title || '');
  if (title) return title;
  try { return new URL(item?.url).hostname.replace(/^www\./, ''); } catch { return 'مصدر بحث'; }
}

export function formatFallbackSearchReply(result) {
  const snippets = (Array.isArray(result?.snippets) ? result.snippets : [])
    .map(item => ({ title: cleanText(item?.title || ''), snippet: cleanText(item?.snippet || '') }))
    .filter(item => item.snippet)
    .slice(0, 5);
  const citations = (Array.isArray(result?.citations) ? result.citations : []).slice(0, 5);
  const answer = snippets.length
    ? snippets.map((item, index) => (index ? '• ' : '') + item.snippet).join('\n\n')
    : 'لم تتوفر مقتطفات كافية لصياغة إجابة مستقلة؛ أسماء المصادر المتاحة مذكورة أدناه.';
  const sourceTitles = [...new Set(citations.map(sourceName).filter(Boolean))];
  const sources = sourceTitles.length ? '\n\n🔎 المصادر: ' + sourceTitles.join('، ') : '';
  return cleanText('🔎 إجابة البحث — ملخص للمقتطفات المتاحة، وليست تحققًا مستقلًا من كامل الصفحات:\n\n' + answer + sources).slice(0, 6500);
}

function parseResults(html, provider) {
  const results = [];
  const add = (href, title, snippet = '') => {
    const url = unwrapUrl(href);
    const cleanTitle = cleanText(title);
    if (!/^https?:\/\//i.test(url) || !cleanTitle || results.some(item => item.url === url)) return;
    if (/^(?:google|bing|duckduckgo)\.com$/i.test(new URL(url).hostname)) return;
    results.push({ title: cleanTitle, url, snippet: cleanText(snippet) });
  };

  if (provider === 'bing') {
    const blocks = html.match(/<li\b[^>]*class=["'][^"']*b_algo[^"']*["'][^>]*>[\s\S]*?<\/li>/gi) || [];
    for (const block of blocks) {
      const a = block.match(/<h2[^>]*>\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (a) {
        const snippet = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        add(a[1], a[2], snippet?.[1] || '');
      }
    }
  }

  const anchors = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchors.exec(html)) && results.length < 12) {
    const attrs = match[1] || '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '';
    const cls = (attrs.match(/\bclass\s*=\s*["']([^"']*)["']/i)?.[1] || '').toLowerCase();
    const isDDG = /result__a|result-link/.test(cls);
    const isGoogle = provider === 'google' && (/^\/url\?/.test(href) || /<h3/i.test(match[2]));
    const isBing = provider === 'bing' && /<h2/i.test(match[2]);
    if (isDDG || isGoogle || isBing) {
      const nearby = html.slice(match.index, match.index + 2400);
      const snippet = nearby.match(/class=["'][^"']*(?:result__snippet|b_caption|VwiC3b|aCOpRe)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p|span)>/i);
      add(href, match[2], snippet?.[1] || '');
    }
  }
  return results.slice(0, 8);
}

async function searchWikipedia(query) {
  const languageOrder = /[؀-ۿ]/.test(query) ? ['ar', 'en'] : ['en', 'ar'];
  for (const language of languageOrder) {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2',
      list: 'search', srsearch: query, srlimit: '5', srprop: 'snippet'
    });
    const response = await fetch('https://' + language + '.wikipedia.org/w/api.php?' + params, {
      headers: { 'User-Agent': 'WABAM/2.0 (educational search fallback)' },
      signal: AbortSignal.timeout(12_000)
    });
    if (!response.ok) throw new Error('WIKIPEDIA_HTTP_ERROR');
    const data = await response.json();
    const rows = data?.query?.search || [];
    if (rows.length) {
      const results = rankRelevant(query, rows.map(row => ({
        title: stripHtml(row.title),
        url: 'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(String(row.title || '').replace(/ /g, '_')),
        snippet: stripHtml(row.snippet || '')
      }))).slice(0, 5);
      return {
        text: '🔎 نتائج موسوعية بديلة:\n\n' + results.map((item, index) =>
          (index + 1) + '. ' + item.title + (item.snippet ? '\n' + item.snippet : '')
        ).join('\n\n'),
        snippets: results.map(({ title, snippet }) => ({ title, snippet })),
        citations: results.map(({ title, url }) => ({ title, url }))
      };
    }
  }
  return null;
}

async function searchDuckDuckGoInstant(query) {
  const params = new URLSearchParams({ q: query, format: 'json', no_html: '1', skip_disambig: '1' });
  const response = await fetch('https://api.duckduckgo.com/?' + params, {
    headers: { 'User-Agent': 'WABAM/2.0 (educational search fallback)' },
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error('DUCKDUCKGO_API_ERROR');
  const data = await response.json();
  const rows = [];
  if (data?.AbstractText && data?.AbstractURL) rows.push({ title: data.Heading || 'ملخص', url: data.AbstractURL, snippet: data.AbstractText });
  const collect = items => {
    for (const item of items || []) {
      if (item?.FirstURL && item?.Text) rows.push({ title: item.Text.split(' - ')[0], url: item.FirstURL, snippet: item.Text });
      if (item?.Topics) collect(item.Topics);
    }
  };
  collect(data?.RelatedTopics);
  const uniqueRows = [...new Map(rows.map(item => [item.url, item])).values()];
  const ranked = rankRelevant(query, uniqueRows);
  const results = (ranked.length ? ranked : uniqueRows).slice(0, 5);
  if (!results.length) return null;
  return {
    text: '🔎 نتائج بحث بديلة:\n\n' + results.map((item, index) =>
      (index + 1) + '. ' + item.title + '\n' + item.snippet
    ).join('\n\n'),
    snippets: results.map(({ title, snippet }) => ({ title, snippet })),
    citations: results.map(({ title, url }) => ({ title, url }))
  };
}

export async function searchWebFallback(query) {
  if (restrictedQuery.test(String(query || ''))) throw new Error('SEARCH_NOT_AVAILABLE_FOR_THIS_QUERY');
  const cleanedQuery = String(query || '').trim();
  for (const provider of [searchWikipedia, searchDuckDuckGoInstant]) {
    try {
      const result = await provider(cleanedQuery);
      if (result?.citations?.length) return result;
    } catch (error) {
      console.warn('WABAM API search fallback failed:', error?.name || 'provider error');
    }
  }
  const q = encodeURIComponent(cleanedQuery);
  const providers = [
    { name: 'bing', url: 'https://www.bing.com/search?q=' + q },
    { name: 'google', url: 'https://www.google.com/search?udm=14&q=' + q },
    { name: 'duckduckgo', url: 'https://html.duckduckgo.com/html/?q=' + q },
    { name: 'duckduckgo-lite', url: 'https://lite.duckduckgo.com/lite/?q=' + q }
  ];
  for (const provider of providers) {
    try {
      const response = await fetch(provider.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ar,en-US;q=0.8,en;q=0.6'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(15_000)
      });
      if (!response.ok) throw new Error('PROVIDER_HTTP_ERROR');
      const html = await response.text();
      if (/captcha|unusual traffic|verify you are human|robot check/i.test(html.slice(0, 12000))) {
        throw new Error(provider.name.toUpperCase() + '_BLOCKED');
      }
      const parsed = parseResults(html, provider.name.startsWith('duckduckgo') ? 'duckduckgo' : provider.name);
      const ranked = rankRelevant(cleanedQuery, parsed);
      const results = ranked.length ? ranked : parsed;
      if (!results.length) throw new Error(provider.name.toUpperCase() + '_NO_RESULTS');
      const selected = results.slice(0, 5);
      return {
        text: '🔎 نتائج البحث المباشر:\n\n' + selected.map((item, i) =>
          (i + 1) + '. ' + item.title + (item.snippet ? '\n' + item.snippet : '')
        ).join('\n\n'),
        snippets: selected.map(({ title, snippet }) => ({ title, snippet })),
        citations: selected.map(item => ({ title: item.title, url: item.url }))
      };
    } catch (error) {
      console.warn('WABAM search provider failed:', provider.name, error?.name || 'provider error');
    }
  }
  throw new Error('SEARCH_PROVIDERS_FAILED');
}
