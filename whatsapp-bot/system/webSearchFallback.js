const restrictedQuery = /(?:\b(?:gun|firearm|ammo|ammunition|explosive|grenade|bomb|knife|switchblade|taser|pepper spray|poison|toxin|pesticide|cocaine|heroin|meth|fentanyl|marijuana|cannabis|weed|thc|vape|cigarette|alcohol|beer|vodka|casino|betting|sportsbook|slot machine)\b|سلاح|اسلحه|مسدس|بندقيه|بندقية|ذخيره|ذخيرة|متفجر|قنبله|قنبلة|سكين|مطواه|مطواة|صاعق|فلفل|سموم|مبيد|مخدر|كوكايين|هيروين|حشيش|ماريجوانا|فيب|سجائر|خمور|كحول|مراهنات|قمار)/i;

function decode(value = '') {
  return String(value).replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&#x27;|&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
export function isSearchAllowed(query) { return !restrictedQuery.test(String(query || '')); }
export async function searchWebFallback(query) {
  if (restrictedQuery.test(query)) throw new Error('SEARCH_NOT_AVAILABLE_FOR_THIS_QUERY');
  const response = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WABAMSearch/2.0)' },
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error('WEB_SEARCH_HTTP_' + response.status);
  const html = await response.text();
  const results = [];
  const pattern = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(html)) && results.length < 5) {
    let href = decode(match[1]);
    try {
      const parsed = new URL(href, 'https://duckduckgo.com');
      const redirected = parsed.searchParams.get('uddg');
      if (redirected) href = decodeURIComponent(redirected);
    } catch {}
    if (!/^https?:\/\//i.test(href)) continue;
    const title = decode(match[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (!title || results.some(item => item.url === href)) continue;
    const nearby = html.slice(match.index, match.index + 2600);
    const snippetMatch = nearby.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div)>/i);
    const snippet = snippetMatch ? decode(snippetMatch[1].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() : '';
    results.push({ title, url: href, snippet });
  }
  if (!results.length) throw new Error('WEB_SEARCH_NO_RESULTS');
  return {
    text: 'تعذر استخدام Gemini بسبب حد الحصة أو ضغط الخدمة، لذلك استخدمت بحث الويب البديل. هذه أبرز النتائج؛ افتح المصادر لقراءة التفاصيل.\n\n' +
      results.map((item, i) => (i + 1) + '. ' + item.title + (item.snippet ? '\n' + item.snippet : '')).join('\n\n'),
    citations: results.map(item => ({ title: item.title, url: item.url }))
  };
}