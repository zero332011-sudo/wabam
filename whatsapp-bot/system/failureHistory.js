// Process-local failure history; never expose message contents or credentials.
export const recentFailures = new Map();
export function recordFailure(error, command) {
  const name = String(error?.name || 'Error').replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40);
  const code = String(error?.code || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const cmd = /^\.[\p{L}\p{N}_-]{1,40}$/u.test(command || '') ? command : 'غير محدد';
  const key = JSON.stringify([cmd, name, code]);
  const previous = recentFailures.get(key);
  recentFailures.set(key, { at: new Date().toISOString(), cmd, name, code, count: (previous?.count || 0) + 1 });
}
