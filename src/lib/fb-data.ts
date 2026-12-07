/**
 * 「FB 影片」的资料：站长 Mac 抓好推到 tiktok-data 分支的 fb.json，这里读进来快取。
 * 两支 API（/api/facebook、/api/facebook/follows）共用。
 */
import {
  type PendingFbFollow,
  listFbPending,
  settleFb,
} from '@/lib/fb-follows';

export interface FbVideo {
  id: string;
  /** 影片网址，给 FB 嵌入播放器用 */
  href: string;
  title: string;
  thumbnail: string;
  page: string;
  name: string;
  /** 在粉专影片页的顺序，0 是最新 */
  order: number;
  /** 片长秒数、上传时间（Unix 秒）：Mac 用 yt-dlp 补的，可能没有 */
  duration?: number;
  published?: number;
  /**
   * 影片档直连（Mac 用 yt-dlp 拿的，约 4 天过期）。很多重新上传的短剧 FB 不准嵌入，
   * 有这个就用网页自己的播放器播，不靠 FB 嵌入播放器
   */
  mp4?: string;
}

export interface FbData {
  /** 资料产生时间，Unix 秒；还没有资料是 0 */
  updated: number;
  pages: { page: string; name: string }[];
  videos: FbVideo[];
  failed: { page: string; error: string; stale: boolean }[];
  pending?: PendingFbFollow[];
}

/**
 * FB 不给没登入的程式读粉专影片，所以跟 TikTok 漫剧一样由站长的 Mac 定时抓
 * （~/projects/tiktok-manju/douyin/fb.mjs，无头浏览器、不登入），
 * 结果推到这个 repo 的 tiktok-data 分支，这里只负责读那份 JSON。
 */
const DATA_URL =
  'https://raw.githubusercontent.com/chenatu188-wq/MoonTV/tiktok-data/fb.json';
const FRESH_MS = 5 * 60 * 1000;
const FRESH_PENDING_MS = 45 * 1000;
let cache: { data: FbData; at: number } | null = null;

const EMPTY: FbData = { updated: 0, pages: [], videos: [], failed: [] };

/** Mac 推上来的东西也当不可信：网址只收 FB 的 https */
function sanitize(raw: FbData): FbData {
  const fb = (u: unknown) =>
    typeof u === 'string' &&
    /^https:\/\/([\w-]+\.)*(facebook\.com|fbcdn\.net)\//.test(u);
  return {
    updated: Number(raw.updated) || 0,
    pages: (raw.pages ?? []).filter((p) => p && typeof p.page === 'string'),
    videos: (raw.videos ?? [])
      .filter(
        (v) =>
          v && /^\d{8,25}$/.test(String(v.id)) && fb(v.href) && fb(v.thumbnail)
      )
      .map((v) => ({
        ...v,
        duration: Number(v.duration) > 0 ? Number(v.duration) : undefined,
        published: Number(v.published) > 0 ? Number(v.published) : undefined,
        mp4:
          typeof v.mp4 === 'string' &&
          /^https:\/\/[\w.-]+\.fbcdn\.net\//.test(v.mp4)
            ? v.mp4
            : undefined,
      })),
    failed: raw.failed ?? [],
  };
}

/** 读 Mac 推上来的资料（有快取）；第一次就读不到会丢错 */
export async function getFbData(): Promise<FbData> {
  const fresh = listFbPending().length > 0 ? FRESH_PENDING_MS : FRESH_MS;
  if (!cache || Date.now() - cache.at > fresh) {
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      // 还没追踪任何粉专时 Mac 不会推这个档
      if (res.status === 404) cache = { data: EMPTY, at: Date.now() };
      else if (!res.ok) throw new Error(`HTTP ${res.status}`);
      else cache = { data: sanitize(await res.json()), at: Date.now() };
    } catch (e) {
      if (!cache) throw e;
    }
  }
  settleFb([
    ...cache.data.pages.map((p) => p.page),
    ...cache.data.failed.map((f) => f.page),
  ]);
  return cache.data;
}

/** Mac 的名单里（含还没处理的待办）有没有这个粉专 */
export function inMacList(data: FbData, page: string): boolean {
  const k = page.toLowerCase();
  const q = listFbPending().find((p) => p.page.toLowerCase() === k);
  if (q) return q.op === 'add';
  return [
    ...data.pages.map((p) => p.page),
    ...data.failed.map((f) => f.page),
  ].some((p) => p.toLowerCase() === k);
}

/** 只留 keep 说要的粉专（影片、粉专清单、失败清单、待办都过滤） */
export function filterFbData(
  data: FbData,
  pending: PendingFbFollow[],
  keep: (page: string) => boolean
): FbData {
  return {
    ...data,
    pages: data.pages.filter((p) => keep(p.page)),
    videos: data.videos.filter((v) => keep(v.page)),
    failed: data.failed.filter((f) => keep(f.page)),
    pending: pending.filter((p) => keep(p.page)),
  };
}
