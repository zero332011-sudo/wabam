import test from 'node:test';
import assert from 'node:assert/strict';
import { sendSonQuickReplies } from '../whatsapp-bot/utils/message-builder.js';

test('SON quick replies use RabbitXmd MessageBuilder and preserve reply IDs', async () => {
  const calls = [];
  class FakeButton {
    constructor(sock) { calls.push(['socket', sock]); }
    setBody(value) { calls.push(['body', value]); return this; }
    setFooter(value) { calls.push(['footer', value]); return this; }
    addReply(label, id) { calls.push(['reply', label, id]); return this; }
    async send(jid) { calls.push(['send', jid]); return { key: { id: 'test-message' } }; }
  }
  const sock = {
    __sonMessageBuilder: { Button: FakeButton },
    __sonQueueNativeFlow: async operation => { calls.push(['queued']); return operation(); }
  };
  const result = await sendSonQuickReplies(sock, '120000000000000000@g.us', {
    body: 'SON BOT',
    footer: 'SON',
    buttons: [
      { displayText: 'الأقسام', id: '.اقسام' },
      { displayText: 'المطور', id: '.المطور' },
      { displayText: 'البوت', id: '.البوت' }
    ]
  });
  assert.equal(result.key.id, 'test-message');
  assert.deepEqual(calls.filter(item => item[0] === 'reply'), [
    ['reply', 'الأقسام', '.اقسام'],
    ['reply', 'المطور', '.المطور'],
    ['reply', 'البوت', '.البوت']
  ]);
  assert.ok(calls.some(item => item[0] === 'queued'));
});

test('SON quick reply adapter rejects more than three buttons', async () => {
  await assert.rejects(
    sendSonQuickReplies({}, '120000000000000000@g.us', {
      body: 'test',
      buttons: [1, 2, 3, 4].map(index => ({ displayText: 'Button ' + index, id: 'id-' + index }))
    }),
    /زر واحد إلى ثلاثة/
  );
});
