import { getFFmpegRuntimeStatus } from '../commands/media/mediaRuntime.js';

async function main() {
  try {
    const status = await getFFmpegRuntimeStatus();
    if (status.available) {
      console.log('[WABAM FFmpeg] READY');
      console.log('[WABAM FFmpeg] Source:', status.source);
      console.log('[WABAM FFmpeg] Version:', status.version);
      return;
    }

    console.warn('[WABAM FFmpeg] NOT AVAILABLE');
    console.warn('[WABAM FFmpeg] Checked packaged binaries and PATH.');
    console.warn('[WABAM FFmpeg] Details:', status.reason || 'No executable found');
    console.warn('[WABAM FFmpeg] Install will continue; media conversion will report unavailable until fixed.');
  } catch (error) {
    console.warn('[WABAM FFmpeg] Diagnostic failed:', error?.message || error);
    console.warn('[WABAM FFmpeg] Install will continue.');
  }
}

main();
