import ffmpegPath from 'ffmpeg-static';
import { existsSync } from 'node:fs';

// Prefer an explicitly configured binary, then the verified ffmpeg-static asset.
// If the package asset is absent, fall back to PATH instead of spawning a stale path.
export function resolveFFmpegExecutable() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  if (configured) return configured;
  if (typeof ffmpegPath === 'string' && ffmpegPath && existsSync(ffmpegPath)) return ffmpegPath;
  return 'ffmpeg';
}

// yt-dlp accepts an explicit path; omit it when relying on PATH.
export function resolveFFmpegLocation() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  if (configured) return configured;
  return typeof ffmpegPath === 'string' && ffmpegPath && existsSync(ffmpegPath) ? ffmpegPath : null;
}
