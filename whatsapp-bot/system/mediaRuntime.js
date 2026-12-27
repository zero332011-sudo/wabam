import ffmpegPath from 'ffmpeg-static';
import { existsSync } from 'node:fs';

let installerPath = '';
try {
  const installer = await import('@ffmpeg-installer/ffmpeg');
  installerPath = String(installer.path || installer.default?.path || '').trim();
} catch {
  // Optional second packaged binary; continue to PATH if unavailable.
}

function packagedFFmpegPath() {
  for (const candidate of [ffmpegPath, installerPath]) {
    if (typeof candidate === 'string' && candidate && existsSync(candidate)) return candidate;
  }
  return '';
}

// Prefer an explicit path, then either packaged binary, then the system PATH.
// A missing optional binary must never prevent the bot from starting.
export function resolveFFmpegExecutable() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  if (configured) return configured;
  return packagedFFmpegPath() || 'ffmpeg';
}

// yt-dlp accepts an explicit path; omit it when relying on PATH.
export function resolveFFmpegLocation() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  return configured || packagedFFmpegPath() || null;
}

export function getFFmpegRuntimeStatus() {
  const configured = String(process.env.FFMPEG_PATH || '').trim();
  const packaged = packagedFFmpegPath();
  return {
    executable: configured || packaged || 'ffmpeg',
    source: configured ? 'FFMPEG_PATH' : packaged === ffmpegPath && packaged ? 'ffmpeg-static' : packaged ? '@ffmpeg-installer/ffmpeg' : 'PATH',
    packagedAvailable: Boolean(packaged)
  };
}
