import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { isSearchAllowed } from './webSearchFallback.js';

const execFileAsync = promisify(execFile);
const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const MAX_RESULTS = 40;
const TILE_WIDTH = 144;
const TILE_HEIGHT = 81;
const COLUMNS = 5;

function resolveYtDlp() {
  if (process.env.YT_DLP_PATH) return process.env.YT_DLP_PATH;
  const bundled = path.resolve(moduleDirectory, '../bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  return existsSync(bundled) ? bundled : 'yt-dlp';
}

export function buildYouTubeSearchQuery(query, limit = MAX_RESULTS) {
  const text = String(query || '').trim().replace(/\s+/g, ' ');
  const count = Math.max(1, Math.min(MAX_RESULTS, Math.trunc(Number(limit) || MAX_RESULTS)));
  if (text.length < 2 || text.length > 120) throw new Error('YOUTUBE_SEARCH_QUERY_INVALID');
  if (!isSearchAllowed(text)) throw new Error('YOUTUBE_SEARCH_RESTRICTED');
  return 'ytsearchdate' + count + ':' + text;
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

export async function searchYouTubeVideos(query, limit = MAX_RESULTS) {
  const search = buildYouTubeSearchQuery(query, limit);
  const { stdout } = await execFileAsync(resolveYtDlp(), [
    '--flat-playlist', '--dump-single-json', '--no-warnings', '--no-call-home',
    '--skip-download', '--playlist-end', String(Math.max(1,Math.min(MAX_RESULTS,Math.trunc(Number(limit)||MAX_RESULTS)))),
    search
  ], { timeout: 60_000, windowsHide: true, maxBuffer: 12 * 1024 * 1024 });
  return parseYouTubeSearchOutput(stdout, limit);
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
