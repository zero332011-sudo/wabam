import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspectProject, runSecurityCheck } from '../scripts/security-check.js';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'son-security-'));
  fs.mkdirSync(path.join(root, 'whatsapp-bot'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'test-project' }));
  fs.writeFileSync(path.join(root, 'whatsapp-bot', 'package.json'), JSON.stringify({ name: 'test-bot' }));
  return root;
}

test('security guard allows a clean dependency tree', () => {
  const root = fixture();
  try {
    assert.deepEqual(inspectProject(root), []);
    const messages = [];
    assert.equal(runSecurityCheck(root, { log: message => messages.push(message), error: message => messages.push(message) }), true);
    assert.match(messages.join(' '), /passed/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security guard blocks a directly declared malicious package', () => {
  const root = fixture();
  try {
    fs.writeFileSync(path.join(root, 'whatsapp-bot', 'package.json'), JSON.stringify({
      dependencies: { '@kropa/mbuilder': '1.0.3' }
    }));
    assert.deepEqual(inspectProject(root), ['@kropa/mbuilder']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security guard blocks an npm alias and lockfile entry', () => {
  const root = fixture();
  try {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
      dependencies: { 'button-builder': 'npm:@kropa/mbuilder@1.0.3' }
    }));
    fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({
      packages: { 'node_modules/@kropa/mbuilder': { version: '1.0.3' } }
    }));
    assert.deepEqual(inspectProject(root), ['@kropa/mbuilder']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security guard blocks a malicious package already installed', () => {
  const root = fixture();
  try {
    const installed = path.join(root, 'node_modules', '@kropa', 'mbuilder');
    fs.mkdirSync(installed, { recursive: true });
    fs.writeFileSync(path.join(installed, 'package.json'), JSON.stringify({ name: '@kropa/mbuilder' }));
    assert.deepEqual(inspectProject(root), ['@kropa/mbuilder']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
