// تجارب أزرار الأقسام. زر MENU يفتح قائمة اختيار (single_select) وليس اختصارًا.
const MENU_TITLE = '☯ 『📜』 MENU 『📜』 ☯';
const DEV = ['☯ 『🔮』 DEV 『🔮』 ☯', '.المطور'];
const INFO = ['☯ 『🌖』 Info 『🌖』 ☯', '.البوت'];
const TESTS = { '.قسم كبسولة 1': [], '.قسم كبسولة 2': [INFO], '.قسم كبسولة 3': [DEV, INFO] };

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

export async function capsuleTestCommand(sock, jid, text, sections = [], quoted) {
  const command = String(text || '').trim();
  if (command === '.قسم فحص') {
    const target = quoted?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    await sock.sendMessage(jid, { text: target ? describeMessage(target) : 'رد على رسالة أزرار البوت التاني واكتب: .قسم فحص' }, { quoted });
    return true;
  }

  const list = { name: 'single_select', paramsJson: JSON.stringify({ title: MENU_TITLE, sections }) };

  // الاختبار 4: ButtonV2 من محرك RabbitXmd (يظهر على واتساب ويب، والموبايل قد يرفضه).
  if (command === '.قسم كبسولة 4') {
    const ButtonV2 = sock.__sonMessageBuilder?.ButtonV2;
    if (!ButtonV2) {
      await sock.sendMessage(jid, { text: '⚠️ محرك RabbitXmd مش شغال على الرقم ده. حوّله من زر «محرك واتساب» في تيليجرام.' }, { quoted });
      return true;
    }
    const builder = new ButtonV2(sock).setTitle('SON BOT').setSubtitle('اختبار 4')
      .setBody('تجربة أزرار الكبسولة رقم 4').setFooter('اختار من الأزرار تحت 🌖')
      .addRawButton({ buttonId: 'son-menu', buttonText: { displayText: MENU_TITLE }, type: 4, nativeFlowInfo: list });
    for (const [title, id] of [DEV, INFO]) builder.addButton(title, id);
    await builder.send(jid);
    return true;
  }

  const extra = TESTS[command];
  if (!extra) return false;
  const buttons = [
    { name: 'single_select', buttonParamsJson: list.paramsJson },
    ...extra.map(([title, id]) => ({ name: 'quick_reply', buttonParamsJson: JSON.stringify({ display_text: title, id }) }))
  ];
  await sock.sendMessage(jid, {
    interactive: { body: '✨ SON BOT — تجربة ' + command.slice(-1), footer: 'اختار من الأزرار تحت 🌖', nativeFlow: { buttons } }
  }, { quoted });
  return true;
}
