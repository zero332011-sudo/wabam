import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configureWhatsApp, getWhatsAppInstanceDetails, setWhatsAppInstanceEngine } from '../src/process-manager.js';

test('WhatsApp engine selection is stored per number without modifying either auth session', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wabam-engine-switch-'));
  const number = '201000000001';
  const instanceDir = path.join(dataDir, 'whatsapp', 'instances', number);
  const databaseDir = path.join(instanceDir, 'database');
  const baileysAuth = path.join(instanceDir, 'auth_info_baileys');
  const rabbitAuth = path.join(instanceDir, 'auth_info_baileys-rabbitxmd');
  fs.mkdirSync(databaseDir, { recursive: true });
  fs.mkdirSync(baileysAuth, { recursive: true });
  fs.mkdirSync(rabbitAuth, { recursive: true });
  fs.writeFileSync(path.join(baileysAuth, 'sentinel'), 'baileys-session');
  fs.writeFileSync(path.join(rabbitAuth, 'sentinel'), 'rabbit-session');
  fs.writeFileSync(path.join(dataDir, 'whatsapp', 'instances.json'), JSON.stringify({
    primaryNumber: number,
    instances: { [number]: { enabled: true } }
  }));
  fs.writeFileSync(path.join(databaseDir, 'data.json'), JSON.stringify({ whatsappEngine: 'baileys' }));

  try {
    configureWhatsApp({ dataDir });
    assert.equal(getWhatsAppInstanceDetails(number).engine, 'baileys');
    const changed = setWhatsAppInstanceEngine(number, 'rabbitxmd');
    assert.equal(changed.engine, 'rabbitxmd');
    assert.equal(JSON.parse(fs.readFileSync(path.join(databaseDir, 'data.json'), 'utf8')).whatsappEngine, 'rabbitxmd');
    assert.equal(fs.readFileSync(path.join(baileysAuth, 'sentinel'), 'utf8'), 'baileys-session');
    assert.equal(fs.readFileSync(path.join(rabbitAuth, 'sentinel'), 'utf8'), 'rabbit-session');
    assert.throws(() => setWhatsAppInstanceEngine(number, 'unknown'), /محرك واتساب غير معروف/);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
