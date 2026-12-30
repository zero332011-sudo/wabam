function asAnimeSections(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).map(([name, section]) => Array.isArray(section)
    ? { name, episodes: section, children: [] }
    : { name, ...(section || {}), children: section?.children || section?.sections || [] });
}

function sectionEpisodes(section) {
  if (Array.isArray(section)) return section;
  return Array.isArray(section?.episodes) ? section.episodes : [];
}

function key(value) {
  return String(value || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670]/gu, '').replace(/ـ/gu, '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('ar');
}

function mergeEpisodes(target, incoming) {
  const seen = new Set(target.map(item => key(item?.number ?? item?.id ?? JSON.stringify(item))));
  for (const episode of incoming) {
    const episodeKey = key(episode?.number ?? episode?.id ?? JSON.stringify(episode));
    if (!seen.has(episodeKey)) { target.push(episode); seen.add(episodeKey); }
  }
}

export function getTelegramAnimeEntries(library) {
  if (!Array.isArray(library?.sections)) return Object.entries(library || {});

  const normalized = {};
  const visitCategories = (categories, parents = []) => {
    for (const category of categories || []) {
      const categoryName = String(category?.name || category?.title || 'قسم');
      const categoryPath = [...parents, categoryName];
      const categoryLabel = categoryPath.join(' / ');

      for (const anime of category?.animes || category?.items || []) {
        const name = String(anime?.name || anime?.title || '').trim();
        if (!name) continue;
        const image = anime.image?.fileId ? anime.image : (anime.imageUrl ? { url: anime.imageUrl } : anime.image?.url ? anime.image : null);
        const animeKey = key(name);
        const existingName = Object.keys(normalized).find(candidate => key(candidate) === animeKey) || name;
        normalized[existingName] ||= { sections: {}, image };
        normalized[existingName].image ||= image;

        const ownSections = asAnimeSections(anime.sections);
        if (!ownSections.length || sectionEpisodes(anime).length) {
          const sectionKey = key(categoryLabel);
          const existingSection = Object.keys(normalized[existingName].sections).find(candidate => key(candidate) === sectionKey) || categoryLabel;
          normalized[existingName].sections[existingSection] ||= {
            episodes: [],
            image: anime.sectionImage?.fileId ? anime.sectionImage : null
          };
          mergeEpisodes(normalized[existingName].sections[existingSection].episodes, sectionEpisodes(anime));
        }

        const visitAnimeSections = (sections, path = []) => {
          for (const section of sections || []) {
            const sectionName = String(section?.name || section?.title || 'قسم');
            const nextPath = [...path, sectionName];
            const label = [...categoryPath, name, ...nextPath].join(' / ');
            const sectionKey = key(label);
            const existingSection = Object.keys(normalized[existingName].sections).find(candidate => key(candidate) === sectionKey) || label;
            normalized[existingName].sections[existingSection] ||= {
              episodes: [],
              image: section?.image?.fileId ? section.image : (section?.imageUrl ? { url: section.imageUrl } : null)
            };
            mergeEpisodes(normalized[existingName].sections[existingSection].episodes, sectionEpisodes(section));
            visitAnimeSections(asAnimeSections(section?.children || section?.sections), nextPath);
          }
        };
        visitAnimeSections(ownSections);
      }

      visitCategories(category?.children || category?.sections || [], categoryPath);
    }
  };

  visitCategories(library.sections);
  return Object.entries(normalized);
}
