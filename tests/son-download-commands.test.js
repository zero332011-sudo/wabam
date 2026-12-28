// Regression coverage for media routing, delivery buttons, conversion, and size limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';
import { SON_AUDIO_PRESETS, youtubeRequestThumbnail, isYouTubePageUrl } from '../whatsapp-bot/system/sonDownloadCommands.js';
import { mergeMediaProviderResults, getDirectMediaKind, hasExpectedMediaSignature, classifyPlatformMediaUrl, buildYtDlpArgs, classifyYouTubeDownloadError } from '../whatsapp-bot/system/mediaSearch.js';
import { formatWhatsAppCommandContent } from '../src/bot-message-theme.js';
import { getText } from '../whatsapp-bot/utils/helpers.js';

const source=fs.readFileSync(new URL('../whatsapp-bot/system/sonDownloadCommands.js',import.meta.url),'utf8');
const media=fs.readFileSync(new URL('../whatsapp-bot/system/mediaSearch.js',import.meta.url),'utf8');
const router=fs.readFileSync(new URL('../whatsapp-bot/handlers/commandHandler.js',import.meta.url),'utf8');

test('SON BOT download section exposes all 45 unique commands',()=>{
  const section=SON_COMMAND_SECTIONS.find(item=>item.id==='section-13');
  assert.ok(section);
  assert.equal(section.commands.length,45);
  assert.equal(new Set(section.commands).size,45);
  assert.ok(section.commands.every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
});

test('download, link, and file commands are routed to real media/search services',()=>{
  assert.match(router,/sonDownloadCommand\(sock, m, text\)/);
  assert.match(source,/mediaSearchCommand/);
  assert.match(source,/inspectUrl/);
  assert.match(source,/attachmentNode/);
  assert.match(media,/export function cancelMediaSearch/);
  assert.match(media,/downloadQuality/);
});

test('more than ten audio search presets are registered and routed through licensed media search',()=>{
  assert.equal(Object.keys(SON_AUDIO_PRESETS).length,12);
  assert.ok(Object.keys(SON_AUDIO_PRESETS).every(command=>SON_IMPLEMENTED_COMMANDS.has(command)));
  assert.match(source,/SON_AUDIO_PRESETS\[command\]/);
  assert.match(source,/mediaSearchCommand\(sock,m,'.صوت '\+query\)/);
});

test('Arabic song aliases are listed and routed through the existing audio pipeline',()=>{
  for (const command of ['.اغنيه','.أغنية','.اغنية','.بحث اغنية','.بحث أغنية']) {
    assert.ok(SON_IMPLEMENTED_COMMANDS.has(command), command+' must be listed as implemented');
    assert.ok(source.includes(command), command+' must have a handler');
  }
  assert.match(source,/mediaSearchCommand\(sock,m,'.صوت '\+args\)/);
});


test('parallel media provider results keep provider order and remove duplicate URLs',()=>{
  const merged=mergeMediaProviderResults([
    [{url:'https://media.example/a.mp3',title:'First source'},{url:'https://media.example/b.mp3'}],
    [{url:'https://media.example/a.mp3',title:'Duplicate source'},{url:'https://media.example/c.mp3'}],
    null
  ]);
  assert.deepEqual(merged.map(item=>item.url),[
    'https://media.example/a.mp3','https://media.example/b.mp3','https://media.example/c.mp3'
  ]);
  assert.equal(merged[0].title,'First source');
});


test('direct .وسائط command is registered and routed to the media search pipeline',()=>{
  assert.match(source, /'.وسائط'/);
  assert.match(source, /if\(command==='\.وسائط'\)[\s\S]*?mediaSearchCommand\(sock,m,'.وسائط '\+args\)/);
  assert.match(media, /if \(command === '\.وسائط' \|\| command === '\.و'\)/);
});

test('direct media URL classification accepts supported media and rejects web pages',()=>{
  assert.equal(getDirectMediaKind('https://cdn.example/video.mp4','application/octet-stream'),'video');
  assert.equal(getDirectMediaKind('https://cdn.example/audio.mp3','application/octet-stream'),'audio');
  assert.equal(getDirectMediaKind('https://cdn.example/image.jpg','application/octet-stream'),'image');
  assert.equal(getDirectMediaKind('https://cdn.example/video.mp4','text/html'),null);
  assert.equal(getDirectMediaKind('https://cdn.example/download.bin','application/octet-stream'),null);
});

test('platform and media URL commands use the existing safe direct-download pipeline',()=>{
  assert.match(source,/downloadDirectMediaUrl/);
  assert.match(source,/directUrlCommands\.has\(command\)/);
  assert.match(source,/directExpectedKind/);
  assert.match(media,/export async function downloadDirectMediaUrl/);
  assert.match(media,/parseDownloadUrl\(new URL\(response\.location, currentUrl\)\.href\)/);
  assert.match(media,/MEDIA_NOT_DIRECT_FILE/);
});


test('direct media downloads offer file or validated direct-link delivery choices',()=>{
  assert.match(source,/pendingDownloadChoices/);
  assert.match(source,/offerDirectDownloadChoices/);
  assert.match(source,/إرسال الملف نفسه على واتساب/);
  assert.match(source,/إرسال رابط الملف المباشر/);
  assert.match(source,/handlePendingDownloadSelection/);
  assert.match(source,/sendDirectMediaLink/);
  assert.match(router,/handlePendingDownloadSelection\(sock, m, text, sender\)/);
  assert.match(media,/export async function sendDirectMediaLink/);
  assert.match(media,/getDirectMediaKind\(currentUrl\.href, contentType\)/);
});


test('direct download choices use numeric replies only and route file, link, or cancel',()=>{
  assert.match(source,/إرسال الملف نفسه على واتساب/);
  assert.match(source,/إرسال رابط الملف المباشر/);
  assert.match(source,/أرسل رقم الاختيار في رسالة/);
  assert.doesNotMatch(source,/buttons:/);
  assert.doesNotMatch(source,/buttonId:/);
  assert.ok(source.includes("if (text === '0')"));
  assert.ok(source.includes("if (text === '1') return downloadDirectMediaUrl"));
  assert.ok(router.includes('handlePendingDownloadSelection(sock, m, text, sender)'));
});

test('WhatsApp command formatting removes old signature variants and adds one SON footer',()=>{
  const formatted=formatWhatsAppCommandContent({
    text: 'اختار طريقة الاستلام\n\n_⌬ ULTRA ⏤͟͟͞͞ SON⃝⃕🐉𝆺𝅥_\n_⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_'
  }, {}, true);
  const signatures=(formatted.text.match(/⌬/g)||[]).length;
  assert.equal(signatures,1);
  assert.match(formatted.text,/𝐔𝐋𝐓𝐑𝐀/);
});


test('song command offers numeric audio/video choices and routes the selected format',()=>{
  assert.match(source,/offerSongFormatChoices/);
  assert.match(source,/1️⃣ صوت/);
  assert.match(source,/2️⃣ فيديو/);
  assert.doesNotMatch(source,/son_song:/);
  assert.ok(source.includes("pending.mode === 'song'"));
  assert.ok(source.includes("mediaSearchCommand(sock, m, (text === '1' ? '.صوت ' : '.فيديو ') + pending.query)"));
});

test('direct video file passed to .صوت is converted to WhatsApp MP3',()=>{
  assert.ok(media.includes("const convertVideoToAudio = expectedKind === 'audio' && kind === 'video'"));
  assert.ok(media.includes("kind === 'audio' || convertVideoToAudio"));
  assert.ok(media.includes('toWhatsAppMp3(response.buffer)'));
});


test('oversized source or converted media returns a specific WhatsApp size message',()=>{
  assert.ok(media.includes("['MEDIA_TOO_LARGE', 'CONVERTED_AUDIO_TOO_LARGE', 'CONVERTED_VIDEO_TOO_LARGE'].includes(error?.message)"));
  assert.ok(media.includes("['MEDIA_TOO_LARGE', 'CONVERTED_AUDIO_TOO_LARGE', 'CONVERTED_VIDEO_TOO_LARGE'].includes(lastError?.message)"));
  assert.ok(source.includes("'.فديو':'video'"));
});


test('YouTube request thumbnails are generated only for valid video IDs',()=>{
  assert.equal(youtubeRequestThumbnail('https://youtu.be/jH_1-d55Rcg?si=example'),'https://i.ytimg.com/vi/jH_1-d55Rcg/hqdefault.jpg');
  assert.equal(youtubeRequestThumbnail('https://www.youtube.com/watch?v=jH_1-d55Rcg'),'https://i.ytimg.com/vi/jH_1-d55Rcg/hqdefault.jpg');
  assert.equal(youtubeRequestThumbnail('https://www.youtube.com/shorts/jH_1-d55Rcg'),'https://i.ytimg.com/vi/jH_1-d55Rcg/hqdefault.jpg');
  assert.equal(youtubeRequestThumbnail('https://www.youtube.com/watch?v=invalid'),null);
  assert.equal(youtubeRequestThumbnail('https://youtube.com.evil.example/watch?v=jH_1-d55Rcg'),null);
  assert.equal(youtubeRequestThumbnail('https://www.youtube.com/watch?v=jH_1-d55Rcg&x=1#fragment'),'https://i.ytimg.com/vi/jH_1-d55Rcg/hqdefault.jpg');
});

test('Internet Archive audio search selects supported audio extensions, including AAC',()=>{
  assert.match(media,/const audioFiles = \(metadata\?\.files \|\| \[\]\)/);
  assert.match(media,/mp3\|ogg\|wav\|flac\|m4a\|aac/);
  assert.match(media,/const file = audioFiles\[0\]/);
});


test('media bytes must match their declared image/audio/video container before sending',()=>{
  const mp4=Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]);
  const mp3=Buffer.from('ID3\\x04\\x00\\x00\\x00\\x00\\x00\\x00');
  const ogg=Buffer.from('OggS\\x00\\x02\\x00\\x00');
  const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,0,0,0,0]);
  const gif=Buffer.from('GIF89a\\x00\\x00');
  const webp=Buffer.from([0x52,0x49,0x46,0x46,0x00,0x00,0x00,0x00,0x57,0x45,0x42,0x50]);
  const html=Buffer.from('<html><body>not media</body></html>');
  assert.equal(hasExpectedMediaSignature(mp4,'video','video/mp4'),true);
  assert.equal(hasExpectedMediaSignature(mp3,'audio','audio/mpeg'),true);
  assert.equal(hasExpectedMediaSignature(ogg,'audio','audio/ogg'),true);
  assert.equal(hasExpectedMediaSignature(png,'image','image/png'),true);
  assert.equal(hasExpectedMediaSignature(jpeg,'image','image/jpeg'),true);
  assert.equal(hasExpectedMediaSignature(gif,'image','image/gif'),true);
  assert.equal(hasExpectedMediaSignature(webp,'image','image/webp'),true);
  assert.equal(hasExpectedMediaSignature(html,'video','video/mp4'),false);
  assert.equal(hasExpectedMediaSignature(html,'audio','audio/mpeg'),false);
  assert.equal(hasExpectedMediaSignature(html,'image','image/png'),false);
});

