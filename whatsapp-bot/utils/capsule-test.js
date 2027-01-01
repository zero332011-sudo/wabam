// تجربة أزرار بنفس تركيبة ButtonV2 (رأس على شكل كارت موقع). معزولة عن قائمة .اوامر.
import { generateWAMessageFromContent } from 'baileys';

export async function capsuleTestCommand(sock, jid, text, sections) {
  if (text !== '.قسم كبسولة') return false;
  const buttons = [
    { buttonId: 'son-capsule-menu', buttonText: { displayText: '☯ 『📜』 MENU 『📜』 ☯' }, type: 4,
      nativeFlowInfo: { name: 'single_select', paramsJson: JSON.stringify({ title: '📚 الأقسام', sections }) } },
    { buttonId: '.المطور', buttonText: { displayText: '☯ 『🔮』 DEV 『🔮』 ☯' }, type: 1 },
    { buttonId: '.البوت', buttonText: { displayText: '☯ 『🌖』 Info 『🌖』 ☯' }, type: 1 }
  ];
  // محرك RabbitXmd يوفر ButtonV2 جاهزًا، فنستخدمه إن كان هو الشغال.
  const ButtonV2 = sock.__sonMessageBuilder?.ButtonV2;
  if (ButtonV2) {
    const builder = new ButtonV2(sock).setTitle('SON BOT').setSubtitle('تجربة الكبسولة')
      .setBody('تجربة أزرار الكبسولة').setFooter('اختار من الأزرار تحت 🌖');
    for (const button of buttons) builder.addRawButton(button);
    await builder.send(jid);
    return true;
  }
  const message = generateWAMessageFromContent(jid, { buttonsMessage: {
    headerType: 6,
    locationMessage: { degreesLatitude: 0, degreesLongitude: 0, name: 'SON BOT', address: 'تجربة الكبسولة' },
    contentText: 'تجربة أزرار الكبسولة',
    footerText: 'اختار من الأزرار تحت 🌖',
    viewOnce: true,
    buttons
  } }, { userJid: sock.user?.id });
  await sock.relayMessage(jid, message.message, {
    messageId: message.key.id,
    additionalNodes: [{ tag: 'biz', attrs: {}, content: [{ tag: 'interactive', attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }] }] }]
  });
  return true;
}
