// تجارب أزرار الكبسولة: ثلاثة أغلفة مختلفة لنفس الرسالة لمعرفة أيها يقبله واتساب.
import { generateWAMessageFromContent } from 'baileys';

const WRAPPERS = {
  '.قسم كبسولة 1': buttonsMessage => ({ buttonsMessage }),
  '.قسم كبسولة 2': buttonsMessage => ({ documentWithCaptionMessage: { message: { buttonsMessage } } }),
  '.قسم كبسولة 3': buttonsMessage => ({ viewOnceMessage: { message: { buttonsMessage } } })
};

export async function capsuleTestCommand(sock, jid, text, sections) {
  const wrap = WRAPPERS[text];
  if (!wrap) return false;
  const buttons = [
    { buttonId: 'son-capsule-menu', buttonText: { displayText: '☯ 『📜』 MENU 『📜』 ☯' }, type: 4,
      nativeFlowInfo: { name: 'single_select', paramsJson: JSON.stringify({ title: '📚 الأقسام', sections }) } },
    { buttonId: '.المطور', buttonText: { displayText: '☯ 『🔮』 DEV 『🔮』 ☯' }, type: 1 },
    { buttonId: '.البوت', buttonText: { displayText: '☯ 『🌖』 Info 『🌖』 ☯' }, type: 1 }
  ];
  const message = generateWAMessageFromContent(jid, wrap({
    headerType: 6,
    locationMessage: { degreesLatitude: 0, degreesLongitude: 0, name: 'SON BOT', address: 'تجربة ' + text.slice(-1) },
    contentText: 'تجربة أزرار الكبسولة رقم ' + text.slice(-1),
    footerText: 'اختار من الأزرار تحت 🌖',
    buttons
  }), { userJid: sock.user?.id });
  await sock.relayMessage(jid, message.message, {
    messageId: message.key.id,
    additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }]
  });
  return true;
}
