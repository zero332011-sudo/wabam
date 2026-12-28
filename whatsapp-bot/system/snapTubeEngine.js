// SnapTube-inspired quality profiles implemented with the portable yt-dlp CLI.
// This is original adapter code; it does not embed or execute Android APK components.
export const SNAP_TUBE_QUALITY_PROFILES = Object.freeze({
  auto: Object.freeze({ label: 'تلقائي', maxHeight: null, audioQuality: '0' }),
  low: Object.freeze({ label: 'منخفضة (360p)', maxHeight: 360, audioQuality: '8' }),
  medium: Object.freeze({ label: 'متوسطة (480p)', maxHeight: 480, audioQuality: '5' }),
  high: Object.freeze({ label: 'عالية (1080p)', maxHeight: 1080, audioQuality: '0' }),
  '144p': Object.freeze({ label: '144p', maxHeight: 144, audioQuality: '0' }),
  '240p': Object.freeze({ label: '240p', maxHeight: 240, audioQuality: '0' }),
  '360p': Object.freeze({ label: '360p', maxHeight: 360, audioQuality: '0' }),
  '480p': Object.freeze({ label: '480p', maxHeight: 480, audioQuality: '0' }),
  '720p': Object.freeze({ label: '720p', maxHeight: 720, audioQuality: '0' }),
  '1080p': Object.freeze({ label: '1080p', maxHeight: 1080, audioQuality: '0' }),
  '1440p': Object.freeze({ label: '1440p', maxHeight: 1440, audioQuality: '0' }),
  '2160p': Object.freeze({ label: '2160p', maxHeight: 2160, audioQuality: '0' })
});

export function normalizeSnapTubeQuality(value) {
  const key = String(value || 'auto').trim().toLowerCase();
  const aliases = { تلقائي: 'auto', منخفضة: 'low', متوسطة: 'medium', عالية: 'high', '4k': '2160p' };
  const normalized = aliases[key] || key;
  return Object.hasOwn(SNAP_TUBE_QUALITY_PROFILES, normalized) ? normalized : null;
}

export function getSnapTubeQualityProfile(value) {
  const normalized = normalizeSnapTubeQuality(value) || 'auto';
  return { key: normalized, ...SNAP_TUBE_QUALITY_PROFILES[normalized] };
}

export function buildSnapTubeFormatSelector({ kind, quality = 'auto', maxFileSize }) {
  const profile = getSnapTubeQualityProfile(quality);
  const size = String(maxFileSize || '18M').replace(/[^0-9M]/g, '') || '18M';
  if (kind === 'audio') {
    return {
      selector: `bestaudio[filesize<${size}]/bestaudio[filesize_approx<${size}]/worstaudio`,
      audioQuality: profile.audioQuality
    };
  }
  if (kind !== 'video') throw new Error('UNSUPPORTED_MEDIA_KIND');
  const height = profile.maxHeight;
  const selector = height
    ? `best[height<=${height}][filesize<${size}]/best[height<=${height}][filesize_approx<${size}]/best[height<=${height}]/worst`
    : `best[filesize<${size}]/best[filesize_approx<${size}]/best`;
  return { selector, audioQuality: profile.audioQuality };
}
