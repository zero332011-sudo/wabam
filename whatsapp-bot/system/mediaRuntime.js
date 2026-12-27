import ffmpegPath from 'ffmpeg-static';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let installerPath = '';
try {
  const installer = await import('@ffmpeg-installer/ffmpeg');
  installerPath = String(installer.path || installer.default?.path || '').trim();
} catch {
  // Optional packaged binary; continue to the next candidate.
}

function configuredPath() {
  return String(process.env.FFMPEG_PATH || '').trim();
}

export function getFFmpegCandidates() {
  const configured = configuredPath();
  const candidates = [
    ...(configured ? [{ path: configured, source: 'FFMPEG_PATH' }] : []),
    ...(typeof ffmpegPath === 'string' && ffmpegPath && existsSync(ffmpegPath)
      ? [{ path: ffmpegPath, source: 'ffmpeg-static' }] : []),
    ...(installerPath && existsSync(installerPath)
      ? [{ path: installerPath, source: '@ffmpeg-installer/ffmpeg' }] : []),
    { path: 'ffmpeg', source: 'PATH' }
  ];
  const seen = new Set();
  return candidates.filter(candidate => {
    if (seen.has(candidate.path)) return false;
    seen.add(candidate.path);
    return true;
  });
}

function isExecutableFailure(error) {
  const detail = String(error?.stderr || error?.message || '').toLowerCase();
  return ['ENOENT', 'EACCES', 'ENOEXEC'].includes(String(error?.code || '')) ||
    Number(error?.code) === 127 ||
    /error while loading shared libraries|cannot execute binary|exec format error|not found/.test(detail);
}

// Try each independently installed executable. A broken packaged binary must
// not prevent using another package or the host's ffmpeg command.
export async function runFFmpeg(args, options = {}) {
  const failures = [];
  let lastError = null;
  for (const candidate of getFFmpegCandidates()) {
    try {
      return await execFileAsync(candidate.path, args, {
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
        ...options
      });
    } catch (error) {
      lastError = error;
      failures.push(candidate.source + ':' + String(error?.code || error?.message || 'unavailable').slice(0, 160));
    }
  }
  if (lastError && !failures.every(item => /ENOENT|EACCES|ENOEXEC|127|not found/i.test(item))) {
    lastError.ffmpegAttempts = failures;
    throw lastError;
  }
  const error = new Error('FFMPEG_NOT_AVAILABLE');
  error.code = 'FFMPEG_NOT_AVAILABLE';
  error.attempts = failures;
  throw error;
}

// Synchronous resolver retained for consumers that only need a hint.
// Actual conversions should use runFFmpeg() so all candidates are attempted.
export function resolveFFmpegExecutable() {
  return getFFmpegCandidates()[0]?.path || 'ffmpeg';
}

export function resolveFFmpegLocation() {
  const configured = configuredPath();
  if (configured) return configured;
  const packaged = getFFmpegCandidates().find(candidate => candidate.source !== 'PATH');
  return packaged?.path || null;
}

export async function getFFmpegRuntimeStatus() {
  const failures = [];
  for (const candidate of getFFmpegCandidates()) {
    try {
      const { stdout } = await execFileAsync(candidate.path, ['-version'], {
        timeout: 5_000,
        windowsHide: true,
        maxBuffer: 1024 * 1024
      });
      const version = String(stdout || '').match(/ffmpeg version\s+([^\s]+)/i)?.[1] || 'متاح';
      return {
        executable: candidate.path,
        source: candidate.source,
        available: true,
        version,
        reason: ''
      };
    } catch (error) {
      failures.push(candidate.source + ':' + String(error?.code || error?.message || 'unavailable').slice(0, 120));
      if (!isExecutableFailure(error)) {
        // A runnable FFmpeg returning a nonzero result still needs investigation;
        // continue to another independent binary before reporting failure.
        continue;
      }
    }
  }
  return {
    executable: '',
    source: 'غير متاح',
    available: false,
    version: '',
    reason: failures.join(' | ').slice(0, 360) || 'لم يتم العثور على ملف تنفيذي صالح'
  };
}
