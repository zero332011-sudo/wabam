import { sendSonQuickReplies } from './message-builder.js';

// Mobile compatibility test: reuse the same quick-reply builder used by the
// main SON menu instead of legacy buttonsMessage wrappers that clients reject.
const TESTS = {
  '.قسم كبسولة 1': [
    { displayText: '📚 جميع الأقسام', id: '.اقسام' }
  ],
  '.قسم كبسولة 2': [
    { displayText: '📚 جميع الأقسام', id: '.اقسام' },
    { displayText: 'ℹ️ معلومات البوت', id: '.البوت' }
  ],
  '.قسم كبسولة 3': [
    { displayText: '📚 جميع الأقسام', id: '.اقسام' },
    { displayText: '⚙️ المطور', id: '.المطور' },
    { displayText: 'ℹ️ معلومات البوت', id: '.البوت' }
  ]
};

export async function capsuleTestCommand(sock, jid, text, _sections, quoted) {
  const buttons = TESTS[String(text || '').trim()];
  if (!buttons) return false;

  await sendSonQuickReplies(sock, jid, {
    body: [
      '✨ SON BOT — اختبار كبسولات الهاتف',
      'عدد الأزرار: ' + buttons.length,
      'اضغط على أي كبسولة لاختبار تنفيذ الأمر.'
    ].join('\\n'),
    footer: 'اختبار عرض الهاتف',
    buttons,
    quoted
  });
  return true;
}
