const YUGIOH_COMMANDS = new Set(['يوغي', 'يوجي', 'يوغيأوه', 'yugioh', 'yu-gi-oh']);

/**
 * Keep Yu-Gi-Oh command matching isolated from the other game commands.
 * The sender remains in games.js so all games share the same WhatsApp delivery path.
 */
export function isYugiohCommand(commandToken, trimmedText) {
  const command = String(commandToken || '').trim().toLocaleLowerCase('ar');
  const text = String(trimmedText || '').replace(/^[.。]+/, '').trim();
  return YUGIOH_COMMANDS.has(command) || /^يوغي\s+أوه$/u.test(text);
}
