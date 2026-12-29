# SnapTube APK reference (separate from bot runtime)

This folder keeps a normalized reference index extracted from the user-provided SnapTube APK. It is research data only and is not imported into the bot's runtime.

- `full_sites.json` contains the 48 site names and URLs listed by the APK's `assets/full_sites.json`. The original icon URL fields are intentionally omitted from this normalized index.
- Original uploaded APK: `Click_me_to_install_SnapTube_tube_snaptubecom.apk` (kept as the original conversation attachment; not modified, repackaged, or copied into the bot).
- Original APK SHA-256: `2d8c3ca562b141af04eb69ed348ded29a0cd5bcced285df74e2782c396729144`.
- Extracted source asset SHA-256: `1d61e2b80bc954e5e233c7acd4b8f95dfef32d3f2a0e7602ed3ad059b08be5f9`.

The directory contains legacy links, redirects, streaming catalogs, and sites that may no longer exist. It is reference metadata only, not a promise of current support.

Active adapters live separately in `whatsapp-bot/commands/downloads/mediaSourceRegistry.js`. Only sources with known yt-dlp extractors are enabled there. The bot keeps its own HTTPS, DNS/public-address, size, timeout, and media-conversion checks.

No SnapTube code, native libraries, credentials, cookies, private sessions, DRM logic, or verification bypasses are copied or used.
