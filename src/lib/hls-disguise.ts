/**
 * 有些片源把影片片段伪装成图片（.jpeg/.png，前面塞一段图片档头，回 image/jpeg）。
 * hls.js 会跳过档头照样播；iPhone 内建播放器不行，一直转圈圈。
 * 所以 iPhone 要先看一眼播放清单，有伪装的才改用 hls.js。
 */
const DISGUISED = /\.(jpe?g|png|gif|webp|bmp|ico|css|js|html?|txt)$/;

function firstUri(playlist: string): string {
  return (
    playlist
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#')) ?? ''
  );
}

/** 媒体清单的片段是不是伪装成别的档案 */
export function hasDisguisedSegments(playlist: string): boolean {
  const uri = firstUri(playlist);
  return DISGUISED.test(uri.split(/[?#]/)[0].toLowerCase());
}

/** 抓清单（是多画质清单就再抓第一个画质）判断；抓不到当作没伪装，照原本方式播 */
export async function playlistHasDisguisedSegments(
  url: string
): Promise<boolean> {
  try {
    const get = async (u: string) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      return r.ok ? r.text() : '';
    };
    let text = await get(url);
    if (text.includes('#EXT-X-STREAM-INF')) {
      const variant = firstUri(text);
      if (!variant) return false;
      text = await get(new URL(variant, url).toString());
    }
    return hasDisguisedSegments(text);
  } catch {
    return false;
  }
}
