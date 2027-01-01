// Phone-focused capsule test using the exact nativeFlow quick_reply shape
// already used by the SON menu in commands/main/general.js.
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
  const selected = TESTS[String(text || '').trim()];
  if (!selected) return false;

  const buttons = selected.map(button => ({
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({
      display_text: button.displayText,
      id: button.id
    })
  }));

  await sock.sendMessage(jid, {
    interactive: {
      body: [
        '✨ SON BOT — اختبار كبسولات الهاتف',
        'عدد الأزرار: ' + selected.length,
        'اضغط على أي كبسولة لاختبار تنفيذ الأمر.'
      ].join('\\n'),
      footer: 'اختبار عرض الهاتف',
      nativeFlow: { buttons }
    }
  }, { quoted });

  return true;
}
