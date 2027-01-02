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

// يلخص نوع رسالة تم الرد عليها وأنواع أزرارها، دون نسخ نصها.
function describeMessage(message) {
  let inner = message || {};
  const wrappers = [];
  for (let found = true; found;) {
    found = false;
    for (const key of ['ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'documentWithCaptionMessage']) {
      if (inner[key]?.message) { wrappers.push(key); inner = inner[key].message; found = true; }
    }
  }
  const types = Object.keys(inner).filter(key => key !== 'messageContextInfo');
  const interactive = inner.interactiveMessage;
  const legacy = inner.buttonsMessage;
  const template = inner.templateMessage?.hydratedTemplate || inner.templateMessage?.hydratedFourRowTemplate;
  const lines = ['🔎 تركيبة الرسالة', 'الغلاف: ' + (wrappers.join(' > ') || 'بدون'), 'النوع: ' + (types.join(', ') || 'غير معروف')];
  if (interactive) {
    lines.push('الرأس: ' + (Object.keys(interactive.header || {}).join(', ') || 'بدون'));
    lines.push('أزرار nativeFlow: ' + ((interactive.nativeFlowMessage?.buttons || []).map(b => b.name).join(', ') || 'لا يوجد'));
    lines.push('messageParams: ' + Object.keys(safeJson(interactive.nativeFlowMessage?.messageParamsJson)).join(', '));
    if (interactive.carouselMessage) lines.push('كاروسيل: نعم');
  }
  if (legacy) {
    lines.push('headerType: ' + legacy.headerType);
    lines.push('أنواع الأزرار: ' + (legacy.buttons || []).map(b => b.nativeFlowInfo?.name || b.type).join(', '));
  }
  if (template) lines.push('أزرار القالب: ' + (template.hydratedButtons || []).map(b => Object.keys(b).filter(k => k !== 'index').join('+')).join(', '));
  return lines.join('\n');
}

function safeJson(value) {
  try { return JSON.parse(value || '{}') || {}; } catch { return {}; }
}

export async function capsuleTestCommand(sock, jid, text, _sections, quoted) {
  if (String(text || '').trim() === '.قسم فحص') {
    const target = quoted?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    await sock.sendMessage(jid, { text: target ? describeMessage(target) : 'رد على رسالة أزرار البوت التاني واكتب: .قسم فحص' }, { quoted });
    return true;
  }

  // الاختبار 4: ButtonV2 من محرك RabbitXmd نفسه (يحتاج تحويل المحرك).
  if (String(text || '').trim() === '.قسم كبسولة 4') {
    const ButtonV2 = sock.__sonMessageBuilder?.ButtonV2;
    if (!ButtonV2) {
      await sock.sendMessage(jid, { text: '⚠️ محرك RabbitXmd مش شغال على الرقم ده. حوّله من زر «محرك واتساب» في تيليجرام.' }, { quoted });
      return true;
    }
    await new ButtonV2(sock).setTitle('SON BOT').setSubtitle('اختبار 4').setBody('تجربة أزرار الكبسولة رقم 4')
      .setFooter('اختار من الأزرار تحت 🌖').addButton('☯ MENU ☯', '.اقسام').addButton('☯ DEV ☯', '.المطور')
      .addButton('☯ Info ☯', '.البوت').send(jid);
    return true;
  }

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
      ].join('\n'),
      footer: 'اختبار عرض الهاتف',
      nativeFlow: { buttons }
    }
  }, { quoted });

  return true;
}