test('all searched video files are normalized to WhatsApp-compatible MP4',()=>{
  assert.match(media,/const videoBuffer = await toWhatsAppMp4\(buffer\)/);
  assert.match(media,/const videoBuffer = await toWhatsAppMp4\(response\.buffer\)/);
  assert.doesNotMatch(media,/item\.mime === 'video\/mp4' \? buffer/);
  assert.doesNotMatch(media,/contentType === 'video\/mp4' \? response\.buffer/);
});


test('numeric download choices accept Arabic and Western digits without button IDs',()=>{
  assert.match(source,/rawChoice/);
  assert.match(source,/٠-٩/);
  assert.ok(source.includes("if (!/^[012]$/.test(text)) return false;"));
  assert.doesNotMatch(source,/choiceIds/);
  assert.doesNotMatch(source,/son_download:|son_song:/);
});

test('download pending-choice sender identity matches command-router sender resolution in groups',()=>{
  assert.ok(source.includes('m.key.participant||sock.user?.id||jid'));
  assert.ok(router.includes('m.key.participant || sock.user?.id || jid'));
  assert.ok(router.includes('handlePendingDownloadSelection(sock, m, text, sender)'));
  assert.ok(router.indexOf('handlePendingDownloadSelection(sock, m, text, sender)') < router.indexOf('const handlers = ['));
});

