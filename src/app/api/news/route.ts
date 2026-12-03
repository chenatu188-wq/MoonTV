import { NextResponse } from 'next/server';

import { YT_HEADERS } from '@/lib/ai-manju-feed';
import {
  type NewsLive,
  NEWS_CHANNELS,
  parseLivePage,
} from '@/lib/news-channels';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 新闻台换节目大约整点换一次直播影片，5 分钟查一次就够 */
const FRESH_MS = 5 * 60 * 1000;
let cache: { list: NewsLive[]; at: number } | null = null;
let inflight: Promise<NewsLive[]> | null = null;

/** 「要登入」的页面没有标题，用 oEmbed 补（这个机房 IP 也查得到） */
async function oembedTitle(videoId: string): Promise<string> {
  try {
    const watch = `https://www.youtube.com/watch?v=${videoId}`;
    const r = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(
        watch
      )}`,
      {
        headers: YT_HEADERS,
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!r.ok) return '';
    const d = (await r.json()) as { title?: string };
    return d.title ?? '';
  } catch {
    return '';
  }
}

/** 页面里有哪些线索，除错用 */
function clues(html: string): string {
  const status =
    /"playabilityStatus":\{"status":"(\w+)"/.exec(html)?.[1] ?? '无';
  const ids = Array.from(
    new Set(Array.from(html.matchAll(/"videoId":"([\w-]{11})"/g), (m) => m[1]))
  ).slice(0, 3);
  const live = /"isLive(?:Now)?":true/.test(html);
  return `playability=${status} live=${live} ids=${ids.join('/')}`;
}

async function probe(ch: (typeof NEWS_CHANNELS)[number]): Promise<NewsLive> {
  const base = { ...ch, videoId: '', title: '', live: false };
  try {
    const r = await fetch(
      `https://www.youtube.com/channel/${ch.channelId}/live`,
      {
        headers: { ...YT_HEADERS, Accept: 'text/html,*/*;q=0.8' },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      }
    );
    if (!r.ok) return { ...base, why: `http ${r.status}` };
    const html = await r.text();
    const found = parseLivePage(html);
    return found.videoId
      ? {
          ...base,
          ...found,
          title: found.title || (await oembedTitle(found.videoId)),
        }
      : {
          ...base,
          why: `页面找不到影片（${html.length} 字，${
            new URL(r.url).pathname
          }，${clues(html)}）`,
        };
  } catch (e) {
    return { ...base, why: e instanceof Error ? e.name : 'error' };
  }
}

async function load(): Promise<NewsLive[]> {
  const list = await Promise.all(NEWS_CHANNELS.map(probe));
  // 一台都查不到（YouTube 挡了）就不要盖掉上一次好的结果
  if (list.some((c) => c.videoId) || !cache) {
    cache = { list, at: Date.now() };
  }
  return cache.list;
}

/** 各台现在在播哪一支直播 */
export async function GET() {
  if (!cache || Date.now() - cache.at > FRESH_MS) {
    inflight ??= load().finally(() => {
      inflight = null;
    });
    // 有旧资料就先回旧的，背景更新；第一次才等
    if (!cache) await inflight;
  }
  return NextResponse.json(
    { channels: cache?.list ?? [] },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
