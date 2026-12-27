/* eslint-disable @next/next/no-img-element */
'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { YtVideo } from '@/lib/ai-manju-youtube';
import {
  type FavoriteSong,
  favoritesAsVideos,
  sanitizeFavorites,
  toggleFavorite,
} from '@/lib/music-favorites';
import { musicEmbedUrl, parseYtMessage } from '@/lib/music-player';
import { youtubePasteOf } from '@/lib/youtube-paste';

import HScroll from '@/components/HScroll';
import PageLayout from '@/components/PageLayout';

interface Follow {
  type: 'channel' | 'playlist';
  id: string;
  name: string;
}

interface Queue {
  /** 这份清单从哪来（频道名），显示用 */
  from: string;
  videos: YtVideo[];
  /** 现在播到第几首 */
  index: number;
  /** 从第几首开始交给播放器（换清单或按上一首／下一首时才变） */
  startAt: number;
}

/** 音乐、舞蹈两个分区共用这一页，差别都在这里 */
export interface ZoneConfig {
  path: string;
  title: string;
  subtitle: string;
  /** 追踪清单 /api/{api}/follows、搜寻 /api/{api}/search */
  api: string;
  /** localStorage／sessionStorage 键的前缀 */
  storage: string;
  /** 一首、一支 */
  unit: string;
  /** 「音乐频道」「舞蹈频道」 */
  noun: string;
  searchPlaceholder: string;
  /** 播放器开大一点（舞蹈要看画面） */
  bigPlayer?: boolean;
}

export const MUSIC_ZONE: ZoneConfig = {
  path: '/music',
  title: '音乐',
  subtitle: '追踪 YouTube 音乐频道，点一首就从那首开始一首接一首播',
  api: 'music',
  storage: 'moontv_music',
  unit: '首',
  noun: '音乐频道',
  searchPlaceholder: '在 YouTube 搜寻歌名、歌手',
};

export const DANCE_ZONE: ZoneConfig = {
  path: '/dance',
  title: '舞蹈',
  subtitle: '追踪 YouTube 舞蹈频道，点一支就从那支开始自动连播整个频道',
  api: 'dance',
  storage: 'moontv_dance',
  unit: '支',
  noun: '舞蹈频道',
  searchPlaceholder: '在 YouTube 搜寻舞蹈、舞曲、舞团',
  bigPlayer: true,
};

/** 播放纪录最多留几首 */
const MAX_HISTORY = 200;

const ZoneContext = createContext<ZoneConfig>(MUSIC_ZONE);

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body as T;
}

const listUrl = (f: Follow, cont?: string | null) =>
  // v=2：让浏览器里修好 Shorts 前留下的「没有影片」快取失效
  `/api/ai-manju/channel?v=2&type=${f.type}&id=${
    f.id
  }&name=${encodeURIComponent(f.name)}${
    cont ? `&cont=${encodeURIComponent(cont)}` : ''
  }`;

/** 每张卡片旁的 ☆：不用进播放器就能加进最爱 */
const FavoritesContext = createContext<{
  isFavorite: (videoId: string) => boolean;
  toggle: (v: YtVideo) => void;
}>({ isFavorite: () => false, toggle: () => undefined });

function VideoCard({
  v,
  playing,
  onClick,
  wide,
}: {
  v: YtVideo;
  playing: boolean;
  onClick: () => void;
  wide?: boolean;
}) {
  const fav = useContext(FavoritesContext);
  const starred = fav.isFavorite(v.videoId);
  return (
    <div
      className={`group ${wide ? 'w-full' : 'w-44 shrink-0'}`}
      data-music-video={v.videoId}
    >
      <button onClick={onClick} className='block w-full text-left'>
        <div
          className={`relative aspect-video overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800 ${
            playing ? 'ring-2 ring-green-500' : ''
          }`}
        >
          <img
            src={v.thumbnail}
            alt={v.title}
            loading='lazy'
            className='h-full w-full object-cover transition-transform duration-300 group-hover:scale-105'
          />
          {playing && (
            <span className='absolute left-0 top-0 rounded-br-lg bg-green-600 px-1.5 py-0.5 text-xs font-bold text-white'>
              ▶ 播放中
            </span>
          )}
        </div>
      </button>
      <div className='mt-1 flex items-start gap-1'>
        <button onClick={onClick} className='min-w-0 flex-1 text-left'>
          <div className='line-clamp-2 text-xs font-medium text-gray-900 dark:text-gray-100'>
            {v.title}
          </div>
          {v.meta && (
            <div className='truncate text-xs text-gray-500 dark:text-gray-400'>
              {v.meta}
            </div>
          )}
        </button>
        <button
          onClick={() => fav.toggle(v)}
          className={`shrink-0 text-lg leading-none ${
            starred
              ? 'text-yellow-500 hover:text-yellow-400'
              : 'text-gray-400 hover:text-yellow-500'
          }`}
          title={starred ? '移出我的最爱' : '加入我的最爱'}
          data-card-fav
        >
          {starred ? '★' : '☆'}
        </button>
      </div>
    </div>
  );
}

