import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetDirectory = path.join(root, 'bin');
const targetPath = path.join(targetDirectory, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const timeout = 90_000;

async function fetchBytes(url) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(timeout), headers: { 'user-agent': 'WABAM media installer' } });
  if (!response.ok) throw new Error('HTTP_' + response.status + ' while fetching yt-dlp release asset');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > 100 * 1024 * 1024) throw new Error('yt-dlp release asset exceeds the installer size limit');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 100 * 1024 * 1024) throw new Error('yt-dlp release asset exceeds the installer size limit');
  return bytes;
}

async function install() {
  if (process.env.YT_DLP_PATH || process.env.YT_DLP_SKIP_DOWNLOAD === '1' || process.env.YT_DLP_SKIP_DOWNLOAD === 'true') {
    console.log('WABAM yt-dlp install skipped; using YT_DLP_PATH or the host executable.');
    return;
  }
  if (process.platform !== 'linux' && process.platform !== 'win32') {
    console.warn('WABAM yt-dlp installer supports Linux and Windows hosts only; configure YT_DLP_PATH manually.');
    return;
  }
  const asset = process.platform === 'win32' ? 'yt-dlp.exe'
    : process.arch === 'arm64' ? 'yt-dlp_linux_aarch64'
    : process.arch === 'x64' ? 'yt-dlp_linux' : null;
  if (!asset) {
    console.warn('WABAM yt-dlp installer does not recognize this CPU architecture; configure YT_DLP_PATH manually.');
    return;
  }
  const base = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';
  const [checksums, binary] = await Promise.all([
    fetchBytes(base + 'SHA2-256SUMS'),
    fetchBytes(base + asset)
  ]);
  const line = checksums.toString('utf8').split(/\r?\n/).find(row => row.trim().split(/\s+/).at(-1)?.replace(/^\*/, '') === asset);
  const expected = line?.trim().split(/\s+/)[0]?.toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('Official yt-dlp SHA-256 checksum was not found');
  const actual = createHash('sha256').update(binary).digest('hex');
  if (actual !== expected) throw new Error('yt-dlp SHA-256 verification failed');
  await fs.mkdir(targetDirectory, { recursive: true });
  const temporary = targetPath + '.tmp';
  await fs.writeFile(temporary, binary, { mode: 0o755 });
  if (process.platform !== 'win32') await fs.chmod(temporary, 0o755);
  await fs.rename(temporary, targetPath);
  console.log('WABAM verified yt-dlp binary installed:', asset);
}

install().catch(error => {
  console.warn('WABAM could not install yt-dlp automatically:', error?.message || 'download failed');
  console.warn('The bot will continue to start; platform downloads require yt-dlp or YT_DLP_PATH.');
});
