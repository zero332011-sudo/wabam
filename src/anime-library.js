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
        normalized[name] ||= { sections: {}, image };
        normalized[name].image ||= image;

        const ownSections = asAnimeSections(anime.sections);
        if (!ownSections.length || sectionEpisodes(anime).length) {
          normalized[name].sections[categoryLabel] = {
            episodes: sectionEpisodes(anime),
            image: anime.sectionImage?.fileId ? anime.sectionImage : null
          };
        }

        const visitAnimeSections = (sections, path = []) => {
          for (const section of sections || []) {
            const sectionName = String(section?.name || section?.title || 'قسم');
            const nextPath = [...path, sectionName];
            const label = [...categoryPath, name, ...nextPath].join(' / ');
            normalized[name].sections[label] = {
              episodes: sectionEpisodes(section),
              image: section?.image?.fileId ? section.image : (section?.imageUrl ? { url: section.imageUrl } : null)
            };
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
