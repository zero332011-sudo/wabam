import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import ffmpegPath from 'ffmpeg-static';
import { extractBotAiPrompt } from '../whatsapp-bot/system/ai.js';
import { getGameMenuButtons } from '../whatsapp-bot/commands/games.js';
import {
  addSharedAnime,
  addSharedAnimeEpisode,
  addSharedAnimeSection,
  normalizeSharedAnimeLibrary,
  projectSharedAnimeLibrary
} from '../whatsapp-bot/system/sharedAnimeLibrary.js';
import { createAudioFromVideoAsset, parseStickerTimeRange } from '../whatsapp-bot/system/media.js';

test('AI replies only to an explicit bot prefix and extracts the prompt', () => {
  assert.equal(extractBotAiPrompt('بوت من الأب الروحي للأنمي؟'), 'من الأب الروحي للأنمي؟');
  assert.equal(extractBotAiPrompt('  بوت، اشرح لي  '), 'اشرح لي');
  assert.equal(extractBotAiPrompt('يا بوت اشرح لي'), '');
  assert.equal(extractBotAiPrompt('بوت'), '');
  assert.equal(extractBotAiPrompt('.بحث بوت شيء'), '');
});

test('video sticker time ranges accept seconds but enforce a valid maximum six-second segment', () => {
  assert.deepEqual(parseStickerTimeRange('.ملصق 10-16'), { start: 10, duration: 6 });
  assert.deepEqual(parseStickerTimeRange('.ملصق ٢.٥-٨.٥'), { start: 2.5, duration: 6 });
  assert.match(parseStickerTimeRange('.ملصق 10-17').error, /6 ثوانٍ/);
  assert.match(parseStickerTimeRange('.ملصق 8-3').error, /6 ثوانٍ/);
  assert.equal(parseStickerTimeRange('.ملصق'), null);
});

test('game menu buttons open supported website games and carry no WhatsApp command action', async () => {
  const buttons = getGameMenuButtons('https://games.example/');
  const routes = ['xo', 'chess', 'ludo', 'spy', 'guess', 'duel', 'yugioh'];
  assert.equal(buttons.length, routes.length);
  assert.deepEqual(buttons.map(button => new URL(button.url).searchParams.get('game')), routes);
  assert.ok(buttons.every(button => !('id' in button)), 'game menu buttons must be website links, not WhatsApp commands');
  const playPage = await fs.readFile(new URL('../games-app/public/play.html', import.meta.url), 'utf8');
  for (const route of routes) assert.match(playPage, new RegExp('(?:^|[,{\\s])' + route + ':\\{title'));
});

test('shared anime library normalizes legacy entries and projects WhatsApp additions for all clients', () => {
  const legacy = { 'رحلة الأبطال': { sections: { 'الموسم الأول': [{ number: '1', url: 'https://media.example/1.mp4' }] } } };
  let library = normalizeSharedAnimeLibrary(legacy);
  const added = addSharedAnime(library, 'أنمي جديد');
  assert.equal(added.ok, true);
  library = added.library;
  const section = addSharedAnimeSection(library, 'أنمي جديد', 'الموسم الأول');
  assert.equal(section.ok, true);
  library = section.library;
  const episode = addSharedAnimeEpisode(library, 'أنمي جديد', 'أنميات واتساب / أنمي جديد / الموسم الأول', '2', 'https://media.example/2.mp4');
  assert.equal(episode.ok, true);
  const projected = projectSharedAnimeLibrary(episode.library);
  assert.equal(projected['أنمي جديد'].sections['أنميات واتساب / أنمي جديد / الموسم الأول'].episodes[0].number, '2');
  assert.equal(projected['رحلة الأبطال'].sections['الأنميات السابقة / رحلة الأبطال / الموسم الأول'].episodes[0].number, '1');
  assert.equal(addSharedAnimeEpisode(episode.library, 'أنمي جديد', 'غير موجود', '3', 'https://media.example/3.mp4').ok, false);
});

test('video audio extraction creates a playable OGG/Opus file from the video audio stream', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wabam-video-audio-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const ffmpeg = ffmpegPath || 'ffmpeg';
  const videoPath = path.join(directory, 'fixture.mp4');
  execFileSync(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-shortest', '-c:v', 'mpeg4', '-c:a', 'aac', videoPath
  ], { timeout: 30_000 });
  const input = await fs.readFile(videoPath);
  const audio = await createAudioFromVideoAsset(input, directory);
  assert.equal(audio.toString('ascii', 0, 4), 'OggS');
  assert.ok(audio.length > 1000);
  const probe = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name', '-of', 'default=nw=1:nk=1', path.join(directory, 'extracted-audio.ogg')], { encoding: 'utf8' }).trim();
  assert.equal(probe, 'opus');
});
