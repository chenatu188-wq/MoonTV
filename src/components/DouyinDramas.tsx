/* eslint-disable @next/next/no-img-element */
'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  type DouyinDrama,
  type DouyinEpisode,
  type DouyinFailed,
  douyinEmbedUrl,
  douyinPageUrl,
} from '@/lib/douyin-drama';
import { takeOverClick } from '@/lib/link-click';
import {
  clearVideoParams,
  douyinFromSearch,
  douyinHref,
} from '@/lib/video-links';

import HScroll from '@/components/HScroll';

interface State {
  updated: number;
  dramas: DouyinDrama[];
  failed: DouyinFailed[];
  pending: { op: 'add' | 'rm'; ref: string; name: string }[];
}

/** 每部剧看到第几集（只存在这台装置） */
const PROGRESS_KEY = 'moontv_douyin_progress';

function loadProgress(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function saveProgress(p: Record<string, number>) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // 无痕模式之类存不了就算了
  }
}

/** 播放纪录：每部剧一笔（最后看的那集），最近看的排最前面 */
const HISTORY_KEY = 'moontv_douyin_history';
const MAX_HISTORY = 100;

interface HistoryItem {
  dramaId: string;
  /** 最后看的那集的影片编号 */
  episodeId: string;
  ep: number;
  at: number;
}

function loadHistory(): HistoryItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter(
        (h) =>
          h &&
          typeof h.dramaId === 'string' &&
          typeof h.episodeId === 'string' &&
          Number.isFinite(h.ep)
      )
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

function saveHistory(list: HistoryItem[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    // 存不了就算了
  }
}

const formatDuration = (s: number) =>
  s > 0 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';

/** 抖音嵌入播放器画框至少这么宽才会用横式版面 */
const DY_WIDE = 768;

const button =
  'shrink-0 rounded-full bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20 disabled:opacity-40';

/**
 * 抖音追剧：贴抖音短剧／合集（或其中任一集）的连结，整部剧的集数排成一列，
 * 用抖音官方嵌入播放器在站内播。名单全站共用，由站长的 Mac 抓集数（见 lib/douyin-drama.ts）。
 */
