import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { isSearchAllowed } from '../ai/webSearchFallback.js';
import { youtubeCookieArgs } from './youtubeCookies.js';

const execFileAsync = promisify(execFile);
const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_RESULTS = 40;
const TILE_WIDTH = 144;
const TILE_HEIGHT = 81;
const COLUMNS = 5;

function resolveYtDlp() {
  if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;
  const bundled = path.resolve(moduleDirectory, '../../bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  return existsSync(bundled) ? bundled : 'yt-dlp';
}

export function buildYouTubeSearchQuery(query, limit = MAX_RESULTS) {
  const text = String(query || '').trim().replace(/\s+/g, ' ');
  const count = Math.max(1, Math.min(MAX_RESULTS, Math.trunc(Number(limit) || MAX_RESULTS)));
  if (text.length < 2 || text.length > 120) throw new Error('YOUTUBE_SEARCH_QUERY_INVALID');
  if (!isSearchAllowed(text)) throw new Error('YOUTUBE_SEARCH_RESTRICTED');
  return 'ytsearch' + count + ':' + text;
}

export function normalizeYouTubeSearchItems(entries, limit = MAX_RESULTS) {
  if (!Array.isArray(entries)) return [];
  const output = [];
  const seen = new Set();
  for (const entry of entries) {
    const id = String(entry?.id || '').trim();
    if (!VIDEO_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const clean = value => String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
    const date = String(entry.upload_date || entry.release_date || '').trim();
    const uploadDate = /^\d{8}$/.test(date) ? date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8) : '';
    output.push({
      id,
      title: clean(entry.title) || 'فيديو YouTube',
      channel: clean(entry.channel || entry.uploader || entry.creator),
      duration: Number.isFinite(Number(entry.duration)) && Number(entry.duration) > 0
        ? Math.floor(Number(entry.duration)/60)+':'+String(Math.floor(Number(entry.duration)%60)).padStart(2,'0') : '',
      uploadDate,
      viewCount: Number.isFinite(Number(entry.view_count)) && Number(entry.view_count)>0 ? Math.floor(Number(entry.view_count)) : 0,
      url: 'https://www.youtube.com/watch?v='+id
    });
    if (output.length >= Math.max(1,Math.min(MAX_RESULTS,Math.trunc(Number(limit)||MAX_RESULTS)))) break;
  }
  return output;
}

export function parseYouTubeSearchOutput(value, limit = MAX_RESULTS) {
  let parsed;
  try { parsed = typeof value === 'string' ? JSON.parse(value) : value; }
  catch { throw new Error('YOUTUBE_SEARCH_INVALID_RESPONSE'); }
  return normalizeYouTubeSearchItems(parsed?.entries || parsed?.playlist?.entries || [], limit);
}

let anonymousYouTubeClientPromise;

async function getAnonymousYouTubeClient() {
  if (!anonymousYouTubeClientPromise) {
    anonymousYouTubeClientPromise = import('youtubei.js')
      .then(({ Innertube }) => Innertube.create({
        lang: 'ar',
        location: 'EG',
        retrieve_player: false,
        enable_session_cache: true
      }))
      .catch(error => {
        anonymousYouTubeClientPromise = null;
        throw error;
      });
  }
  return anonymousYouTubeClientPromise;
}

function parseCount(value) {
  const text = String(value?.toString?.() ?? value ?? '').trim().replace(/,/g, '');
  const match = text.match(/^([0-9]+(?:[.][0-9]+)?)[ ]*([KMB])?/i);
  if (!match) return 0;
  const multiplier = ({ K: 1e3, M: 1e6, B: 1e9 })[String(match[2] || '').toUpperCase()] || 1;
  return Math.floor(Number(match[1]) * multiplier);
}

function durationSeconds(video) {
  const seconds = Number(video?.duration?.seconds);
  if (Number.isFinite(seconds) && seconds > 0) return Math.floor(seconds);
  const value = String(video?.duration?.text || video?.duration || '').trim();
  const parts = value.split(':').map(Number);
  if (!parts.length || parts.some(part => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

async function searchWithGoogleDataApi(query, limit, apiKey, fetchImpl = fetch) {
  if (!apiKey) return [];
  const params = new URLSearchParams({
    key: apiKey,
    part: 'snippet',
    type: 'video',
    maxResults: String(Math.max(1, Math.min(50, limit))),
    q: query,
    regionCode: 'EG',
    safeSearch: 'strict',
    fields: 'items(id/videoId,snippet(title,channelTitle,publishedAt))'
  });
  const response = await fetchImpl('https://www.googleapis.com/youtube/v3/search?' + params.toString(), {
    method: 'GET',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) {
    const error = new Error('YOUTUBE_DATA_API_HTTP_' + response.status);
    error.status = response.status;
    throw error;
  }
  const payload = await response.json();
  if (payload?.error) {
    const error = new Error('YOUTUBE_DATA_API_REJECTED');
    error.status = Number(payload.error.code) || response.status;
    throw error;
  }
  const entries = (Array.isArray(payload?.items) ? payload.items : []).map(item => ({
    id: item?.id?.videoId,
    title: item?.snippet?.title,
    channel: item?.snippet?.channelTitle,
    upload_date: String(item?.snippet?.publishedAt || '').slice(0, 10).replace(/-/g, '')
  }));
  return normalizeYouTubeSearchItems(entries, limit);
}

async function searchWithYouTubeJs(query, limit, createClient = getAnonymousYouTubeClient) {
  const client = await createClient();
  let feed = await client.search(query, { type: 'video', sort_by: 'relevance' });
  const entries = [];
  for (let page = 0; page < 4 && entries.length < limit; page++) {
    const videos = Array.from(feed?.videos || []);
    for (const video of videos) {
      if (!video?.id) continue;
      entries.push({
        id: video.id,
        title: video.title?.toString?.() || video.title || '',
        channel: video.author?.name || video.author?.toString?.() || '',
        duration: durationSeconds(video),
        view_count: parseCount(video.view_count),
        upload_date: ''
      });
      if (entries.length >= limit) break;
    }
    if (entries.length >= limit || !feed?.has_continuation) break;
    feed = await feed.getContinuation();
  }
  return normalizeYouTubeSearchItems(entries, limit);
}

export async function searchYouTubeVideos(query, limit = MAX_RESULTS, options = {}) {
  const normalizedQuery = String(query || '').trim().replace(/\s+/g, ' ');
  buildYouTubeSearchQuery(normalizedQuery, limit);
  const count = Math.max(1, Math.min(MAX_RESULTS, Math.trunc(Number(limit) || MAX_RESULTS)));
  const apiKey = options.googleApiKey ?? process.env.YOUTUBE_API_KEY ?? '';
  const apiFetch = typeof options.googleApiFetch === 'function' ? options.googleApiFetch : fetch;

  // Official YouTube Data API v3 is the preferred search source when configured.
  if (apiKey) {
    try {
      const results = await searchWithGoogleDataApi(normalizedQuery, count, apiKey, apiFetch);
      if (results.length) return results;
    } catch (error) {
      console.warn('WABAM YouTube Data API search unavailable:', error?.status || error?.name || 'request failed');
    }
  }

  const createClient = typeof options.createClient === 'function'
    ? options.createClient
    : getAnonymousYouTubeClient;
  try {
    const results = await searchWithYouTubeJs(normalizedQuery, count, createClient);
    if (results.length) return results;
  } catch (error) {
    console.warn('WABAM anonymous YouTube.js search unavailable:', error?.name || 'request failed');
  }

  // yt-dlp search fallback; uses the owner's cookies.txt only when one is configured.
  if (typeof options.fallbackSearch === 'function') {
    return options.fallbackSearch(normalizedQuery, count);
  }
  const search = buildYouTubeSearchQuery(normalizedQuery, count);
  const { stdout } = await execFileAsync(resolveYtDlp(), [
    '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-call-home',
    '--skip-download', '--playlist-end', String(count),
    ...youtubeCookieArgs(),
    search
  ], { timeout: 60_000, windowsHide: true, maxBuffer: 12 * 1024 * 1024 });
  return parseYouTubeSearchOutput(stdout, count);
}

async function thumbnailBuffer(id) {
  if (!VIDEO_ID.test(String(id || ''))) return null;
  const response = await fetch('https://i.ytimg.com/vi/'+id+'/mqdefault.jpg', {
    headers: { 'user-agent': 'WABAM/2.0 (YouTube search preview)' },
    signal: AbortSignal.timeout(7000)
  });
  if (!response.ok) return null;
  const input = Buffer.from(await response.arrayBuffer());
  if (!input.length || input.length > 1_500_000) return null;
  return sharp(input).resize(TILE_WIDTH,TILE_HEIGHT,{fit:'cover'}).jpeg({quality:58,mozjpeg:true}).toBuffer();
}

export async function createYouTubeResultsSheet(items) {
  const rows = (Array.isArray(items)?items:[]).slice(0,MAX_RESULTS);
  if (!rows.length) return null;
  const height = Math.ceil(rows.length/COLUMNS)*TILE_HEIGHT;
  const composites = [];
  for(let offset=0;offset<rows.length;offset+=8){
    const batch=await Promise.all(rows.slice(offset,offset+8).map(async(item,localIndex)=>{
      const index=offset+localIndex;
      const image = await thumbnailBuffer(item.id).catch(()=>null);
      const tile = image || await sharp({create:{width:TILE_WIDTH,height:TILE_HEIGHT,channels:3,background:'#252525'}}).jpeg().toBuffer();
      const label = Buffer.from('<svg width="'+TILE_WIDTH+'" height="24"><rect width="34" height="24" rx="3" fill="#000" fill-opacity=".72"/><text x="17" y="17" text-anchor="middle" font-size="15" font-family="Arial" font-weight="bold" fill="#fff">'+(index+1)+'</text></svg>');
      const numbered = await sharp(tile).composite([{input:label,left:4,top:4}]).jpeg({quality:58,mozjpeg:true}).toBuffer();
      return {input:numbered,left:(index%COLUMNS)*TILE_WIDTH,top:Math.floor(index/COLUMNS)*TILE_HEIGHT};
    }));
    composites.push(...batch);
  }
  return sharp({create:{width:COLUMNS*TILE_WIDTH,height,channels:3,background:'#111'}})
    .composite(composites).jpeg({quality:62,mozjpeg:true}).toBuffer();
}
