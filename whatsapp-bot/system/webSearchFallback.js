const restrictedQuery = /(?:\\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

function decode(value = '') {
  return String(value)
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&#x27;/gi, "'")
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
}
function stripHtml(value = '') {
  return decode(String(value).replace(/<script[\\s\\S]*?<\\/script>/gi, ' ')
    .replace(/<style[\\s\\S]*?<\\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\\s+/g, ' ').trim();
}
function unwrapUrl(raw) {
  try {
    const url = new URL(decode(raw), 'https://www.google.com');
    for (const key of ['uddg', 'url', 'q']) {
      const value = url.searchParams.get(key);
      if (value && /^https?:\\/\\//i.test(value)) return value;
    }
    if (url.pathname === '/url' && url.searchParams.has('q')) return url.searchParams.get('q');
    return url.href;
  } catch { return ''; }
}
export function isSearchAllowed(query) { return !restrictedQuery.test(String(query || '')); }

function parseResults(html, provider) {
  const results = [];
  const add = (href, title, snippet = '') => {
    const url = unwrapUrl(href);
    const cleanTitle = stripHtml(title);
    if (!/^https?:\\/\\//i.test(url) || !cleanTitle || results.some(item => item.url === url)) return;
    if (/^(?:google|bing|duckduckgo)\\.com$/i.test(new URL(url).hostname)) return;
    results.push({ title: cleanTitle, url, snippet: stripHtml(snippet) });
  };

  if (provider === 'bing') {
    const blocks = html.match(/<li\\b[^>]*class=["'][^"']*b_algo[^"']*["'][^>]*>[\\s\\S]*?<\\/li>/gi) || [];
    for (const block of blocks) {
      const a = block.match(/<h2[^>]*>\\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>/i);
      if (a) {
        const snippet = block.match(/<p[^>]*>([\\s\\S]*?)<\\/p>/i);
        add(a[1], a[2], snippet?.[1] || '');
      }
    }
  }

  const anchors = /<a\\b([^>]*)>([\\s\\S]*?)<\\/a>/gi;
  let match;
  while ((match = anchors.exec(html)) && results.length < 12) {
    const attrs = match[1] || '';
    const hrefMatch = attrs.match(/\\bhref\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))/i);
    if (!hrefMatch) continue;
    const href = hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '';
    const cls = (attrs.match(/\\bclass\\s*=\\s*["']([^"']*)["']/i)?.[1] || '').toLowerCase();
    const isDDG = /result__a|result-link/.test(cls);
    const isGoogle = provider === 'google' && (/^\\/url\\?/.test(href) || /<h3/i.test(match[2]));
    const isBing = provider === 'bing' && /<h2/i.test(match[2]);
    if (isDDG || isGoogle || isBing) {
      const nearby = html.slice(match.index, match.index + 2400);
      const snippet = nearby.match(/class=["'][^"']*(?:result__snippet|b_caption|VwiC3b|aCOpRe)[^"']*["'][^>]*>([\\s\\S]*?)<\\/(?:div|p|span)>/i);
      add(href, match[2], snippet?.[1] || '');
    }
  }
  return results.slice(0, 8);
}

export async function searchWebFallback(query) {
  if (restrictedQuery.test(String(query || ''))) throw new Error('SEARCH_NOT_AVAILABLE_FOR_THIS_QUERY');
  const q = encodeURIComponent(String(query || '').trim());
  const providers = [
    { name: 'bing', url: 'https://www.bing.com/search?q=' + q },
    { name: 'google', url: 'https://www.google.com/search?udm=14&q=' + q },
    { name: 'duckduckgo', url: 'https://html.duckduckgo.com/html/?q=' + q },
    { name: 'duckduckgo-lite', url: 'https://lite.duckduckgo.com/lite/?q=' + q }
  ];
  const errors = [];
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
      if (!response.ok) throw new Error(provider.name.toUpperCase() + '_HTTP_' + response.status);
      const html = await response.text();
      if (/captcha|unusual traffic|verify you are human|robot check/i.test(html.slice(0, 12000))) {
        throw new Error(provider.name.toUpperCase() + '_BLOCKED');
      }
      const results = parseResults(html, provider.name.startsWith('duckduckgo') ? 'duckduckgo' : provider.name);
      if (!results.length) throw new Error(provider.name.toUpperCase() + '_NO_RESULTS');
      const selected = results.slice(0, 5);
      return {
        text: '🔎 نتائج البحث المباشر:\\n\\n' + selected.map((item, i) =>
          (i + 1) + '. ' + item.title + (item.snippet ? '\\n' + item.snippet : '') + '\\n' + item.url
        ).join('\\n\\n'),
        citations: selected.map(item => ({ title: item.title, url: item.url }))
      };
    } catch (error) {
      errors.push(String(error?.message || error));
      console.warn('WABAM search provider failed:', provider.name, error?.message || error);
    }
  }
  throw new Error('SEARCH_PROVIDERS_FAILED: ' + errors.join(' | ').slice(0, 700));
}
