import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// This package is explicitly identified as malicious for every published version.
const BLOCKED_PACKAGES = new Set(['@kropa/mbuilder']);

function collectDependencyNames(value, found) {
  if (!value || typeof value !== 'object') return;
  for (const [name, spec] of Object.entries(value)) {
    if (BLOCKED_PACKAGES.has(name)) found.add(name);
    if (typeof spec === 'string' && /^npm:@kropa\/mbuilder(?:@|$)/i.test(spec.trim())) {
      found.add('@kropa/mbuilder');
    }
  }
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw new Error(`Cannot read security metadata at ${file}: ${error.message}`);
  }
}

export function inspectProject(root = PROJECT_ROOT) {
  const detected = new Set();
  const manifests = [
    path.join(root, 'package.json'),
    path.join(root, 'whatsapp-bot', 'package.json')
  ];

  for (const file of manifests) {
    const manifest = readJson(file);
    if (!manifest) continue;
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      collectDependencyNames(manifest[section], detected);
    }
  }

  const lock = readJson(path.join(root, 'package-lock.json'));
  for (const [key, entry] of Object.entries(lock?.packages || {})) {
    const normalized = key.replaceAll('\\\\', '/');
    if (normalized.endsWith('node_modules/@kropa/mbuilder') || entry?.name === '@kropa/mbuilder') {
      detected.add('@kropa/mbuilder');
    }
  }

  const installedPaths = [
    path.join(root, 'node_modules', '@kropa', 'mbuilder', 'package.json'),
    path.join(root, 'whatsapp-bot', 'node_modules', '@kropa', 'mbuilder', 'package.json')
  ];
  if (installedPaths.some(file => fs.existsSync(file))) detected.add('@kropa/mbuilder');

  return [...detected].sort();
}

export function runSecurityCheck(root = PROJECT_ROOT, logger = console) {
  const blocked = inspectProject(root);
  if (blocked.length) {
    logger.error('[SON SECURITY] Startup blocked. Known malicious package detected:', blocked.join(', '));
    logger.error('[SON SECURITY] Do not run npm install or start the bot until the dependency is removed and the environment is reviewed.');
    return false;
  }
  logger.log('[SON SECURITY] Dependency blocklist check passed.');
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!runSecurityCheck()) process.exitCode = 1;
}
