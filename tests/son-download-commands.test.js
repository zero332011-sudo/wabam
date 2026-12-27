// Regression coverage for media routing, delivery buttons, conversion, and size limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SON_COMMAND_SECTIONS, SON_IMPLEMENTED_COMMANDS } from '../whatsapp-bot/commands/general.js';
import { SON_AUDIO_PRESETS, youtubeRequestThumbnail, isYouTubePageUrl } from '../whatsapp-bot/system/sonDownloadCommands.js';
import { mergeMediaProviderResults, getDirectMediaKind, hasExpectedMediaSignature } from '../whatsapp-bot/system/mediaSearch.js';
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


test('direct download choices are real WhatsApp buttons and button IDs are handled',()=>{
  assert.match(source,/buttons:\s*\[/);
  assert.match(source,/buttonId: 'son_download:file'/);
  assert.match(source,/buttonId: 'son_download:link'/);
  assert.match(source,/buttonId: 'son_download:cancel'/);
  assert.match(source,/choiceIds\[rawChoice\]/);
  assert.match(router,/handlePendingDownloadSelection\(sock, m, text, sender\)/);
});

test('WhatsApp command formatting removes old signature variants and adds one SON footer',()=>{
  const formatted=formatWhatsAppCommandContent({
    text: 'اختار طريقة الاستلام\n\n_⌬ ULTRA ⏤͟͟͞͞ SON⃝⃕🐉𝆺𝅥_\n_⌬ 𝐔𝐋𝐓𝐑𝐀 ⏤͟͟͞͞ 𝐒𝐎𝐍⃝⃕🐉𝆺𝅥_'
  }, {}, true);
  const signatures=(formatted.text.match(/⌬/g)||[]).length;
  assert.equal(signatures,1);
  assert.match(formatted.text,/𝐔𝐋𝐓𝐑𝐀/);
});


test('song command offers real audio/video buttons and routes the selected format',()=>{
  assert.match(source,/offerSongFormatChoices/);
  assert.match(source,/buttonId: 'son_song:audio'/);
  assert.match(source,/buttonId: 'son_song:video'/);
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


test('media bytes must match their declared audio/video container before sending',()=>{
  const mp4=Buffer.from([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d]);
  const mp3=Buffer.from('ID3\x04\x00\x00\x00\x00\x00\x00');
  const ogg=Buffer.from('OggS\x00\x02\x00\x00');
  const html=Buffer.from('<html><body>not media</body></html>');
  assert.equal(hasExpectedMediaSignature(mp4,'video','video/mp4'),true);
  assert.equal(hasExpectedMediaSignature(mp3,'audio','audio/mpeg'),true);
  assert.equal(hasExpectedMediaSignature(ogg,'audio','audio/ogg'),true);
  assert.equal(hasExpectedMediaSignature(html,'video','video/mp4'),false);
  assert.equal(hasExpectedMediaSignature(html,'audio','audio/mpeg'),false);
});

test('all searched video files are normalized to WhatsApp-compatible MP4',()=>{
  assert.match(media,/const videoBuffer = await toWhatsAppMp4\(buffer\)/);
  assert.match(media,/const videoBuffer = await toWhatsAppMp4\(response\.buffer\)/);
  assert.doesNotMatch(media,/item\.mime === 'video\/mp4' \? buffer/);
  assert.doesNotMatch(media,/contentType === 'video\/mp4' \? response\.buffer/);
});


test('download selection handler receives IDs from all supported WhatsApp button response shapes',()=>{
  assert.equal(getText({message:{buttonsResponseMessage:{selectedButtonId:'son_download:file'}}}),'son_download:file');
  assert.equal(getText({message:{templateButtonReplyMessage:{selectedId:'son_song:audio'}}}),'son_song:audio');
  assert.equal(getText({message:{listResponseMessage:{singleSelectReply:{selectedRowId:'son_download:link'}}}}),'son_download:link');
  assert.equal(getText({message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:'son_song:video'})}}}}),'son_song:video');
  assert.equal(getText({message:{ephemeralMessage:{message:{buttonsResponseMessage:{selectedButtonId:'son_download:cancel'}}}}}),'son_download:cancel');
});

test('download pending-choice sender identity matches command-router sender resolution in groups',()=>{
  assert.match(source,/m\.key\.participantPn\|\|m\.key\.participantAlt\|\|m\.key\.senderPn\|\|m\.key\.participant\|\|jid/);
  assert.match(router,/handlePendingDownloadSelection\(sock, m, text, sender\)/);
  assert.ok(router.indexOf('handlePendingDownloadSelection(sock, m, text, sender)') < router.indexOf('const handlers = ['));
});

test('YouTube page URLs show a validated thumbnail preview and never enter direct-file download',()=>{
  assert.equal(isYouTubePageUrl('https://youtu.be/jH_1-d55Rcg?si=example'),true);
  assert.equal(isYouTubePageUrl('https://www.youtube.com/watch?v=jH_1-d55Rcg'),true);
  assert.equal(isYouTubePageUrl('https://youtube.com.evil.example/watch?v=jH_1-d55Rcg'),false);
  assert.match(source,/if\(command==='\.يوتيوب' && isYouTubePageUrl\(args\)\)/);
  assert.ok(source.indexOf("if(command==='.يوتيوب' && isYouTubePageUrl(args))") < source.indexOf('if(directUrlCommands.has(command)'));
  assert.match(source,/هذه صورة معاينة للفيديو/);
  assert.match(source,/رابط صفحة YouTube ليس ملف صوت أو فيديو مباشرًا/);
});
