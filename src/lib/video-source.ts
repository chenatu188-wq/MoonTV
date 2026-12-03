type HlsManagedVideo = HTMLVideoElement & {
  hls?: unknown;
};

export function ensureVideoSource(video: HTMLVideoElement | null, url: string) {
  if (!video || !url) return;

  // Hls.js 透過 MediaSource 管理 video.src；再插入原生 m3u8 <source>
  // 會讓不支援原生 HLS 的瀏覽器先拋出格式錯誤。
  if (!(video as HlsManagedVideo).hls) {
    const sources = Array.from(video.getElementsByTagName('source'));
    const existed = sources.some((source) => source.src === url);
    if (!existed) {
      sources.forEach((source) => source.remove());
      const sourceEl = document.createElement('source');
      sourceEl.src = url;
      video.appendChild(sourceEl);
    }
  }

  // hls.js 在 iPhone 用的是 ManagedMediaSource，它规定 disableRemotePlayback
  // 必须是 true（hls.js 自己会设），改回 false 就永远不给资料 → 一直转圈圈。
  // 所以只有原生播放（没有 hls.js）才打开 AirPlay。
  if ((video as HlsManagedVideo).hls) return;
  video.disableRemotePlayback = false;
  if (video.hasAttribute('disableRemotePlayback')) {
    video.removeAttribute('disableRemotePlayback');
  }
}