test('.تحميل with a supported platform URL downloads a video directly without a format menu',()=>{
  assert.ok(source.includes("'.تحميل':'video'"));
  assert.ok(source.includes("const expected = directExpectedKind[command] ||"));
  assert.ok(source.includes("if (expected === 'any')"));
  assert.ok(source.includes("return downloadPlatformMedia(sock, m, args, expected, sender)"));
  assert.ok(source.includes('رابط فيديو من أي مصدر مدعوم: .تحميل'));
});


test('YouTube page URLs download directly as WhatsApp video; audio uses the audio command',()=>{
  assert.equal(isYouTubePageUrl('https://youtu.be/jH_1-d55Rcg?si=example'),true);
  assert.equal(isYouTubePageUrl('https://www.youtube.com/watch?v=jH_1-d55Rcg'),true);
  assert.equal(isYouTubePageUrl('https://youtube.com.evil.example/watch?v=jH_1-d55Rcg'),false);
  assert.match(source,/if\(command==='\.يوتيوب' && isYouTubePageUrl\(args\)\)/);
  assert.ok(source.indexOf("if(command==='.يوتيوب' && isYouTubePageUrl(args))") < source.indexOf('if(directUrlCommands.has(command)'));
  assert.match(source,/downloadPlatformMedia\(sock, m, args, 'video', sender\)/);
  assert.match(source,/downloadPlatformMedia\(sock, m, args, expected, sender\)/);
  assert.doesNotMatch(source,/فتح الفيديو على YouTube/);
  assert.doesNotMatch(source,/pending\.mode === 'youtube'/);
  assert.match(media,/sock\.sendMessage\(jid, \{ video: finalBuffer, mimetype: mime, caption \}/);
  assert.doesNotMatch(source,/لا أقدّم تنزيلًا يتجاوز قيود المنصة/);
});
test('YouTube engine errors are classified precisely without trying legacy downloader fallbacks', () => {
  assert.equal(classifyYouTubeDownloadError('Sign in to confirm you are not a bot'), 'YOUTUBE_ACCESS_RESTRICTED');
  assert.equal(classifyYouTubeDownloadError('Requested format is not available'), 'YOUTUBE_FORMAT_UNAVAILABLE');
  assert.equal(classifyYouTubeDownloadError('This video is unavailable'), 'YOUTUBE_VIDEO_UNAVAILABLE');
  assert.equal(classifyYouTubeDownloadError('Unsupported URL'), 'YOUTUBE_URL_INVALID');
  assert.equal(classifyYouTubeDownloadError('yt-dlp is out of date, please update yt-dlp'), 'YOUTUBE_ENGINE_OUTDATED');
  assert.equal(classifyYouTubeDownloadError('Unable to download webpage: connection reset'), 'YOUTUBE_NETWORK_ERROR');
  assert.equal(classifyYouTubeDownloadError('HTTP Error 429: Too Many Requests'), 'YOUTUBE_NETWORK_ERROR');
  assert.equal(classifyYouTubeDownloadError('ffmpeg not found'), 'FFMPEG_NOT_AVAILABLE');
  assert.equal(classifyYouTubeDownloadError('unexpected extractor error'), 'YOUTUBE_DOWNLOAD_FAILED');
  assert.match(media, /const engineName = isYoutube \? 'yt-dlp\/YouTube' : 'yt-dlp'/);
  assert.doesNotMatch(media, /downloadWithNodeYtdl|resolveYoutubeDlExecutable|@distube\/ytdl-core|ytdl-core/);
  assert.doesNotMatch(media, /runCliEngine/);
});

test('YouTube download arguments retain public-link support and explicit output/quality limits', () => {
  const args = buildYtDlpArgs({
    url: 'https://youtu.be/0gK_1nZh5fE?si=share',
    kind: 'video',
    quality: 'medium',
    outputDir: '/tmp/wabam-test'
  });
  assert.ok(args.includes('--no-playlist'));
  assert.ok(args.includes('--retries'));
  assert.ok(args.includes('--max-filesize'));
  assert.ok(args.includes('--recode-video'));
  assert.ok(args.includes('mp4'));
  assert.equal(args.at(-1), 'https://youtu.be/0gK_1nZh5fE?si=share');
  assert.ok(args.some(value => String(value).includes('height<=480')));
});

test('common shortened share-link domains are classified without rewriting their URLs', () => {
  const cases = [
    ['https://instagr.am/p/ABC123/', 'instagram'],
    ['https://t.co/AbCdEf1234', 'x'],
    ['https://vm.tiktok.com/ZM123456/', 'tiktok'],
    ['https://vt.tiktok.com/ZM123456/', 'tiktok'],
    ['https://m.youtube.com/shorts/abcdefghijk?si=share', 'youtube'],
    ['https://music.youtube.com/watch?v=abcdefghijk&si=share', 'youtube']
  ];
  for (const [url, platform] of cases) {
    const parsed = classifyPlatformMediaUrl(url);
    assert.ok(parsed, url + ' should be recognized');
    assert.equal(parsed.platform, platform, url);
    assert.equal(parsed.url.href, url);
  }
  assert.equal(classifyPlatformMediaUrl('https://t.co.evil.example/video'), null);
  assert.equal(classifyPlatformMediaUrl('https://instagr.am.evil.example/p/ABC123/'), null);
});

test('platform URL classification allows supported domains and rejects deceptive URLs',()=>{
  assert.equal(classifyPlatformMediaUrl('https://www.youtube.com/watch?v=abc').platform,'youtube');
  assert.equal(classifyPlatformMediaUrl('https://www.tiktok.com/@public/video/123').platform,'tiktok');
  assert.equal(classifyPlatformMediaUrl('https://www.instagram.com/reel/abc/').platform,'instagram');
  assert.equal(classifyPlatformMediaUrl('https://www.facebook.com/watch/abc').platform,'facebook');
  assert.equal(classifyPlatformMediaUrl('https://x.com/example/status/123').platform,'x');
  assert.equal(classifyPlatformMediaUrl('https://soundcloud.com/artist/track').platform,'soundcloud');
  assert.equal(classifyPlatformMediaUrl('https://open.spotify.com/track/abc').platform,'spotify');
  assert.equal(classifyPlatformMediaUrl('https://youtube.com.evil.example/watch?v=abc'),null);
  assert.equal(classifyPlatformMediaUrl('http://youtube.com/watch?v=abc'),null);
  assert.equal(classifyPlatformMediaUrl('https://user:pass@youtube.com/watch?v=abc'),null);
});
test('yt-dlp arguments apply quality caps, size limits, temp output, and WhatsApp formats',()=>{
  const video=buildYtDlpArgs({url:'https://youtu.be/abcdefghijk',kind:'video',quality:'high',outputDir:'/tmp/wabam'});
  const audio=buildYtDlpArgs({url:'https://youtu.be/abcdefghijk',kind:'audio',quality:'low',outputDir:'/tmp/wabam'});
  assert.ok(video.includes('--no-playlist'));
  assert.ok(video.includes('--max-filesize') && video.includes('15M'));
  assert.ok(audio.includes('--max-filesize') && audio.includes('12M'));
  assert.ok(video.some(arg => arg.includes('best[height<=1080]')));
  assert.ok(video.some(arg => arg.includes('filesize<15M')));
  assert.ok(audio.some(arg => arg.includes('filesize<12M')));
  assert.ok(video.includes('--recode-video') && video.includes('mp4'));
  assert.ok(audio.includes('--extract-audio'));
  assert.ok(audio.includes('--audio-format') && audio.includes('mp3'));
  assert.ok(audio.includes('--audio-quality') && audio.includes('8'));
  assert.ok(video.includes('--paths') && video.includes('/tmp/wabam'));
});
test('platform commands route through the shared download engine and support cancellation',()=>{
  assert.match(source,/classifyPlatformMediaUrl\(args\)/);
  assert.match(source,/downloadPlatformMedia\(sock, m, args, expected, sender\)/);
  assert.match(source,/mode: 'platform'/);
  assert.match(source,/downloadPlatformMedia\(sock, m, pending.url/);
  assert.match(media,/activeSearches\.has\(jid\)/);
  assert.match(media,/job\.cancel\?\./);
});

test('yt-dlp resolves the bundled binary and permits an explicit host override',()=>{
  assert.match(media,/fileURLToPath\(import\.meta\.url\)/);
  assert.match(media,/mediaModuleDirectory/);
  assert.match(media,/process\.env\.YT_DLP_PATH/);
  assert.match(media,/resolveYtDlpExecutable\(\)/);
  const installer=fs.readFileSync(new URL('../whatsapp-bot/scripts/install-yt-dlp.js',import.meta.url),'utf8');
  assert.match(installer,/SHA2-256SUMS/);
  assert.match(installer,/createHash\('sha256'\)/);
});
test('platform output and captions use actual newlines and parse the final output path',()=>{
  assert.match(media,/stdout\.trim\(\)\.split\(\/\\r\?\\n\//);
  assert.match(media,/⚙️ الجودة:/);
  assert.doesNotMatch(media,/parsed\.platform \+ '\\\\n/);
  assert.match(source,/join\('\\n'\)/);
});

test('cancel download clears pending numeric and follow-up URL choices as well as active work',()=>{
  assert.match(source,/pendingDownloadChoices\.delete\(pendingKey\)/);
  assert.match(source,/pendingDownloadUrls\.delete\(pendingKey\)/);
  assert.match(source,/const activeCancelled = cancelMediaSearch\(jid\)/);
  assert.match(source,/if\(activeCancelled \|\| pendingCancelled\)/);
});

test('YouTube page choices require HTTPS and pending platform choices are pruned before insertion',()=>{
  assert.equal(isYouTubePageUrl('http://youtu.be/jH_1-d55Rcg'),false);
  assert.equal(isYouTubePageUrl('https://youtu.be/jH_1-d55Rcg'),true);
  // Direct YouTube page links download immediately; generic platform URLs
  // that require a format choice are pruned before their pending state is added.
  assert.match(source,/if\(command==='\.يوتيوب' && isYouTubePageUrl\(args\)\)\{[\s\S]*?return downloadPlatformMedia\(sock, m, args, 'video', sender\);/);
  assert.match(source,/if \(expected === 'any'\) \{\s*pruneDownloadChoices\(\);[\s\S]*?pendingDownloadChoices\.set/);
});

test('platform downloader checks cancellation after status reply and before spawning yt-dlp',()=>{
  const statusReply = media.indexOf("'📥 جاري تجهيز '");
  const cancellationCheck = media.indexOf("if (job.cancelled) throw new Error('MEDIA_CANCELLED');", statusReply);
  const engineStart = media.indexOf('const download = await runPlatformEngines', statusReply);
  const runnerStart = media.indexOf('async function runPlatformEngines');
  const runnerCancellation = media.indexOf("if (job.cancelled) throw new Error('MEDIA_CANCELLED');", runnerStart);
  assert.ok(statusReply >= 0 && cancellationCheck > statusReply && engineStart > cancellationCheck);
  assert.ok(runnerCancellation > runnerStart);
});

test('download commands accept a URL in the next message for a short, sender-scoped window',()=>{
  assert.match(source,/const pendingDownloadUrls = new Map\(\)/);
  assert.match(source,/const DOWNLOAD_URL_TTL = 90 \* 1000/);
  assert.match(source,/pendingDownloadUrls\.set\(downloadChoiceKey\(sock, sender, jid\)/);
  assert.match(source,/pendingDownloadUrls\.delete\(key\)/);
});

test('platform downloads preflight free disk space, limit concurrency, and clean only stale WABAM temp folders',()=>{
  assert.match(media,/assertDownloadDiskCapacity/);
  assert.match(media,/MEDIA_DISK_SPACE_LOW/);
  assert.match(media,/MAX_CONCURRENT_PLATFORM_DOWNLOADS = 2/);
  assert.match(media,/wabam-platform-/);
  assert.match(media,/24 \* 60 \* 60 \* 1000/);
});


test('video aliases prompt for a follow-up URL and keep the WhatsApp video payload below 16 MiB',()=>{
  assert.match(source,/\['\.تحميل', '\.يوتيوب', '\.فيديو', '\.فديو', '\.صوت'\]\.includes\(command\)/);
  assert.match(media,/video: 15 \* 1024 \* 1024/);
  assert.match(media,/--max-filesize', maxFileSize/);
});