export default function DouyinDramas() {
  const [state, setState] = useState<State | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [playing, setPlaying] = useState<{
    drama: DouyinDrama;
    index: number;
  } | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [history, setHistory] = useState<HistoryItem[]>([]);
  useEffect(() => setHistory(loadHistory()), []);
  const recordHistory = (drama: DouyinDrama, index: number) => {
    const e = drama.episodes[index];
    if (!e) return;
    const next = [
      { dramaId: drama.id, episodeId: e.id, ep: e.ep || index + 1, at: Date.now() },
      ...loadHistory().filter((h) => h.dramaId !== drama.id),
    ].slice(0, MAX_HISTORY);
    saveHistory(next);
    setHistory(next);
  };
  const forgetHistory = (dramaId: string) => {
    const next = loadHistory().filter((h) => h.dramaId !== dramaId);
    saveHistory(next);
    setHistory(next);
  };
  // 网页全屏：播放器铺满整个浏览器视窗，换上一集／下一集也维持
  const [webFull, setWebFull] = useState(false);
  // 手机直拿时，网页全屏把画面转成横向：抖音嵌入播放器在直式画框里宽度固定（约 324px），
  // 横式影片只会是中间一小条；转成横向画框它才会把影片放大
  const [portrait, setPortrait] = useState(false);
  const [rotate, setRotate] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia('(orientation: portrait)');
    const update = () => setPortrait(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const turned = webFull && portrait && rotate;
  // 视窗大小：网页全屏时算播放器画框要多大
  const [view, setView] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!webFull) return;
    const update = () =>
      setView({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [webFull]);
  // 抖音播放器的版面：影片宽 × 9/16，底下再加约 50px 的进度条。
  // 画框比这个扁的话影片会被裁、进度条被挤出去，所以照这个比例算刚好塞得下的大小
  const fullFrame = (() => {
    const W = (turned ? view.h : view.w) - 16;
    const H = (turned ? view.w : view.h) - 16 - 56; // 56：下面那排按钮
    if (W <= 0 || H <= 0) return undefined;
    const BAR = 50;
    const w = Math.min(W, ((H - BAR) * 16) / 9);
    const width = Math.round(w);
    const height = Math.round(Math.min(H, (w * 9) / 16 + BAR));
    // 画框不到 768px 宽时播放器会换成直式版面（影片缩成一小条）：
    // 这时让播放器以 768px 宽排版，再整个等比例缩小塞进画框
    const scale = width < DY_WIDE ? width / DY_WIDE : 1;
    return { width, height, scale };
  })();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/tiktok-manju/douyin', {
        cache: 'no-store',
      });
      if (res.ok) setState(await res.json());
    } catch {
      // 下一轮再试
    }
  }, []);

  useEffect(() => {
    setProgress(loadProgress());
    refresh();
  }, [refresh]);

  // 有变更在等 Mac 处理时，每 30 秒看一次好了没
  const waiting = (state?.pending.length ?? 0) > 0;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(refresh, 30000);
    return () => clearInterval(t);
  }, [waiting, refresh]);

  const send = async (body: Record<string, unknown>) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/tiktok-manju/douyin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ text: data.error || '没有成功，请稍后再试', error: true });
        return false;
      }
      setState(data);
      return data;
    } catch {
      setMsg({ text: '连不上网站，请稍后再试', error: true });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const url = input.trim();
    if (!url) return;
    const data = (await send({ op: 'add', url })) as
      | (State & { ref: string })
      | false;
    if (!data) return;
    setInput('');
    const known = data.dramas.find(
      (d) => d.ref === data.ref || d.alias.includes(data.ref)
    );
    setMsg(
      known
        ? { text: `「${known.name}」已经在追了`, error: false }
        : {
            text: '已加入，约 5～10 分钟后出现在下面（要等站长的 Mac 抓完集数）',
            error: false,
          }
    );
  };

  const remove = (ref: string, name: string) => {
    if (confirm(`确定不再追「${name}」？全站都会看不到这部剧。`))
      send({ op: 'rm', ref, name });
  };

  const play = (drama: DouyinDrama, index: number) => {
    setPlaying({ drama, index });
    recordHistory(drama, index);
    const next = { ...loadProgress(), [drama.id]: drama.episodes[index].ep };
    saveProgress(next);
    setProgress(next);
  };

  const epHref = (d: DouyinDrama, i: number) =>
    douyinHref(d.id, d.episodes[i].id);

  const close = useCallback(() => {
    setWebFull(false);
    setPlaying(null);
    clearVideoParams(['dy', 'ep']);
  }, []);

  // 在集数卡片上按右键「在新分页开启」开过来的：清单载入后直接播那一集（只做一次）
  const [deepLinked, setDeepLinked] = useState(false);
  useEffect(() => {
    if (!state || deepLinked) return;
    setDeepLinked(true);
    const want = douyinFromSearch(window.location.search);
    const drama = want && state.dramas.find((d) => d.id === want.dramaId);
    const index = drama
      ? drama.episodes.findIndex((e) => e.id === want.episodeId)
      : -1;
    if (drama && index >= 0) {
      setPlaying({ drama, index });
      recordHistory(drama, index);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, deepLinked]);
  useEffect(() => {
    if (!playing) return;
    // 网页全屏时按 Esc 先退出全屏，再按一次才关掉播放器
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (webFull) setWebFull(false);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playing, close, webFull]);

  const adding = state?.pending.filter((p) => p.op === 'add') ?? [];
  const episode: DouyinEpisode | undefined =
    playing?.drama.episodes[playing.index];

  return (
    <section className='mb-8' data-douyin>
      <div className='mb-2 flex flex-wrap items-baseline gap-2'>
        <h2 className='text-base font-bold text-gray-900 dark:text-gray-100'>
          抖音追剧
        </h2>
        <span className='text-xs text-gray-500 dark:text-gray-400'>
          贴抖音短剧／合集的分享连结，或其中任一集的连结，整部剧都会列出来
        </span>
      </div>

      <form
        className='mb-2 flex gap-2'
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='https://v.douyin.com/… 或整段分享文字'
          className='min-w-0 flex-1 rounded-full border border-gray-300 bg-white px-4 py-1.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100'
          data-douyin-input
        />
        <button
          type='submit'
          disabled={busy || !input.trim()}
          className='shrink-0 rounded-full bg-gray-900 px-4 py-1.5 text-sm text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200'
        >
          追剧
        </button>
      </form>

      {msg && (
        <p
          className={`mb-2 text-sm ${
            msg.error ? 'text-red-500' : 'text-green-600 dark:text-green-400'
          }`}
          data-douyin-msg
        >
          {msg.text}
        </p>
      )}

      {adding.length > 0 && (
        <p className='mb-2 text-xs text-gray-500 dark:text-gray-400'>
          处理中 {adding.length} 部：站长的 Mac 抓完集数后会自动出现（Mac
          关机时要等开机）
        </p>
      )}

      {/* 播放纪录：最近看的剧排最前面，点了从上次看的那集接着看 */}
      {(() => {
        const rows = history.flatMap((h) => {
          const drama = state?.dramas.find((d) => d.id === h.dramaId);
          if (!drama) return [];
          let index = drama.episodes.findIndex((e) => e.id === h.episodeId);
          if (index < 0) index = drama.episodes.findIndex((e) => e.ep === h.ep);
          if (index < 0) return [];
          return [{ h, drama, index, e: drama.episodes[index] }];
        });
        if (rows.length === 0) return null;
        return (
          <div className='mb-5' data-douyin-history>
            <div className='mb-2 flex flex-wrap items-center gap-2'>
              <h3 className='text-sm font-bold text-gray-900 dark:text-gray-100'>
                🕘 播放纪录
                <span className='ml-1 text-xs font-normal text-gray-500 dark:text-gray-400'>
                  {rows.length}
                </span>
              </h3>
              <span className='text-xs text-gray-500 dark:text-gray-400'>
                看过的剧会自动记住看到第几集，点了接着看 · 只存在这台装置
              </span>
            </div>
            <HScroll resetKey={`dyh:${rows[0].h.dramaId}:${rows[0].h.ep}`} arrowTop='4.5rem'>
              {rows.map(({ h, drama, index, e }) => (
                <div key={h.dramaId} className='group relative w-28 shrink-0'>
                  <a
                    href={epHref(drama, index)}
                    onClick={(ev) => takeOverClick(ev) && play(drama, index)}
                    className='block w-full cursor-pointer text-left'
                    data-douyin-history-card
                  >
                    <div className='relative aspect-[5/7] overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800'>
                      {(e.cover || drama.cover) && (
                        <img
                          src={e.cover || drama.cover}
                          alt={drama.name}
                          loading='lazy'
                          referrerPolicy='no-referrer'
                          className='h-full w-full object-cover'
                        />
                      )}
                      <span className='absolute bottom-1 left-1 rounded bg-black/70 px-1.5 text-[11px] text-white'>
                        看到第 {e.ep || index + 1} 集
                      </span>
                    </div>
                    <div className='mt-1 line-clamp-2 text-xs text-gray-900 dark:text-gray-100'>
                      {drama.name}
                    </div>
                  </a>
                  <button
                    onClick={() => forgetHistory(h.dramaId)}
                    className='absolute right-1 top-1 h-6 w-6 rounded-full bg-black/60 text-xs text-white opacity-80 hover:bg-black/80 group-hover:opacity-100'
                    title='从播放纪录拿掉'
                  >
                    ×
                  </button>
                </div>
              ))}
            </HScroll>
          </div>
        );
      })()}

      {state?.failed.map((f) => (
        <div
          key={f.ref}
          className='mb-2 flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400'
        >
          <span className='min-w-0 truncate'>
            {f.ref} 抓不到：{f.error}
          </span>
          <button
            onClick={() => remove(f.ref, f.ref)}
            disabled={busy}
            className='shrink-0 underline hover:text-red-500'
          >
            移除
          </button>
        </div>
      ))}

      {state && state.dramas.length === 0 && adding.length === 0 && (
        <p className='text-sm text-gray-500 dark:text-gray-400'>
          还没有追任何抖音剧。在抖音 App 打开短剧 → 分享 → 复制链接，贴到上面。
        </p>
      )}

      {state?.dramas.map((d) => {
        const watched = progress[d.id];
        const resumeAt = watched
          ? d.episodes.findIndex((e) => e.ep === watched)
          : -1;
        return (
          <div key={d.id} className='mb-5' data-douyin-drama={d.id}>
            <div className='mb-2 flex flex-wrap items-center gap-x-2 gap-y-1'>
              <h3 className='text-sm font-bold text-gray-900 dark:text-gray-100'>
                {d.name}
              </h3>
              <span className='text-xs text-gray-500 dark:text-gray-400'>
                {d.author && `${d.author} · `}
                {d.episodes.length < d.total
                  ? `列出 ${d.episodes.length} / ${d.total} 集`
                  : `共 ${d.total} 集`}
                {d.stale && ' · 这次没更新到'}
              </span>
              {d.paid && (
                <span className='rounded bg-amber-500 px-1.5 text-[10px] text-white'>
                  付费剧，部分集数可能播不了
                </span>
              )}
              {resumeAt >= 0 && (
                <button
                  onClick={() => play(d, resumeAt)}
                  className='rounded-full bg-red-500 px-3 py-0.5 text-xs text-white hover:bg-red-400'
                >
                  ▶ 继续看第 {watched} 集
                </button>
              )}
              <a
                href={douyinPageUrl(d)}
                target='_blank'
                rel='noopener noreferrer'
                className='text-xs text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'
              >
                抖音 ↗
              </a>
              <button
                onClick={() => remove(d.ref, d.name)}
                disabled={busy}
                className='text-xs text-gray-400 hover:text-red-500'
              >
                不追了
              </button>
            </div>
            <HScroll resetKey={`douyin:${d.id}`} arrowTop='4rem'>
              {d.episodes.map((e, i) => (
                <a
                  key={e.id}
                  href={epHref(d, i)}
                  onClick={(e) => takeOverClick(e) && play(d, i)}
                  title={e.title}
                  className='group w-28 shrink-0 text-left'
                  data-douyin-ep
                >
                  <div
                    className={`relative aspect-[3/4] overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800 ${
                      watched === e.ep ? 'ring-2 ring-red-500' : ''
                    }`}
                  >
                    {e.cover && (
                      <img
                        src={e.cover}
                        alt={e.title}
                        loading='lazy'
                        referrerPolicy='no-referrer'
                        className='h-full w-full object-cover transition-transform duration-300 group-hover:scale-105'
                      />
                    )}
                    <span className='absolute left-0 top-0 rounded-br-lg bg-red-500 px-1.5 py-0.5 text-xs font-bold text-white'>
                      第 {e.ep || i + 1} 集
                    </span>
                    {e.duration > 0 && (
                      <span className='absolute bottom-1 right-1 rounded bg-black/70 px-1 py-0.5 text-[10px] text-white'>
                        {formatDuration(e.duration)}
                      </span>
                    )}
                  </div>
                  <div className='mt-1 line-clamp-2 text-xs text-gray-900 dark:text-gray-100'>
                    {e.title || d.name}
                  </div>
                </a>
              ))}
            </HScroll>
          </div>
        );
      })}

      {/* 播放器：抖音官方嵌入播放器 */}
      {playing && episode && (
        <div
          className={
            webFull
              ? 'fixed inset-0 z-[700] flex items-center justify-center bg-black p-2'
              : 'fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4'
          }
          onClick={webFull ? undefined : close}
          data-douyin-modal
          data-web-full={webFull ? 'on' : 'off'}
        >
          <div
            className={
              webFull
                ? 'flex h-full w-full flex-col'
                : 'flex max-h-full flex-col'
            }
            style={
              turned
                ? {
                    position: 'fixed',
                    top: 0,
                    left: '100vw',
                    width: '100dvh',
                    height: '100vw',
                    padding: '0.5rem',
                    transform: 'rotate(90deg)',
                    transformOrigin: 'top left',
                  }
                : undefined
            }
            onClick={(e) => e.stopPropagation()}
            data-douyin-turned={turned ? 'on' : 'off'}
          >
            <div
              className={
                webFull
                  ? 'relative mx-auto my-auto overflow-hidden rounded-lg bg-black'
                  : 'relative overflow-hidden rounded-lg bg-black'
              }
              // 网页全屏时整个视窗都给播放器：抖音的嵌入播放器只有画框比较宽时才会把影片放大
              style={
                webFull && fullFrame
                  ? { width: fullFrame.width, height: fullFrame.height }
                  : {
                      height: 'min(78vh, calc((100vw - 2rem) * 16 / 9))',
                      aspectRatio: '9 / 16',
                    }
              }
            >
              <iframe
                // 抖音播放器只在载入那一刻依画框大小决定版面，之后放大不会重排：
                // 切换网页全屏（或转向）时要重新载入，才会换成大的横式版面
                key={`${episode.id}:${
                  webFull ? (fullFrame ? 'full' : 'wait') : 'win'
                }:${turned ? 'r' : ''}`}
                src={douyinEmbedUrl(episode.id)}
                title={episode.title || playing.drama.name}
                allow='autoplay; fullscreen; encrypted-media; picture-in-picture'
                allowFullScreen
                referrerPolicy='no-referrer'
                className={
                  webFull && fullFrame && fullFrame.scale < 1
                    ? 'absolute left-0 top-0'
                    : 'h-full w-full'
                }
                style={
                  webFull && fullFrame && fullFrame.scale < 1
                    ? {
                        width: DY_WIDE,
                        height: fullFrame.height / fullFrame.scale,
                        transform: `scale(${fullFrame.scale})`,
                        transformOrigin: 'top left',
                      }
                    : undefined
                }
                data-douyin-player
              />
            </div>
            <div className='mt-3 flex flex-wrap items-center justify-between gap-2'>
              <span className='min-w-0 truncate text-sm text-gray-300'>
                {playing.drama.name} · 第 {episode.ep || playing.index + 1} 集
              </span>
              <div className='flex flex-wrap justify-center gap-2'>
                <button
                  disabled={playing.index === 0}
                  onClick={() => play(playing.drama, playing.index - 1)}
                  className={button}
                >
                  上一集
                </button>
                <button
                  disabled={playing.index >= playing.drama.episodes.length - 1}
                  onClick={() => play(playing.drama, playing.index + 1)}
                  className={button}
                  data-douyin-next
                >
                  下一集
                </button>
                <button
                  onClick={() => setWebFull((v) => !v)}
                  className={
                    webFull
                      ? `${button} !bg-green-600 hover:!bg-green-500`
                      : button
                  }
                  title={webFull ? '退出网页全屏（Esc）' : '网页全屏'}
                  data-web-full-toggle
                >
                  {webFull ? '⤡ 退出全屏' : '⤢ 网页全屏'}
                </button>
                {webFull && portrait && (
                  <button
                    onClick={() => setRotate((v) => !v)}
                    className={button}
                    title='横式影片用横向，直式影片用直向'
                    data-douyin-rotate
                  >
                    {rotate ? '↺ 直向' : '↻ 横向'}
                  </button>
                )}
                <button onClick={close} className={button}>
                  关闭
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
