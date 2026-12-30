const displayName = node => String(node?.name || node?.title || '').trim();
const libraryKey = value => String(value || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670]/gu, '').replace(/ـ/gu, '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('ar');

export function normalizeSharedAnimeLibrary(value) {
  const library = value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value) : {};
  if (!Array.isArray(library.sections)) {
    if (library.sections && typeof library.sections === 'object') {
      library.sections = Object.entries(library.sections).map(([name, section]) => ({ name, ...(section && typeof section === 'object' ? section : {}) }));
    } else {
      const legacy = Object.entries(library).filter(([, anime]) => anime && typeof anime === 'object' && !Array.isArray(anime) && ('sections' in anime || 'episodes' in anime || 'image' in anime || 'imageUrl' in anime));
      library.sections = legacy.length
        ? [{ name: 'الأنميات السابقة', description: 'محتوى محفوظ قبل تنظيم الأقسام الرئيسية.', animes: legacy.map(([name, anime]) => ({ name, ...anime })) }]
        : [];
    }
  }
  const normalizeAnimeSections = nodes => {
    const list = Array.isArray(nodes) ? nodes : nodes && typeof nodes === 'object'
      ? Object.entries(nodes).map(([name, item]) => Array.isArray(item) ? { name, episodes: item } : { name, ...(item || {}) })
      : [];
    return list.map(node => ({
      ...node,
      episodes: Array.isArray(node.episodes) ? node.episodes : [],
      children: normalizeAnimeSections(node.children || node.sections)
    }));
  };
  const normalizeCategories = nodes => (Array.isArray(nodes) ? nodes : []).map(node => ({
    ...node,
    animes: (node.animes || node.items || []).map(anime => ({
      ...anime,
      episodes: Array.isArray(anime.episodes) ? anime.episodes : [],
      sections: normalizeAnimeSections(anime.sections)
    })),
    children: normalizeCategories(node.children || node.sections)
  }));
  library.sections = normalizeCategories(library.sections);
  return library;
}

function walkAnime(library, callback) {
  const visitCategories = categories => {
    for (const category of categories || []) {
      for (const anime of category.animes || []) callback(anime, category);
      visitCategories(category.children || []);
    }
  };
  visitCategories(library.sections || []);
}

export function projectSharedAnimeLibrary(value) {
  const library = normalizeSharedAnimeLibrary(value);
  const projected = {};
  const visitCategories = (categories, parentPath = []) => {
    for (const category of categories || []) {
      const categoryName = displayName(category) || 'قسم';
      const categoryPath = [...parentPath, categoryName];
      for (const anime of category.animes || []) {
        const name = displayName(anime);
        if (!name) continue;
        const existingName = Object.keys(projected).find(candidate => libraryKey(candidate) === libraryKey(name)) || name;
        const item = projected[existingName] ||= { sections: {}, imageUrl: String(anime.imageUrl || anime.image?.url || ''), createdAt: Number(anime.createdAt || 0) };
        const directKey = categoryPath.join(' / ');
        if (anime.episodes?.length) {
          const existingSection = Object.keys(item.sections).find(candidate => libraryKey(candidate) === libraryKey(directKey)) || directKey;
          item.sections[existingSection] ||= { episodes: [], imageUrl: item.imageUrl };
          const seen = new Set(item.sections[existingSection].episodes.map(episode => libraryKey(episode?.number ?? episode?.id ?? JSON.stringify(episode))));
          for (const episode of anime.episodes) {
            const episodeKey = libraryKey(episode?.number ?? episode?.id ?? JSON.stringify(episode));
            if (!seen.has(episodeKey)) { item.sections[existingSection].episodes.push(episode); seen.add(episodeKey); }
          }
        }
        const visitAnimeSections = (nodes, names = []) => {
          for (const section of nodes || []) {
            const sectionName = displayName(section) || 'قسم';
            const nextNames = [...names, sectionName];
            const key = [...categoryPath, name, ...nextNames].join(' / ');
            const existingSection = Object.keys(item.sections).find(candidate => libraryKey(candidate) === libraryKey(key)) || key;
            item.sections[existingSection] ||= { episodes: [], imageUrl: item.imageUrl };
            const seen = new Set(item.sections[existingSection].episodes.map(episode => libraryKey(episode?.number ?? episode?.id ?? JSON.stringify(episode))));
            for (const episode of section.episodes || []) {
              const episodeKey = libraryKey(episode?.number ?? episode?.id ?? JSON.stringify(episode));
              if (!seen.has(episodeKey)) { item.sections[existingSection].episodes.push(episode); seen.add(episodeKey); }
            }
            visitAnimeSections(section.children || [], nextNames);
          }
        };
        visitAnimeSections(anime.sections || []);
      }
      visitCategories(category.children || [], categoryPath);
    }
  };
  visitCategories(library.sections);
  return projected;
}

