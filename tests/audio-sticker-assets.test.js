import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import ffmpegPath from 'ffmpeg-static';
import sharp from 'sharp';
import { createAudioStickerAssets } from '../whatsapp-bot/commands/media/media.js';

test('audio sticker conversion produces a visible square WebP sticker and a separate OGG/Opus voice message', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-audio-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const ffmpeg = ffmpegPath && existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg';
  const wavPath = path.join(directory, 'tone.wav');
  execFileSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
    '-c:a', 'pcm_s16le', wavPath
  ], { timeout: 20_000 });
  const source = await fs.readFile(wavPath);
  const { sticker, audio } = await createAudioStickerAssets(source, directory);
  assert.ok(sticker.length > 1000 && sticker.length < 500 * 1024);
  assert.equal(sticker.toString('ascii', 0, 4), 'RIFF');
  assert.equal(sticker.toString('ascii', 8, 12), 'WEBP');
  const metadata = await sharp(sticker).metadata();
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.equal(audio.toString('ascii', 0, 4), 'OggS');
  assert.ok(audio.length > 1000);
});
