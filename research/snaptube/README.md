# SnapTube APK reference (separate from bot runtime)

This folder preserves a small, non-executable reference extract from the user-provided SnapTube APK.

- `full_sites.json` is the original `assets/full_sites.json` directory extracted without modifying the APK.
- The original APK is still the user's conversation attachment; it is not copied into bot runtime or repackaged here.
- The directory contains legacy links, redirects, streaming catalogs, and sites that may no longer exist. It is reference metadata only, not a promise of current support.
- Active adapters live separately in `whatsapp-bot/system/mediaSourceRegistry.js`. Only sources with a known yt-dlp extractor are enabled there.
- No SnapTube code, native libraries, credentials, cookies, private sessions, DRM logic, or verification bypasses are copied or used.

The registry currently adds Vimeo, Dailymotion, OK.ru, Youku, iQIYI, and Sapo to the existing public-source support. Every request still passes the bot's HTTPS, DNS/public-address, size, timeout, and media-conversion checks.
