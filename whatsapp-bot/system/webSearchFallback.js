const restrictedQuery = /(?:\\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

function decode(value = '') {
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#x27;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function stripHtml(value = '') {
  return decode(String(value).replace(/<script[\\s\\S]*?<\\/script>/gi, ' ')
    .replace(/<style[\\s\\S]*?<\\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')).replace(/\\s+/g, ' ').trim();
}
export function isSearchAllowed(query) { return !restrictedQuery.test(String(query || '')); }

function parseResults(html) {
  const results = [];
  const anchors = /<a\\b([^>]*)>([\\s\\S]*?)<\\/a>/gi;
  let match;
  while ((match = anchors.exec(html)) && results.length < 8) {
    const attrs = match[1] || '';
    if (!/\\bclass\\s*=\\s*["'][^"']*(?:result__a|result-link)[^"']*["']/i.test(attrs)) continue;
    const hrefMatch = attrs.match(/\\bhref\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))/i);
    if (!hrefMatch) continue;
    let href = decode(hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '');
    try {
      const parsed = new URL(href, 'https://duckduckgo.com');
      href = parsed.searchParams.get('uddg') || parsed.href;
    } catch {}
    if (!/^https?:\\/\\//i.test(href)) continue;
    const title = stripHtml(match[2]);
    if (!title || results.some(item => item.url === href)) continue;
    const nearby = html.slice(match.index, match.index + 4200);
    const snippetMatch = nearby.match(/class\\s*=\\s*["'][^"']*result(?:__snippet|-snippet)[^"']*["'][^>]*>([\\s\\S]*?)<\\/(?:a|div|td)>/i);
    results.push({ title, url: href, snippet: snippetMatch ? stripHtml(snippetMatch[1]) : '' });
  }
  return results;
}

export async function searchWebFallback(query) {
  if (restrictedQuery.test(query)) throw new Error('SEARCH_NOT_AVAILABLE_FOR_THIS_QUERY');
  const endpoints = [
    'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query),
    'https://lite.duckduckgo.com/lite/?q=' + encodeURIComponent(query)
  ];
  let lastError;
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml'
        },
        signal: AbortSignal.timeout(18_000)
      });
      if (!response.ok) throw new Error('WEB_SEARCH_HTTP_' + response.status);
      const html = await response.text();
      const results = parseResults(html);
      if (!results.length) throw new Error('WEB_SEARCH_NO_RESULTS');
      const selected = results.slice(0, 5);
      return {
        text: 'تعذر استخدام Gemini؛ استخدمت بحث الويب البديل. هذه أبرز النتائج، مع روابط المصادر لفتح التفاصيل.\\n\\n' +
          selected.map((item, index) => (index + 1) + '. ' + item.title + (item.snippet ? '\\n' + item.snippet : '')).join('\\n\\n'),
        citations: selected.map(item => ({ title: item.title, url: item.url }))
      };
    } catch (error) {
      lastError = error;
      console.warn('WABAM search provider failed:', error?.message || error);
    }
  }
  throw lastError || new Error('WEB_SEARCH_NO_RESULTS');
}
