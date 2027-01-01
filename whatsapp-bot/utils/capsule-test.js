// Three phone-display tests based on the nativeFlow structures in /general.js.
// Test 1: category single_select only.
// Test 2: quick_reply capsules only.
// Test 3: the mixed SON hub (single_select + quick_reply).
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

function quickReply(displayText, id) {
  return {
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: displayText, id })
  };
}

function singleSelect(title, sections) {
  return {
    name: 'single_select',
    buttonParamsJson: JSON.stringify({ title, sections })
  };
}

export async function capsuleTestCommand(sock, jid, text, sections = [], quoted, access = {}) {
  const command = String(text || '').trim();

  if (command === '.قسم فحص') {
    const target = quoted?.message?.extendedTextMessage?.contextInfo?.quotedMessage;
    await sock.sendMessage(jid, {
      text: target ? describeMessage(target) : 'رد على رسالة أزرار البوت التاني واكتب: .قسم فحص'
    }, { quoted });
    return true;
  }

  let buttons;
  let body;

  if (command === '.قسم كبسولة 1') {
    // Same category picker structure as sendSonSections() in general.js.
    buttons = [singleSelect('❨ 📚 جميع الأقسام ❩', sections)];
    body = '🧪 الاختبار 1 — قائمة الأقسام\nزر قائمة واحد من نوع single_select.';
  } else if (command === '.قسم كبسولة 2') {
    // Quick replies only, matching the quick_reply buttons in sendSonHub().
    buttons = [
      quickReply('📚 جميع الأقسام', '.اقسام'),
      quickReply('ℹ️ معلومات البوت', '.البوت')
    ];
    body = '🧪 الاختبار 2 — كبسولات مباشرة\nزران من نوع quick_reply بدون قائمة اختيار.';
  } else if (command === '.قسم كبسولة 3') {
    // Exact mixed layout used by sendSonHub(): selector + quick replies.
    buttons = [singleSelect('❨ 📚 جميع الأقسام ❩', sections)];
    if (access.isDeveloper || access.isOwner) {
      buttons.push(quickReply('⚙️ المطور', '.المطور'));
    }
    buttons.push(quickReply('ℹ️ معلومات البوت', '.البوت'));
    body = '🧪 الاختبار 3 — التركيبة المختلطة\nقائمة single_select مع كبسولات quick_reply في نفس الرسالة.';
  } else {
    return false;
  }

  await sock.sendMessage(jid, {
    interactive: {
      body: '✨ SON BOT — اختبار شكل الأزرار\n' + body,
      footer: 'اختبر شكل الأزرار والضغط عليها',
      nativeFlow: { buttons }
    }
  }, { quoted });

  return true;
}
