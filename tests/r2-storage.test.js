import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadImageToR2 } from '../games-app/r2-storage.js';

test('R2 image upload fails clearly when storage credentials are not configured', async () => {
  const names = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    for (const name of names) delete process.env[name];
    await assert.rejects(
      uploadImageToR2({ headers: { 'content-type': 'image/png' } }),
      error => error.status === 503 && /Cloudflare R2/.test(error.message)
    );
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
