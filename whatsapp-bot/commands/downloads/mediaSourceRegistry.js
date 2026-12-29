// Curated download adapters informed by the SnapTube site's directory.
// The APK's site list is reference metadata, not proof that every site is live or downloadable.
export const SNAP_TUBE_REFERENCE_SITES = Object.freeze([
  Object.freeze({ title: "YouTube", url: "https://m.youtube.com" }),
  Object.freeze({ title: "Vimeo", url: "https://vimeo.com/" }),
  Object.freeze({ title: "FunnyMP4", url: "http://bit.ly/22uQgg6" }),
  Object.freeze({ title: "Instagram", url: "https://www.instagram.com/" }),
  Object.freeze({ title: "Wapking", url: "http://wapking.com" }),
  Object.freeze({ title: "Metacafe", url: "http://www.metacafe.com/" }),
  Object.freeze({ title: "Pagal Worlds", url: "http://bit.ly/2gGiWn6" }),
  Object.freeze({ title: "Freshmaza", url: "http://freshmaza.info" }),
  Object.freeze({ title: "Yum Video", url: "http://yumvideo.com" }),
  Object.freeze({ title: "Vuclip", url: "http://m.vuclip.com" }),
  Object.freeze({ title: "DailyTube", url: "http://dailytube.in" }),
  Object.freeze({ title: "LiveLeak", url: "http://liveleak.com" }),
  Object.freeze({ title: "Funny or Die", url: "http://funnyordie.com" }),
  Object.freeze({ title: "Youku", url: "http://www.youku.com" }),
  Object.freeze({ title: "VEVO", url: "http://www.vevo.com" }),
  Object.freeze({ title: "Metatube", url: "http://www.metatube.com" }),
  Object.freeze({ title: "Vine", url: "http://vine.com" }),
  Object.freeze({ title: "Dailymotion", url: "http://www.dailymotion.com/" }),
  Object.freeze({ title: "iQiyi", url: "http://www.iqiyi.com/" }),
  Object.freeze({ title: "Tudou", url: "http://www.tudou.com/" }),
  Object.freeze({ title: "Sapo", url: "http://videos.sapo.pt/" }),
  Object.freeze({ title: "Hotsouth", url: "http://hotsouth.net/" }),
  Object.freeze({ title: "Mirchifun", url: "http://mirchifun.com/" }),
  Object.freeze({ title: "ICC Cricket", url: "http://www.icc-cricket.com/" }),
  Object.freeze({ title: "Vid.me", url: "http://vid.me" }),
  Object.freeze({ title: "facebook", url: "https://m.facebook.com/" }),
  Object.freeze({ title: "ANIME FLV", url: "http://animeflv.net/" }),
  Object.freeze({ title: "Twitter", url: "http://mobile.twitter.com" }),
  Object.freeze({ title: "Odnoklassniki", url: "http://ok.ru/" }),
  Object.freeze({ title: "Mp4Mania", url: "http://mp4mania.com/" }),
  Object.freeze({ title: "Anghami", url: "https://play.anghami.com/explore" }),
  Object.freeze({ title: "Elanimeonline", url: "http://m.elanimeonline.com/" }),
  Object.freeze({ title: "Animalog", url: "http://animalog.com.br/" }),
  Object.freeze({ title: "AnimeQ", url: "http://www.animeq.com.br/" }),
  Object.freeze({ title: "Mthai", url: "http://video.mthai.com/" }),
  Object.freeze({ title: "Fresh Videoz", url: "https://goo.gl/Tc7cBM" }),
  Object.freeze({ title: "AnimeYT", url: "http://www.animeyt.tv/" }),
  Object.freeze({ title: "Bola", url: "http://www.bola.com/" }),
  Object.freeze({ title: "OK", url: "https://ok.ru/" }),
  Object.freeze({ title: "atozmp3", url: "http://www.atozmp3.co/" }),
  Object.freeze({ title: "Djpunjab", url: "http://djpunjab.com" }),
  Object.freeze({ title: "tubetamil", url: "http://www.tubetamil.com/" }),
  Object.freeze({ title: "filmywap", url: "http://www.filmywap.com" }),
  Object.freeze({ title: "videoming", url: "http://videoming.com" }),
  Object.freeze({ title: "Kupee", url: "https://kupee.page.link/NLtk" }),
  Object.freeze({ title: "Kill Virus", url: "https://virusraid.page.link/zXbp" }),
  Object.freeze({ title: "Descuento", url: "https://csasail.com/collections/beauty" }),
  Object.freeze({ title: "Twitter", url: "http://mobile.twitter.com" }),
]);

// Only sites with a known yt-dlp extractor are enabled here. Old links, redirect
// shorteners, streaming catalogs, and unverified domains remain reference-only.
export const SUPPORTED_MEDIA_SOURCE_HOSTS = Object.freeze({
  youtube: ['youtube.com', 'youtu.be'],
  tiktok: ['tiktok.com'],
  instagram: ['instagram.com', 'instagr.am'],
  facebook: ['facebook.com', 'fb.watch'],
  x: ['x.com', 'twitter.com', 't.co'],
  soundcloud: ['soundcloud.com', 'on.soundcloud.com'],
  spotify: ['spotify.com'],
  vimeo: ['vimeo.com'],
  dailymotion: ['dailymotion.com', 'dai.ly'],
  okru: ['ok.ru'],
  youku: ['youku.com'],
  iqiyi: ['iq.com', 'iqiyi.com'],
  sapo: ['sapo.pt']
});

export const MEDIA_SOURCE_LABELS = Object.freeze({
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  x: 'X',
  soundcloud: 'SoundCloud',
  spotify: 'Spotify',
  vimeo: 'Vimeo',
  dailymotion: 'Dailymotion',
  okru: 'OK.ru',
  youku: 'Youku',
  iqiyi: 'iQIYI',
  sapo: 'Sapo'
});

export function getMediaSourceName(platform) {
  return MEDIA_SOURCE_LABELS[platform] || String(platform || 'المصدر');
}

export function isSnapTubeReferenceSite(value) {
  try {
    const url = new URL(String(value || '').trim());
    return SNAP_TUBE_REFERENCE_SITES.some(site => {
      const host = new URL(site.url).hostname;
      return url.hostname === host || url.hostname.endsWith('.' + host);
    });
  } catch {
    return false;
  }
}