export function addSharedAnime(value, name, categoryName = 'أنميات واتساب') {
  const library = normalizeSharedAnimeLibrary(value);
  const animeName = String(name || '').trim().slice(0, 100);
  if (animeName.length < 2) return { ok: false, error: 'اكتب اسم أنمي من حرفين على الأقل.' };
  let exists = false;
  walkAnime(library, anime => { if (displayName(anime).toLocaleLowerCase('ar') === animeName.toLocaleLowerCase('ar')) exists = true; });
  if (exists) return { ok: false, error: 'يوجد أنمي بهذا الاسم بالفعل في المكتبة المشتركة.' };
  let category = library.sections.find(item => displayName(item).toLocaleLowerCase('ar') === categoryName.toLocaleLowerCase('ar'));
  if (!category) {
    category = { name: categoryName, description: 'أنميات أُضيفت من واتساب.', animes: [], children: [] };
    library.sections.push(category);
  }
  category.animes.push({ name: animeName, description: '', imageUrl: '', createdAt: Date.now(), episodes: [], sections: [] });
  return { ok: true, library, anime: category.animes.at(-1) };
}

export function addSharedAnimeSection(value, animeName, sectionName) {
  const library = normalizeSharedAnimeLibrary(value);
  const name = String(animeName || '').trim();
  const title = String(sectionName || '').trim().slice(0, 60);
  if (!name || title.length < 2) return { ok: false, error: 'اكتب اسم الأنمي واسم القسم.' };
  const matches = [];
  walkAnime(library, anime => { if (displayName(anime).toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar')) matches.push(anime); });
  if (!matches.length) return { ok: false, error: 'الأنمي غير موجود في المكتبة المشتركة.' };
  if (matches.length > 1) return { ok: false, error: 'اسم الأنمي مكرر؛ عدّل الأسماء من لوحة الموقع أولًا.' };
  const anime = matches[0];
  anime.sections ||= [];
  if (anime.sections.some(section => displayName(section).toLocaleLowerCase('ar') === title.toLocaleLowerCase('ar'))) return { ok: false, error: 'القسم موجود بالفعل داخل الأنمي.' };
  anime.sections.push({ name: title, description: '', episodes: [], children: [] });
  return { ok: true, library };
}

export function addSharedAnimeEpisode(value, animeName, sectionPath, episodeNumber, url, options = {}) {
  const library = normalizeSharedAnimeLibrary(value);
  const name = String(animeName || '').trim();
  const targetPath = String(sectionPath || '').trim().replace(/\s*\/\s*/g, ' / ');
  const number = String(episodeNumber || '').trim().slice(0, 12);
  let parsed;
  try { parsed = new URL(String(url || '').trim()); } catch {}
  if (!name || !targetPath || !number || !parsed || !['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'الصيغة: .اضافه حلقه اسم الأنمي|القسم كما يظهر بالقائمة|رقم الحلقة|رابط مباشر (http/https).' };
  }
  const matches = [];
  walkAnime(library, anime => { if (displayName(anime).toLocaleLowerCase('ar') === name.toLocaleLowerCase('ar')) matches.push(anime); });
  if (matches.length !== 1) return { ok: false, error: matches.length ? 'اسم الأنمي مكرر؛ أزل التكرار من لوحة الموقع أولًا.' : 'الأنمي غير موجود في المكتبة المشتركة.' };
  const anime = matches[0];
  let targets = [];
  const visit = (nodes, parentNames = []) => {
    for (const section of nodes || []) {
      const sectionName = displayName(section) || 'قسم';
      const names = [...parentNames, sectionName];
      targets.push({ key: names.join(' / '), node: section });
      visit(section.children || [], names);
    }
  };
  visit(anime.sections || []);
  const categoryEntries = [];
  const findCategory = (categories, parents = []) => {
    for (const category of categories || []) {
      const names = [...parents, displayName(category) || 'قسم'];
      if ((category.animes || []).includes(anime)) categoryEntries.push({ category, key: names.join(' / ') });
      findCategory(category.children || [], names);
    }
  };
  findCategory(library.sections);
  const possible = categoryEntries.flatMap(category => [
    { key: category.key, node: anime, legacy: true },
    ...targets.map(item => ({ key: [category.key, name, item.key].filter(Boolean).join(' / '), node: item.node, legacy: false }))
  ]);
  const exact = possible.filter(item => item.key === targetPath || `${name} / ${item.key}` === targetPath);
  if (exact.length !== 1) return { ok: false, error: 'القسم غير موجود أو الاسم غير فريد. انسخ اسم القسم كاملًا من قائمة .انمي.' };
  const target = exact[0].node;
  target.episodes ||= [];
  const title = String(options.title || '').trim().slice(0, 160);
  const thumbnailUrl = String(options.thumbnailUrl || '').trim();
  if (thumbnailUrl) { let image; try { image = new URL(thumbnailUrl); } catch {} if (!image || !['http:', 'https:'].includes(image.protocol)) return { ok: false, error: 'رابط صورة الحلقة غير صالح.' }; }
  const episode = { number, title, thumbnailUrl, languages: { original: { url: parsed.href, qualities: {} } }, addedAt: new Date().toISOString() };
  const index = target.episodes.findIndex(item => String(item.number) === number);
  if (index >= 0) target.episodes[index] = episode; else target.episodes.push(episode);
  target.episodes.sort((a, b) => Number(a.number) - Number(b.number));
  return { ok: true, library, episode };
}
