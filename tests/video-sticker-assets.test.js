import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { createVideoStickerAsset } from '../whatsapp-bot/commands/media/media.js';

for (const format of ['mp4', 'webm']) {
  test(`video sticker encoder compresses ${format.toUpperCase()} to a valid WhatsApp-size WebP`, async t => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-video-test-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const ffmpeg = ffmpegPath && existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg';
    const sourcePath = path.join(directory, 'sample.' + format);
    const encoder = format === 'mp4' ? 'libx264' : 'libvpx';
    execFileSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=7',
      '-an', '-c:v', encoder, ...(format === 'mp4' ? ['-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-crf', '22'] : ['-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M']),
      sourcePath
    ], { timeout: 45_000 });
    const source = await fs.readFile(sourcePath);
    const sticker = await createVideoStickerAsset(source, directory);
    assert.ok(sticker.length > 1000 && sticker.length <= 500 * 1024);
    assert.equal(sticker.toString('ascii', 0, 4), 'RIFF');
    assert.equal(sticker.toString('ascii', 8, 12), 'WEBP');
    const metadata = await sharp(sticker).metadata();
    assert.equal(metadata.width, 512);
    assert.equal(metadata.height, 512);
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.pages > 1, true, 'the output should remain an animated WebP sticker');
  });
}
