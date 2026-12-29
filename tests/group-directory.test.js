import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readGroupDirectory, formatGroupDirectory } from '../whatsapp-bot/commands/group/groupDirectory.js';

test('merges groups from linked numbers and keeps a group only once', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-groups-'));
  try {
    fs.writeFileSync(path.join(directory, '201000000001.json'), JSON.stringify({
      number: '201000000001',
      groups: [
        { id: 'group-a@g.us', name: 'SON Main', inviteUrl: 'https://chat.whatsapp.com/ABC123', updatedAt: 10 },
        { id: 'group-b@g.us', name: 'SON Anime', inviteUrl: '', updatedAt: 11 }
      ]
    }));
    fs.writeFileSync(path.join(directory, '201000000002.json'), JSON.stringify({
      number: '201000000002',
      groups: [
        { id: 'group-a@g.us', name: 'SON Main', inviteUrl: '', updatedAt: 20 },
        { id: 'group-c@g.us', name: 'SON Game', inviteUrl: 'https://chat.whatsapp.com/XYZ789', updatedAt: 21 }
      ]
    }));
    const groups = readGroupDirectory(directory);
    assert.equal(groups.length, 3);
    const main = groups.find(group => group.id === 'group-a@g.us');
    assert.deepEqual(main.numbers, ['201000000001', '201000000002']);
    assert.equal(main.inviteUrl, 'https://chat.whatsapp.com/ABC123');
    assert.match(formatGroupDirectory(groups), /SON Main/);
    assert.match(formatGroupDirectory(groups), /\+201000000001/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('ignores malformed snapshots and invalid group invite URLs', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'son-groups-'));
  try {
    fs.writeFileSync(path.join(directory, '201000000003.json'), '{invalid');
    fs.writeFileSync(path.join(directory, '201000000004.json'), JSON.stringify({
      number: '201000000004',
      groups: [{ id: 'valid@g.us', name: 'Valid Group', inviteUrl: 'javascript:alert(1)' }]
    }));
    const groups = readGroupDirectory(directory);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].inviteUrl, '');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
