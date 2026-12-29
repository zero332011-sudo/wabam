const recentByGroup = new Map();
const LIMIT = 100;

export function trackBotMessages(sock) {
  if (sock.__wabamMessageTracking) return;
  sock.__wabamMessageTracking = true;
  const original = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    const result = await original(jid, content, options);
    if (String(jid).endsWith('@g.us') && !content?.delete && result?.key?.id) {
      const list = recentByGroup.get(jid) || [];
      list.push(result.key);
      while (list.length > LIMIT) list.shift();
      recentByGroup.set(jid, list);
    }
    return result;
  };
}

export async function cleanTrackedMessages(sock, jid, amount = 10) {
  const list = recentByGroup.get(jid) || [];
  const selected = list.splice(Math.max(0, list.length - amount));
  let deleted = 0;
  for (const key of selected.reverse()) {
    try {
      await sock.sendMessage(jid, { delete: key });
      deleted++;
    } catch (error) {
      console.error('تعذر حذف رسالة WABAM:', error?.message || error);
    }
  }
  recentByGroup.set(jid, list);
  return deleted;
}