/** 一个频道一排最新的歌，卷到附近才去抓 */
function ChannelRow({
  follow,
  playingId,
  onPlay,
  onOpen,
}: {
  follow: Follow;
  playingId: string | null;
  onPlay: (videos: YtVideo[], index: number, from: string) => void;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [videos, setVideos] = useState<YtVideo[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    const io = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { rootMargin: '400px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    fetchJson<{ videos: YtVideo[] }>(listUrl(follow))
      .then((d) => !cancelled && setVideos(d.videos ?? []))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [near, follow]);

  return (
    <div ref={ref} className='mb-6' data-music-row={follow.id}>
      <div className='mb-2 flex flex-wrap items-center gap-2'>
        <button
          onClick={onOpen}
          className='text-sm font-bold text-gray-900 hover:text-green-600 dark:text-gray-100 dark:hover:text-green-400'
        >
          {follow.name} ›
        </button>
        {videos && videos.length > 0 && (
          <button
            onClick={() => onPlay(videos, 0, follow.name)}
            className='rounded-full bg-green-600 px-3 py-0.5 text-xs text-white hover:bg-green-500'
            data-play-all
          >
            ▶ 全部播放
          </button>
        )}
      </div>
      {failed ? (
        <div className='text-xs text-gray-500'>这个频道暂时读不到</div>
      ) : videos ? (
        videos.length === 0 ? (
          <div className='text-xs text-gray-500'>没有影片</div>
        ) : (
          <HScroll resetKey={`music:${follow.id}`} arrowTop='2.75rem'>
            {videos.map((v, i) => (
              <VideoCard
                key={v.videoId}
                v={v}
                playing={v.videoId === playingId}
                onClick={() => onPlay(videos, i, follow.name)}
              />
            ))}
          </HScroll>
        )
      ) : (
        <div className='h-36 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800' />
      )}
    </div>
  );
}

/** 我的最爱歌单：播放器按 ☆ 加进来的歌，存在这台装置 */
function FavoritesRow({
  favorites,
  playingId,
  onPlay,
}: {
  favorites: FavoriteSong[];
  playingId: string | null;
  onPlay: (videos: YtVideo[], index: number, from: string) => void;
}) {
  const Z = useContext(ZoneContext);
  if (favorites.length === 0) return null;
  const videos = favoritesAsVideos(favorites);
  return (
    <div className='mb-6' data-music-favorites>
      <div className='mb-2 flex flex-wrap items-center gap-2'>
        <h2 className='text-sm font-bold text-gray-900 dark:text-gray-100'>
          ⭐ 我的最爱（{favorites.length} {Z.unit}）
        </h2>
        <button
          onClick={() => onPlay(videos, 0, '我的最爱')}
          className='rounded-full bg-green-600 px-3 py-0.5 text-xs text-white hover:bg-green-500'
          data-play-favorites
        >
          ▶ 全部播放
        </button>
        <span className='text-xs text-gray-500 dark:text-gray-400'>
          按标题旁或播放器的 ☆ 加入 · 只存在这台装置
        </span>
      </div>
      <HScroll resetKey={`fav:${favorites.length}`} arrowTop='2.75rem'>
        {videos.map((v, i) => (
          <VideoCard
            key={v.videoId}
            v={v}
            playing={v.videoId === playingId}
            onClick={() => onPlay(videos, i, '我的最爱')}
          />
        ))}
      </HScroll>
    </div>
  );
}

/** 播放纪录：播过的歌自动记下来（最新的排最前面），点了从那首开始往后播 */
function HistoryRow({
  history,
  playingId,
  onPlay,
  onClear,
}: {
  history: FavoriteSong[];
  playingId: string | null;
  onPlay: (videos: YtVideo[], index: number, from: string) => void;
  onClear: () => void;
}) {
  const Z = useContext(ZoneContext);
  if (history.length === 0) return null;
  const videos = favoritesAsVideos(history).map((v) => ({
    ...v,
    sourceKey: `${Z.storage}-history`,
    sourceName: '播放纪录',
  }));
  return (
    <div className='mb-6' data-music-history>
      <div className='mb-2 flex flex-wrap items-center gap-2'>
        <h2 className='text-sm font-bold text-gray-900 dark:text-gray-100'>
          🕘 播放纪录（{history.length} {Z.unit}）
        </h2>
        <button
          onClick={() => onPlay(videos, 0, '播放纪录')}
          className='rounded-full bg-green-600 px-3 py-0.5 text-xs text-white hover:bg-green-500'
        >
          ▶ 全部播放
        </button>
        <button
          onClick={() => {
            if (window.confirm('清除全部播放纪录？')) onClear();
          }}
          className='rounded-full bg-gray-200 px-3 py-0.5 text-xs text-gray-700 hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600'
          data-clear-history
        >
          清除
        </button>
        <span className='text-xs text-gray-500 dark:text-gray-400'>
          播过的会自动记下来 · 只存在这台装置
        </span>
      </div>
      <HScroll resetKey={`hist:${history[0]?.videoId}`} arrowTop='2.75rem'>
        {videos.map((v, i) => (
          <VideoCard
            key={v.videoId}
            v={v}
            playing={v.videoId === playingId}
            onClick={() => onPlay(videos, i, '播放纪录')}
          />
        ))}
      </HScroll>
    </div>
  );
}

/** YouTube 搜寻结果：放在我的最爱下面 */
function SearchResults({
  result,
  playingId,
  onPlay,
  onClear,
}: {
  result: { q: string; videos: YtVideo[]; loading: boolean; error: string };
  playingId: string | null;
  onPlay: (videos: YtVideo[], index: number, from: string) => void;
  onClear: () => void;
}) {
  const Z = useContext(ZoneContext);
  const from = `搜寻：${result.q}`;
  return (
    <div className='mb-6' data-music-search-results>
      <div className='mb-2 flex flex-wrap items-center gap-2'>
        <h2 className='text-sm font-bold text-gray-900 dark:text-gray-100'>
          🔍 搜寻「{result.q}」
          {!result.loading &&
            !result.error &&
            `（${result.videos.length} ${Z.unit}）`}
        </h2>
        {result.videos.length > 0 && (
          <button
            onClick={() => onPlay(result.videos, 0, from)}
            className='rounded-full bg-green-600 px-3 py-0.5 text-xs text-white hover:bg-green-500'
          >
            ▶ 全部播放
          </button>
        )}
        <button
          onClick={onClear}
          className='text-xs text-gray-400 hover:text-red-500'
        >
          ✕ 清除
        </button>
      </div>
      {result.loading ? (
        <div className='h-36 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800' />
      ) : result.error ? (
        <div className='text-xs text-red-500'>{result.error}</div>
      ) : result.videos.length === 0 ? (
        <div className='text-xs text-gray-500'>没有找到</div>
      ) : (
        <HScroll resetKey={`search:${result.q}`} arrowTop='2.75rem'>
          {result.videos.map((v, i) => (
            <VideoCard
              key={v.videoId}
              v={v}
              playing={v.videoId === playingId}
              onClick={() => onPlay(result.videos, i, from)}
            />
          ))}
        </HScroll>
      )}
    </div>
  );
}

/** 点进某个频道：全部的歌，可以一直往下载 */
function ChannelView({
  follow,
  playingId,
  onPlay,
  onBack,
}: {
  follow: Follow;
  playingId: string | null;
  onPlay: (videos: YtVideo[], index: number, from: string) => void;
  onBack: () => void;
}) {
  const Z = useContext(ZoneContext);
  const [videos, setVideos] = useState<YtVideo[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    async (cont: string | null) => {
      setLoading(true);
      try {
        const d = await fetchJson<{ videos: YtVideo[]; next: string | null }>(
          listUrl(follow, cont)
        );
        setVideos((cur) => {
          const seen = new Set(cur.map((v) => v.videoId));
          return [...cur, ...d.videos.filter((v) => !seen.has(v.videoId))];
        });
        setNext(d.next);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [follow]
  );

  useEffect(() => {
    setVideos([]);
    setNext(null);
    setError('');
    load(null);
  }, [load]);

  return (
    <div data-music-channel={follow.id}>
      <div className='mb-4 flex flex-wrap items-center gap-2'>
        <button
          onClick={onBack}
          className='rounded-full bg-gray-100 px-3 py-1 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
        >
          ‹ 返回
        </button>
        <h2 className='text-lg font-bold text-gray-900 dark:text-gray-100'>
          {follow.name}
        </h2>
        {videos.length > 0 && (
          <button
            onClick={() => onPlay(videos, 0, follow.name)}
            className='rounded-full bg-green-600 px-3 py-1 text-sm text-white hover:bg-green-500'
          >
            ▶ 全部播放（{videos.length} {Z.unit}）
          </button>
        )}
      </div>
      {error && (
        <div className='mb-2 text-sm text-red-500'>读取失败：{error}</div>
      )}
      <div className='grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'>
        {videos.map((v, i) => (
          <VideoCard
            key={v.videoId}
            v={v}
            wide
            playing={v.videoId === playingId}
            onClick={() => onPlay(videos, i, follow.name)}
          />
        ))}
      </div>
      {loading ? (
        <div className='mt-4 h-10 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800' />
      ) : (
        next && (
          <button
            onClick={() => load(next)}
            className='mt-4 w-full rounded-lg bg-gray-100 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
          >
            载入更多
          </button>
        )
      )}
    </div>
  );
}

export default function YtChannelZone({ zone: Z }: { zone: ZoneConfig }) {
  const LOOP_KEY = `${Z.storage}_loop`;
  /** 存 sessionStorage：只跟着这个分页 */
  const VOLUME_KEY = `${Z.storage}_volume`;
  const FAVORITES_KEY = `${Z.storage}_favorites`;
  const HISTORY_KEY = `${Z.storage}_history`;
  const [follows, setFollows] = useState<Follow[] | null>(null);
  const [pending, setPending] = useState<{ op: string; id: string }[]>([]);
  const [error, setError] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [opened, setOpened] = useState<Follow | null>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [loop, setLoop] = useState(false);
  // 音量：每个分页（视窗）各自一份，开好几个视窗听歌时可以分别调
  const [volume, setVolume] = useState(100);
  const volumeRef = useRef(100);
  volumeRef.current = volume;
  useEffect(() => {
    try {
      const v = Number(sessionStorage.getItem(VOLUME_KEY));
      if (sessionStorage.getItem(VOLUME_KEY) !== null && v >= 0 && v <= 100)
        setVolume(v);
    } catch {
      // 读不到就用预设
    }
  }, [VOLUME_KEY]);
  const sendVolume = (v: number) =>
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func: 'setVolume', args: [v] }),
      '*'
    );
  const changeVolume = (v: number) => {
    setVolume(v);
    sendVolume(v);
    try {
      sessionStorage.setItem(VOLUME_KEY, String(v));
    } catch {
      // 存不了就算了
    }
  };
  const [minimized, setMinimized] = useState(false);
  // 网页全屏：播放器铺满整个浏览器视窗。跟 YouTube 自己的全萤幕不同，
  // 按上一支／下一支换片时不会跳回小视窗
  const [webFull, setWebFull] = useState(false);
  useEffect(() => {
    if (!webFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setWebFull(false);
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [webFull]);
  const [favorites, setFavorites] = useState<FavoriteSong[]>([]);
  const [history, setHistory] = useState<FavoriteSong[]>([]);
  const [query, setQuery] = useState('');
  const [searchResult, setSearchResult] = useState<{
    q: string;
    videos: YtVideo[];
    loading: boolean;
    error: string;
  } | null>(null);

  const [pasteMsg, setPasteMsg] = useState<{
    text: string;
    error: boolean;
    /** 贴影片时附上它的频道，给「＋ 追踪此频道」用 */
    channelUrl?: string;
    channel?: string;
  } | null>(null);
  const pasted = youtubePasteOf(query);

  const playPasted = async (videoId: string) => {
    const v: YtVideo = {
      videoId,
      title: '载入中…',
      channel: '',
      channelUrl: '',
      channelId: '',
      published: '',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      description: '',
      views: null,
      sourceKey: 'paste',
      sourceName: '贴上的网址',
      seconds: 0,
    };
    play([v], 0, '贴上的网址');
    setPasteMsg(null);
    try {
      const d = await fetchJson<{
        title?: string;
        channel?: string;
        channelId?: string;
        views?: number | null;
        published?: string;
      }>(`/api/ai-manju/video?v=${videoId}`);
      const channelUrl = d.channelId
        ? `https://www.youtube.com/channel/${d.channelId}`
        : '';
      const filled: YtVideo = {
        ...v,
        title: d.title || videoId,
        channel: d.channel || '',
        channelId: d.channelId || '',
        channelUrl,
        views: d.views ?? null,
        published: d.published || '',
      };
      setQueue((q) =>
        q && q.videos.length === 1 && q.videos[0].videoId === videoId
          ? { ...q, from: d.channel || q.from, videos: [filled] }
          : q
      );
      if (channelUrl && !follows?.some((f) => f.id === d.channelId))
        setPasteMsg({
          text: `正在播放「${filled.title}」`,
          error: false,
          channelUrl,
          channel: d.channel,
        });
    } catch {
      setQueue((q) =>
        q && q.videos.length === 1 && q.videos[0].videoId === videoId
          ? { ...q, videos: [{ ...v, title: videoId }] }
          : q
      );
    }
  };

  const followPasted = async (raw: string) => {
    setPasteMsg(null);
    const r = await followRaw(raw);
    setPasteMsg({ text: r.text, error: r.error });
    if (r.ok) setQuery('');
  };

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    const p = youtubePasteOf(q);
    if (p?.kind === 'video') return void playPasted(p.videoId);
    if (p?.kind === 'channel') return void followPasted(p.input);
    setPasteMsg(null);
    setOpened(null);
    setSearchResult({ q, videos: [], loading: true, error: '' });
    try {
      const d = await fetchJson<{ videos: YtVideo[] }>(
        `/api/${Z.api}/search?q=${encodeURIComponent(q.slice(0, 80))}`
      );
      setSearchResult((cur) =>
        cur?.q === q
          ? { q, videos: d.videos ?? [], loading: false, error: '' }
          : cur
      );
    } catch (e) {
      setSearchResult((cur) =>
        cur?.q === q
          ? { q, videos: [], loading: false, error: (e as Error).message }
          : cur
      );
    }
  };
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const applyState = (d: {
    follows: Follow[];
    pending: { op: string; id: string }[];
  }) => {
    setFollows(d.follows);
    setPending(d.pending);
  };

  useEffect(() => {
    fetchJson<{ follows: Follow[]; pending: { op: string; id: string }[] }>(
      `/api/${Z.api}/follows`,
      { cache: 'no-store' }
    )
      .then(applyState)
      .catch((e) => setError((e as Error).message));
    try {
      setLoop(localStorage.getItem(LOOP_KEY) === '1');
      setFavorites(
        sanitizeFavorites(
          JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]')
        )
      );
      setHistory(
        sanitizeFavorites(
          JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
        ).slice(0, MAX_HISTORY)
      );
    } catch {
      // 读不到就用预设
    }
  }, [FAVORITES_KEY, HISTORY_KEY, LOOP_KEY, Z.api]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      applyState(
        await fetchJson(`/api/${Z.api}/follows`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
      );
      return true;
    } catch (e) {
      setMsg({ text: (e as Error).message, error: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** 频道网址、@帐号、播放列表或影片网址 → 加进追踪；回传要给使用者看的讯息 */
  const followRaw = async (
    raw: string
  ): Promise<{ text: string; error: boolean; ok: boolean }> => {
    setBusy(true);
    setMsg(null);
    let found: Follow & { pending?: boolean };
    try {
      found = await fetchJson(
        `/api/ai-manju/resolve?q=${encodeURIComponent(raw)}`
      );
    } catch (e) {
      setBusy(false);
      const m = (e as Error).message;
      const handle = /^@[\w.-]+$/.test(raw);
      return {
        text:
          handle && /404|找不到/.test(m)
            ? `找不到 ${raw} 这个帐号（频道名称不一定是 @帐号），改贴频道网址或它任一${Z.unit}影片的网址`
            : m,
        error: true,
        ok: false,
      };
    }
    if (follows?.some((f) => f.id === found.id)) {
      setBusy(false);
      return { text: `「${found.name}」已经追踪了`, error: false, ok: true };
    }
    if (
      await post({
        op: 'add',
        type: found.type,
        id: found.id,
        name: found.name,
      })
    ) {
      return {
        text: `已加入「${found.name}」。所有装置约 5～10 分钟后都会看到（要等站长的 Mac 同步）`,
        error: false,
        ok: true,
      };
    }
    return { text: '追踪失败，请稍后再试', error: true, ok: false };
  };

  const addFollow = async () => {
    const raw = input.trim();
    if (!raw) return;
    const r = await followRaw(raw);
    if (r.ok) setInput('');
    setMsg({ text: r.text, error: r.error });
  };

  const updateFavorites = (fn: (list: FavoriteSong[]) => FavoriteSong[]) =>
    setFavorites((cur) => {
      const next = fn(cur);
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        // 存不了就算了
      }
      return next;
    });

  // ── 播放 ──
  const play = (videos: YtVideo[], index: number, from: string) => {
    setQueue({ from, videos, index, startAt: index });
    setMinimized(false);
  };
  const jump = (index: number) =>
    setQueue((q) =>
      q && index >= 0 && index < q.videos.length
        ? { ...q, index, startAt: index }
        : q
    );
  const toggleLoop = () => {
    // 从现在这首重新交给播放器，免得跳回最早点的那首
    setQueue((q) => (q ? { ...q, startAt: q.index } : q));
    setLoop((v) => {
      try {
        localStorage.setItem(LOOP_KEY, v ? '0' : '1');
      } catch {
        // 存不了就算了
      }
      return !v;
    });
  };

  // 播放器自己换到下一首时，从它回报的讯息知道现在是哪首
  const startAt = queue?.startAt ?? -1;
  const queueVideos = queue?.videos;
  useEffect(() => {
    if (!queueVideos) return;
    let heard = false;
    let lastId: string | null = null;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const m = parseYtMessage(e.data);
      if (!m) return;
      // 播放器刚连上、换下一首时都再设一次音量（新的播放器预设是 100）
      if (!heard || (m.videoId && m.videoId !== lastId))
        sendVolume(volumeRef.current);
      if (m.videoId) lastId = m.videoId;
      heard = true;
      if (m.videoId) {
        const i = queueVideos.findIndex((v) => v.videoId === m.videoId);
        if (i >= 0)
          setQueue((q) => (q && q.index !== i ? { ...q, index: i } : q));
      }
    };
    window.addEventListener('message', onMessage);
    // 要先丢一句 listening，播放器才会开始回报；它什么时候准备好不一定，每半秒丢一次
    let tries = 0;
    const timer: ReturnType<typeof setInterval> = setInterval(() => {
      if (heard || ++tries > 40) return clearInterval(timer);
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: 'music', channel: 'widget' }),
        '*'
      );
    }, 500);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
    };
  }, [queueVideos, startAt, loop]);

  const current = queue ? queue.videos[queue.index] : null;

  const updateHistory = useCallback(
    (fn: (list: FavoriteSong[]) => FavoriteSong[]) =>
      setHistory((cur) => {
        const next = fn(cur);
        try {
          localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {
          // 存不了就算了
        }
        return next;
      }),
    [HISTORY_KEY]
  );
  // 播放纪录：换到新的一首就记下来（贴网址的影片要等标题载入完才记）
  const curId = current?.videoId;
  const curTitle = current?.title;
  const curThumb = current?.thumbnail;
  const curChannel = current?.channel || queue?.from || '';
  useEffect(() => {
    if (!curId || !curTitle || curTitle === '载入中…') return;
    updateHistory((list) =>
      [
        {
          videoId: curId,
          title: curTitle,
          thumbnail:
            curThumb || `https://i.ytimg.com/vi/${curId}/hqdefault.jpg`,
          channel: curChannel,
          addedAt: Date.now(),
        },
        ...list.filter((h) => h.videoId !== curId),
      ].slice(0, MAX_HISTORY)
    );
  }, [curId, curTitle, curThumb, curChannel, updateHistory]);
  const embed = queue
    ? musicEmbedUrl(
        queue.videos.map((v) => v.videoId),
        queue.startAt,
        loop
      )
    : '';

  const isFavorite =
    !!current && favorites.some((f) => f.videoId === current.videoId);

  const isPending = (id: string, op: string) =>
    pending.some((p) => p.id === id && p.op === op);

  const favContext = {
    isFavorite: (id: string) => favorites.some((f) => f.videoId === id),
    toggle: (v: YtVideo) => updateFavorites((list) => toggleFavorite(list, v)),
  };

  return (
    <ZoneContext.Provider value={Z}>
      <FavoritesContext.Provider value={favContext}>
        <PageLayout activePath={Z.path}>
          <div
            className={`px-4 sm:px-10 py-4 sm:py-8 ${
              queue ? (Z.bigPlayer ? 'pb-[30rem]' : 'pb-72') : ''
            }`}
          >
            <div className='mb-6 flex flex-wrap items-end justify-between gap-2'>
              <div>
                <h1 className='text-2xl font-bold text-gray-900 dark:text-gray-100'>
                  {Z.title}
                </h1>
                <p className='mt-1 text-sm text-gray-500 dark:text-gray-400'>
                  {Z.subtitle}
                </p>
              </div>
              <button
                onClick={() => setManageOpen(true)}
                className='rounded-full bg-gray-900 px-4 py-1.5 text-sm text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200'
                data-music-manage
              >
                管理追踪（{follows?.length ?? 0}）
              </button>
            </div>

            <form
              className='mb-6 flex gap-2'
              onSubmit={(e) => {
                e.preventDefault();
                search();
              }}
            >
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`${Z.searchPlaceholder}，或贴 YouTube 影片／频道网址`}
                className='min-w-0 flex-1 rounded-full border border-gray-300 bg-white px-4 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'
                data-music-search
              />
              <button
                type='submit'
                disabled={!query.trim() || busy}
                className='shrink-0 rounded-full bg-green-600 px-5 py-2 text-sm text-white hover:bg-green-500 disabled:opacity-50'
              >
                {pasted?.kind === 'video'
                  ? '播放'
                  : pasted?.kind === 'channel'
                  ? '追踪'
                  : '搜寻'}
              </button>
            </form>
            {pasteMsg && (
              <p
                className={`-mt-4 mb-6 flex flex-wrap items-center gap-2 text-sm ${
                  pasteMsg.error
                    ? 'text-red-500'
                    : 'text-gray-600 dark:text-gray-300'
                }`}
                data-paste-msg
              >
                <span>{pasteMsg.text}</span>
                {pasteMsg.channelUrl && (
                  <button
                    type='button'
                    disabled={busy}
                    onClick={() => followPasted(pasteMsg.channelUrl as string)}
                    className='rounded-full bg-gray-900 px-3 py-0.5 text-xs text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900'
                    data-paste-follow
                  >
                    ＋ 追踪「{pasteMsg.channel || '此频道'}」
                  </button>
                )}
              </p>
            )}

            {error && <div className='text-red-500'>载入失败：{error}</div>}

            {follows && follows.length === 0 && (
              <div className='rounded-lg bg-gray-50 p-6 text-sm text-gray-600 dark:bg-gray-800/50 dark:text-gray-300'>
                还没有追踪任何{Z.noun}。按右上角「管理追踪」，贴上 YouTube
                频道网址、@帐号或播放列表网址。
              </div>
            )}

            {!opened && searchResult && (
              <SearchResults
                result={searchResult}
                playingId={current?.videoId ?? null}
                onPlay={play}
                onClear={() => setSearchResult(null)}
              />
            )}

            {opened ? (
              <ChannelView
                follow={opened}
                playingId={current?.videoId ?? null}
                onPlay={play}
                onBack={() => setOpened(null)}
              />
            ) : (
              <>
                <HistoryRow
                  history={history}
                  playingId={current?.videoId ?? null}
                  onPlay={play}
                  onClear={() => updateHistory(() => [])}
                />
                <FavoritesRow
                  favorites={favorites}
                  playingId={current?.videoId ?? null}
                  onPlay={play}
                />
              </>
            )}

            {!opened &&
              follows?.map((f) => (
                <ChannelRow
                  key={f.id}
                  follow={f}
                  playingId={current?.videoId ?? null}
                  onPlay={play}
                  onOpen={() => {
                    setOpened(f);
                    window.scrollTo({ top: 0 });
                  }}
                />
              ))}
          </div>

          {/* 播放器：贴在下方，可以边听边逛 */}
          {queue && current && (
            <div
              className={
                webFull
                  ? 'fixed inset-0 z-[700] flex flex-col bg-black p-2 text-white'
                  : `fixed bottom-16 left-2 right-2 z-40 rounded-xl bg-gray-900/95 p-2 text-white shadow-2xl md:bottom-4 md:left-auto md:right-4 ${
                      Z.bigPlayer
                        ? 'md:w-[min(760px,calc(100vw-2rem))]'
                        : 'md:w-[420px]'
                    }`
              }
              data-music-player
              data-web-full={webFull ? 'on' : 'off'}
            >
              <div
                className={
                  webFull
                    ? 'min-h-0 flex-1 overflow-hidden rounded-lg bg-black'
                    : minimized
                    ? 'hidden'
                    : 'aspect-video overflow-hidden rounded-lg bg-black'
                }
              >
                <iframe
                  ref={iframeRef}
                  key={embed}
                  src={embed}
                  title={current.title}
                  allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
                  allowFullScreen
                  className='h-full w-full'
                />
              </div>
              <div className='mt-2 flex items-center gap-2'>
                <div className='min-w-0 flex-1'>
                  <div className='truncate text-sm font-medium' data-music-now>
                    {current.title}
                  </div>
                  <div className='truncate text-xs text-gray-400'>
                    {queue.from} · 第 {queue.index + 1} / {queue.videos.length}{' '}
                    {Z.unit}
                  </div>
                </div>
                <button
                  onClick={() =>
                    updateFavorites((list) => toggleFavorite(list, current))
                  }
                  className={`rounded-full px-3 py-1.5 text-sm ${
                    isFavorite
                      ? 'bg-yellow-500 text-gray-900 hover:bg-yellow-400'
                      : 'bg-white/10 hover:bg-white/20'
                  }`}
                  title={isFavorite ? '移出我的最爱' : '加入我的最爱'}
                  data-music-fav
                >
                  {isFavorite ? '★' : '☆'}
                </button>
                <button
                  onClick={() => jump(queue.index - 1)}
                  disabled={queue.index === 0}
                  className='rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20 disabled:opacity-40'
                  title={`上一${Z.unit}`}
                >
                  ⏮
                </button>
                <button
                  onClick={() => jump(queue.index + 1)}
                  disabled={queue.index >= queue.videos.length - 1}
                  className='rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20 disabled:opacity-40'
                  title={`下一${Z.unit}`}
                  data-music-next
                >
                  ⏭
                </button>
                <button
                  onClick={toggleLoop}
                  className={`rounded-full px-3 py-1.5 text-sm ${
                    loop
                      ? 'bg-green-600 hover:bg-green-500'
                      : 'bg-white/10 hover:bg-white/20'
                  }`}
                  title={loop ? '整份清单循环播放中' : '播完就停'}
                >
                  🔁
                </button>
                <button
                  onClick={() => {
                    setMinimized(false);
                    setWebFull((v) => !v);
                  }}
                  className={`rounded-full px-3 py-1.5 text-sm ${
                    webFull
                      ? 'bg-green-600 hover:bg-green-500'
                      : 'bg-white/10 hover:bg-white/20'
                  }`}
                  title={webFull ? '退出网页全屏（Esc）' : '网页全屏'}
                  data-web-full-toggle
                >
                  {webFull ? '⤡' : '⤢'}
                </button>
                {!webFull && (
                  <button
                    onClick={() => setMinimized((m) => !m)}
                    className='rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20'
                    title={minimized ? '显示画面' : '只留控制列'}
                  >
                    {minimized ? '▢' : '—'}
                  </button>
                )}
                <button
                  onClick={() => {
                    setWebFull(false);
                    setQueue(null);
                  }}
                  className='rounded-full bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20'
                  title='关闭'
                >
                  ✕
                </button>
              </div>
              <div className='mt-2 flex items-center gap-2 text-xs text-gray-300'>
                <button
                  onClick={() => changeVolume(volume === 0 ? 50 : 0)}
                  className='shrink-0 text-base leading-none'
                  title={volume === 0 ? '取消静音' : '静音'}
                >
                  {volume === 0 ? '🔇' : volume < 50 ? '🔉' : '🔊'}
                </button>
                <input
                  type='range'
                  min={0}
                  max={100}
                  step={5}
                  value={volume}
                  onChange={(e) => changeVolume(Number(e.target.value))}
                  aria-label='这个视窗的音量'
                  className='min-w-0 flex-1 accent-green-500'
                  data-music-volume
                />
                <span className='w-14 shrink-0 text-right'>{volume}%</span>
              </div>
            </div>
          )}

          {/* 管理追踪 */}
          {manageOpen && (
            <div
              className='fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4'
              onClick={() => setManageOpen(false)}
            >
              <div
                className='max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-5 dark:bg-gray-900'
                onClick={(e) => e.stopPropagation()}
              >
                <div className='mb-3 flex items-center justify-between'>
                  <h2 className='text-lg font-bold text-gray-900 dark:text-gray-100'>
                    管理追踪（{follows?.length ?? 0}）
                  </h2>
                  <button
                    onClick={() => setManageOpen(false)}
                    className='text-xl text-gray-400 hover:text-gray-700'
                  >
                    ×
                  </button>
                </div>
                <form
                  className='mb-2 flex gap-2'
                  onSubmit={(e) => {
                    e.preventDefault();
                    addFollow();
                  }}
                >
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder='频道网址、@帐号、播放列表或影片网址'
                    className='min-w-0 flex-1 rounded-full border border-gray-300 bg-white px-4 py-1.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100'
                    data-music-input
                  />
                  <button
                    type='submit'
                    disabled={busy || !input.trim()}
                    className='shrink-0 rounded-full bg-green-600 px-4 py-1.5 text-sm text-white hover:bg-green-500 disabled:opacity-50'
                  >
                    追踪
                  </button>
                </form>
                {msg && (
                  <p
                    className={`mb-2 text-sm ${
                      msg.error
                        ? 'text-red-500'
                        : 'text-green-600 dark:text-green-400'
                    }`}
                    data-music-msg
                  >
                    {msg.text}
                  </p>
                )}
                <p className='mb-3 text-xs text-gray-500 dark:text-gray-400'>
                  追踪名单全站共用，所有人、所有装置看到的都一样。贴影片网址会追踪发这支影片的频道。
                </p>
                <ul className='divide-y divide-gray-100 dark:divide-gray-800'>
                  {follows?.map((f) => (
                    <li
                      key={f.id}
                      className='flex items-center justify-between py-2'
                    >
                      <span className='min-w-0 truncate text-sm text-gray-900 dark:text-gray-100'>
                        {f.name}
                        {f.type === 'playlist' && (
                          <span className='ml-1 text-xs text-gray-400'>
                            播放列表
                          </span>
                        )}
                        {isPending(f.id, 'add') && (
                          <span className='ml-1 text-xs text-amber-500'>
                            同步中
                          </span>
                        )}
                      </span>
                      <button
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(`不再追踪「${f.name}」？全站都会看不到。`)
                          )
                            post({ op: 'rm', ...f });
                        }}
                        className='shrink-0 text-sm text-gray-400 hover:text-red-500'
                      >
                        移除
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </PageLayout>
      </FavoritesContext.Provider>
    </ZoneContext.Provider>
  );
}
