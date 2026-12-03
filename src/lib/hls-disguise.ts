/**
 * iPhone 内建播放器（原生 HLS）比 hls.js 严格，有两种片源它播不了：
 *
 * 1. 片段伪装成图片（.jpeg/.png，前面塞一段图片档头）：hls.js 会跳过档头照播，
 *    原生不行 → 改用 hls.js。
 * 2. 清单不合规格：某段（多半是插进来的广告）比 #EXT-X-TARGETDURATION 长，
 *    原生直接报错码 4 → 改播我们伺服器修过的清单（/api/hls-fix）。
 *
 * 所以 iPhone 开播前先看一眼清单再决定怎么播。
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

/** 最长一段（四舍五入）有没有超过宣告的 TARGETDURATION；超过时回该有的值，否则 0 */
export function neededTargetDuration(playlist: string): number {
  const target = Number(
    /#EXT-X-TARGETDURATION:(\d+)/.exec(playlist)?.[1] ?? NaN
  );
  if (!Number.isFinite(target)) return 0;
  let max = 0;
  for (const m of Array.from(playlist.matchAll(/#EXTINF:([\d.]+)/g))) {
    max = Math.max(max, Number(m[1]));
  }
  const need = Math.ceil(max);
  return Math.round(max) > target ? need : 0;
}

/**
 * 修清单：所有网址改成绝对网址（清单改由我们伺服器给，相对路径会指错地方），
 * 多画质清单的子清单再经过 proxify，TARGETDURATION 不够就拉高。
 */
export function fixPlaylist(
  text: string,
  base: string,
  proxify: (absUrl: string) => string
): string {
  const abs = (u: string) => {
    try {
      return new URL(u, base).toString();
    } catch {
      return u;
    }
  };
  const isMaster = text.includes('#EXT-X-STREAM-INF');
  const need = isMaster ? 0 : neededTargetDuration(text);
  return text
    .split('\n')
    .map((raw) => {
      const line = raw.replace(/\r$/, '');
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        if (need && t.startsWith('#EXT-X-TARGETDURATION:')) {
          return `#EXT-X-TARGETDURATION:${need}`;
        }
        // KEY／MAP／MEDIA 里的 URI="..."
        return line.replace(/URI="([^"]+)"/g, (_, u: string) => {
          const a = abs(u);
          return `URI="${t.startsWith('#EXT-X-MEDIA') ? proxify(a) : a}"`;
        });
      }
      const a = abs(t);
      return isMaster || /\.m3u8(\?|$)/i.test(a) ? proxify(a) : a;
    })
    .join('\n');
}

export type IosPlayMode = 'native' | 'fix' | 'hlsjs';

/** 抓清单（多画质就再抓第一个画质）决定 iPhone 怎么播；抓不到就照原本走原生 */
export async function iosPlayMode(url: string): Promise<IosPlayMode> {
  try {
    const get = async (u: string) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
      return r.ok ? r.text() : '';
    };
    let text = await get(url);
    if (text.includes('#EXT-X-STREAM-INF')) {
      const variant = firstUri(text);
      if (!variant) return 'native';
      text = await get(new URL(variant, url).toString());
    }
    if (hasDisguisedSegments(text)) return 'hlsjs';
    if (neededTargetDuration(text)) return 'fix';
    return 'native';
  } catch {
    return 'native';
  }
}
