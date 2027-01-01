import { config } from './config.js';
import '../games-app/server.js';
import { bot } from './bot.js';
import { restoreWhatsApp } from './process-manager.js';

process.on('uncaughtExceptionMonitor', (error, origin) => {
  console.error('[WABAM FATAL] Uncaught exception (' + origin + '):', error?.stack || error);
});

process.on('unhandledRejection', reason => {
  console.error('[WABAM FATAL] Unhandled promise rejection:', reason?.stack || reason);
  process.exit(1);
});

console.log('[WABAM STARTUP] Main entry loaded.');
console.log('[WABAM STARTUP] Telegram configuration validated.');

restoreWhatsApp(config)
  .then(count => console.log('[WABAM STARTUP] WhatsApp linked numbers restored:', count))
  .catch(error => console.error('[WABAM STARTUP] WhatsApp restore failed:', error?.stack || error));

console.log('[WABAM STARTUP] Starting Telegram polling...');
bot.start({
  allowed_updates: ['message', 'callback_query', 'my_chat_member', 'channel_post'],
  onStart: info => console.log('[WABAM STARTUP] Telegram bot started as @' + info.username)
}).catch(error => {
  console.error('[WABAM FATAL] Telegram polling failed:', error?.stack || error);
  process.exit(1);
});

process.once('SIGINT', () => {
  console.log('[WABAM SHUTDOWN] Received SIGINT.');
  bot.stop();
});
process.once('SIGTERM', () => {
  console.log('[WABAM SHUTDOWN] Received SIGTERM.');
  bot.stop();
});
