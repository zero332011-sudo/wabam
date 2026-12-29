// Public HTTPS address of the SON website / games app.
// Order: explicit variables first, then the address the hosting platform
// provides automatically (Altare sets ALTARE_URL for every app with a domain),
// then a built-in default. Nothing needs to be configured on Altare.
export const DEFAULT_PUBLIC_SITE_URL = 'https://wabam.go.altare.global';

const withScheme = value => {
  const text = String(value || '').trim();
  if (!text) return '';
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text;
};

export function publicSiteCandidates(env = process.env) {
  return [
    env.SON_WEBSITE_URL,
    env.PUBLIC_BASE_URL,
    env.GAMES_APP_URL,
    env.PUBLIC_APP_URL,
    env.ALTARE_URL,
    env.RAILWAY_PUBLIC_DOMAIN,
    env.RENDER_EXTERNAL_URL,
    env.KOYEB_PUBLIC_DOMAIN
  ].map(withScheme).filter(Boolean);
}

export function publicSiteUrl(pathname = '', env = process.env) {
  for (const candidate of [...publicSiteCandidates(env), DEFAULT_PUBLIC_SITE_URL]) {
    try {
      const url = new URL(candidate);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
      const base = url.origin + url.pathname.replace(/\/+$/, '');
      return pathname ? base + '/' + String(pathname).replace(/^\/+/, '') : base;
    } catch {}
  }
  return DEFAULT_PUBLIC_SITE_URL;
}
