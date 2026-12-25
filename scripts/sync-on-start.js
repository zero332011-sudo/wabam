import { spawnSync } from 'node:child_process';

const run = (args) => spawnSync('git', args, {
  cwd: process.cwd(),
  encoding: 'utf8',
  timeout: 25000,
  windowsHide: true,
  maxBuffer: 2 * 1024 * 1024
});

const current = run(['rev-parse', 'HEAD']);
if (current.error || current.status !== 0) {
  console.warn('[startup-sync] Git checkout unavailable; starting the deployed files.');
  process.exit(0);
}

// A depth-1 fetch can hide the common ancestor of the deployed checkout.
const shallow = run(['rev-parse', '--is-shallow-repository']);
const fetch = run(['fetch', '--quiet', '--no-tags',
  ...(shallow.status === 0 && shallow.stdout.trim() === 'true' ? ['--unshallow'] : []),
  'origin', 'main']);
if (fetch.error || fetch.status !== 0) {
  const reason = fetch.error?.message || fetch.stderr?.trim() || 'git fetch failed';
  console.warn('[startup-sync] Could not fetch latest main; continuing with deployed files:', reason);
  process.exit(0);
}

const remote = run(['rev-parse', 'FETCH_HEAD']);
if (remote.error || remote.status !== 0 || !remote.stdout.trim()) {
  console.warn('[startup-sync] Could not identify fetched commit; continuing with deployed files.');
  process.exit(0);
}

const currentSha = current.stdout.trim();
const remoteSha = remote.stdout.trim();
if (currentSha === remoteSha) {
  console.log('[startup-sync] Already up to date:', currentSha.slice(0, 12));
  process.exit(0);
}

const reset = run(['merge', '--ff-only', '--no-edit', 'FETCH_HEAD']);
if (reset.error || reset.status !== 0) {
  const reason = reset.error?.message || reset.stderr?.trim() || 'git fast-forward merge failed';
  console.warn('[startup-sync] Update could not be applied; continuing with deployed files:', reason);
  process.exit(0);
}

console.log('[startup-sync] Updated source before startup:', currentSha.slice(0, 12), '->', remoteSha.slice(0, 12));
