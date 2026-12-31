import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/main/general.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/commands/developer/sonDeveloperCommands.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT developer section exposes implemented commands behind developer access',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-19');
  assert.ok(section);
  assert.equal(section.commands.length,31);
  assert.equal(new Set(section.commands).size,31);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.equal(section.developerOnly,true);
});

test('developer diagnostics and developer management use owner/developer authorization',()=>{
  assert.match(router,/sonDeveloperCommand\(sock, m, text\)/);
  assert.match(source,/isDeveloper\(sender\)/);
  assert.match(source,/isOwner\(sender\)/);
  assert.match(source,/catalogCommands=\[\.\.\.new Set\(SON_COMMAND_CATALOG\.flatMap/);
  assert.match(source,/catalogCommands\.filter/);
  assert.match(source,/الأوامر الموصولة داخل الكتالوج/);
  assert.match(source,/saveDB\(db\)/);
});


test('developer aliases route to the developer handler without stealing media display',()=>{
  assert.match(source,/\.اضافه مطور/);
  assert.doesNotMatch(source,/if\(command===['"]\.مطور['"]\|\|command===['"]\.عرض['"]\)/);
  assert.match(source,/if\(command===['"]\.مطور['"]\)/);
});

test('numeric rank threshold command is not consumed by developer add/remove handler',()=>{
  const missing=fs.readFileSync(new URL('../whatsapp-bot/commands/developer/sonMissingCommands.js',import.meta.url),'utf8');
  assert.match(missing,/command===['"]\.تغير الصلاحيات['"]\s*&&\s*\/\^\\d\+\$\//);
});
