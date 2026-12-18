import test from 'node:test';
import assert from 'node:assert/strict';
import { getTelegramAnimeEntries } from '../src/anime-library.js';

test('Telegram anime entries flatten anime-internal and nested sections with full labels', () => {
  const library = {
    sections: [{
      name: 'أنميات الخيال',
      animes: [{
        name: 'رحلة الأبطال',
        image: { fileId: 'cover-1' },
        episodes: [{ number: '0' }],
        sections: [{
          name: 'الموسم الأول',
          episodes: [{ number: '1' }],
          children: [{ name: 'الجزء الثاني', episodes: [{ number: '2' }] }]
        }]
      }]
    }]
  };

  const [animeName, anime] = getTelegramAnimeEntries(library)[0];
  assert.equal(animeName, 'رحلة الأبطال');
  assert.deepEqual(anime.image, { fileId: 'cover-1' });
  assert.deepEqual(anime.sections['أنميات الخيال / رحلة الأبطال / الموسم الأول'].episodes, [{ number: '1' }]);
  assert.deepEqual(anime.sections['أنميات الخيال / رحلة الأبطال / الموسم الأول / الجزء الثاني'].episodes, [{ number: '2' }]);
  assert.equal(anime.sections['أنميات الخيال / رحلة الأبطال / الموسم الأول'].image, null);
});

test('legacy flat anime libraries remain mapped without dropping entries', () => {
  const legacy = { 'أنمي قديم': { sections: { 'موسم قديم': [{ number: '1', url: 'https://media.example/1.mp4' }] } } };
  assert.deepEqual(getTelegramAnimeEntries(legacy), Object.entries(legacy));
});
