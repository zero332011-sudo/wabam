import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const server = read('games-app/server.js');
const install = read('games-app/public/install.html');
const telegram = read('src/bot.js');
const sourceCode = read('whatsapp-bot/commands/developer/sourceCode.js');

test('WhatsApp pairing requires an authenticated SON player or developer account', () => {
  const route = server.slice(server.indexOf("if (url.pathname === '/api/whatsapp/install/request'"), server.indexOf("if (url.pathname === '/api/whatsapp/install/status'"));
  assert.match(route, /currentSession\(req\)/);
  assert.match(route, /!\['player', 'developer'\]\.includes/);
  assert.doesNotMatch(route, /SON Install Visitor/);
});

test('daily quota is checked before pairing and counted only after successful finish', () => {
  const request = server.slice(server.indexOf("if (url.pathname === '/api/whatsapp/install/request'"), server.indexOf("if (url.pathname === '/api/whatsapp/install/status'"));
  const finish = server.slice(server.indexOf("if (url.pathname === '/api/whatsapp/install/role'"), server.indexOf("if (url.pathname === '/api/whatsapp/install/linked'"));
  assert.match(request, /usage\.remaining <= 0/);
  assert.match(finish, /finishWebWhatsAppPairing/);
  assert.match(finish, /recordSuccessfulWhatsAppLink\(account, result\.number\)/);
  assert.ok(finish.indexOf('finishWebWhatsAppPairing') < finish.indexOf('recordSuccessfulWhatsAppLink'));
});

test('Google OAuth uses state, PKCE, and verified Google identity claims', () => {
  assert.match(server, /accounts\.google\.com\/o\/oauth2\/v2\/auth/);
  assert.match(server, /code_challenge_method/);
  assert.match(server, /code_verifier/);
  assert.match(server, /oauth2\.googleapis\.com\/tokeninfo/);
  assert.match(server, /identity\.aud !== clientId/);
  assert.match(server, /identity\.email_verified/);
  assert.match(server, /GOOGLE_CLIENT_ID/);
});

test('website controls require the developer role and expose individual plus bulk actions', () => {
  const control = server.slice(server.indexOf("if (url.pathname === '/api/whatsapp/install/control'"), server.indexOf("if (url.pathname === '/api/auth/google'"));
  assert.match(control, /role !== 'developer'/);
  for (const action of ['startAll', 'stopAll', 'restartAll', 'start', 'stop', 'restart', 'primary']) assert.ok(control.includes("'" + action + "'"));
  assert.match(install, /data-control="startAll"/);
  assert.match(install, /data-control="stopAll"/);
  assert.match(install, /data-control="restartAll"/);
});

test('install page requires account sign-in and offers Google sign-in', () => {
  assert.match(install, /id="authPanel"/);
  assert.match(install, /id="accountForm"/);
  assert.match(install, /id="googleLogin"/);
  assert.match(read('games-app/public/index.html'), /id="googleLogin"/);
  assert.match(install, /\/api\/auth\/google/);
  assert.ok(install.indexOf('id="authPanel"') < install.indexOf('id="installPanel"'));
  assert.equal(install.includes('\\\\n  <div id="numberStep">'), false);
});

test('Telegram developer panel has start, stop, restart, and per-number controls', () => {
  assert.match(telegram, /wa:start/);
  assert.match(telegram, /wa:stop/);
  assert.match(telegram, /wa:restart/);
  assert.match(telegram, /wa:instance:\(start\|stop\|restart\)/);
});

test('code index presents Arabic category names and direct game shortcuts', () => {
  assert.match(sourceCode, /فهرس الأكواد/);
  assert.match(sourceCode, /' — \.كود ' \+ entry\.key/);
  assert.match(sourceCode, /key: 'يوغي'/);
  assert.match(sourceCode, /key: 'شطرنج'/);
});
