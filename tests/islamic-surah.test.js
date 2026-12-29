import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSurahAudioRequest, reciters, sendSurahAudio } from '../whatsapp-bot/commands/islamic/islamic.js';

test('surah request defaults to Mishary and accepts an optional named reciter', () => {
  const defaultRequest = parseSurahAudioRequest('الفاتحة');
  assert.equal(defaultRequest.surahName, 'الفاتحة');
  assert.equal(defaultRequest.reciter.name, 'مشاري العفاسي');

  const requested = parseSurahAudioRequest('البقرة ماهر المعيقلي');
  assert.equal(requested.surahName, 'البقرة');
  assert.equal(requested.reciter.name, 'ماهر المعيقلي');
  assert.equal(parseSurahAudioRequest('الفاتحة قارئ غير معروف').invalidReciter, true);
});

test('.سوره sends a reader-naming text reply and downloads the audio without exposing configuration', async t => {
  const sent = [];
  const mockAudio = Buffer.from('mock mp3 audio');
  const sock = { sendMessage: async (...args) => sent.push(args) };
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, 'https://cdn.islamic.network/quran/audio-surah/128/ar.abdurrahmaansudais/1.mp3');
    return new Response(mockAudio, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  });
  await sendSurahAudio(sock, 'chat@s.whatsapp.net', 'الفاتحة', null, reciters[1]);
  assert.equal(sent.length, 2);
  assert.match(sent[0][1].text, /سورة الفاتحة بصوت الشيخ عبدالرحمن السديس/);
  assert.deepEqual(sent[1][1].audio, mockAudio);
  assert.equal(sent[1][1].fileName, 'Surah-1.mp3');
  assert.doesNotMatch(JSON.stringify(sent), /API_KEY|TOKEN|PASSWORD/);
});
