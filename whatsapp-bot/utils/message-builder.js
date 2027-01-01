import { sendButtons } from 'baileys-buttons';

/**
 * Send the SON top-level menu through the modern native-flow quick-reply path.
 * RabbitXmd exposes MessageBuilder directly; the upstream Baileys engine uses
 * the already-installed baileys-buttons adapter with the same reply IDs.
 */
export async function sendSonQuickReplies(sock, jid, { body, footer, buttons, quoted } = {}) {
  const normalized = (Array.isArray(buttons) ? buttons : []).map(button => ({
    id: String(button?.id || ''),
    displayText: String(button?.displayText || '').trim()
  })).filter(button => button.id && button.displayText);

  if (!normalized.length || normalized.length > 3) {
    throw new Error('قائمة الأزرار السريعة يجب أن تحتوي على زر واحد إلى ثلاثة أزرار.');
  }

  const send = async () => {
    const Button = sock.__sonMessageBuilder?.Button;
    if (typeof Button === 'function') {
      const builder = new Button(sock).setBody(String(body || ''));
      if (footer && typeof builder.setFooter === 'function') builder.setFooter(String(footer));
      for (const button of normalized) builder.addReply(button.displayText, button.id);
      return builder.send(jid);
    }

    return sendButtons(sock, jid, {
      text: String(body || ''),
      ...(footer ? { footer: String(footer) } : {}),
      buttons: normalized,
      quoted,
      ai: false
    });
  };

  // Keep native-flow sends inside the same per-socket rate-limit queue as text.
  const queue = sock.__sonQueueNativeFlow;
  return typeof queue === 'function' && queue.isSONQueue === true
    ? queue(send)
    : send();
}
