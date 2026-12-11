import 'dotenv/config';
import path from 'node:path';

const token = process.env.BOT_TOKEN?.trim();
const ownerId = Number(process.env.OWNER_TELEGRAM_ID);
if (!token) throw new Error('BOT_TOKEN is missing.');
if (!Number.isSafeInteger(ownerId) || ownerId <= 0) throw new Error('OWNER_TELEGRAM_ID is missing or invalid.');

export const config = {
  token,
  ownerId,
  dataDir: path.resolve(process.env.WABAM_DATA_DIR || './data'),
  whatsappOwnerNumber: String(process.env.WA_OWNER_NUMBER || '').replace(/\\D/g, ''),
  gamesAppUrl: String(process.env.GAMES_APP_URL || '').trim().replace(/\\/+$/, '')
};
