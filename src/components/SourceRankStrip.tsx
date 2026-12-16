/* eslint-disable @next/next/no-img-element */
'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { takeOverClick } from '@/lib/link-click';

import HScroll from '@/components/HScroll';
import StarLaterButton from '@/components/StarLaterButton';

export interface RankItem {
  id: string;
  title: string;
  poster: string;
  source: string;
  source_name: string;
  /** 上架時間，Unix 秒 */
  added: number;
  hits?: number;
  year?: string;
}

/** Unix 秒 → 台北時間的「10/09」 */
function shortDate(sec: number): string {
  if (!sec) return '';
  const d = new Date((sec + 8 * 3600) * 1000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

/**
 * 來源榜單：最新上架榜／熱門榜（熱門只在點擊數可信時才有）。彩虹頻道和一般分區共用。
 * endpoint + query 決定看哪個範圍：彩虹頻道是 region=地區 或 source=單一片源，
 * 一般分區是 /api/browse/latest 的 category=分區&source=片源。
 * 榜單抓不到或是空的就整塊不顯示，不影響下面的瀏覽。
 */
export default function SourceRankStrip({
  title,
  query,
  enabled,
  latestHint,
  showSource = true,
  lazy = false,
  endpoint = '/api/adult/latest',
  portrait = false,
  onMore,
  playHref,
  starLater = false,
  carryToPlay = false,
  initialTab = 'latest',
  currentKey,
}: {
  title: string;
  query: string;
  enabled: boolean;
  latestHint: string;
  /** 單一片源的榜單每格都是同一個來源，不用再寫 */
  showSource?: boolean;
  /** 一頁排很多列時用：捲到附近才去抓，還沒抓到先佔位 */
  lazy?: boolean;
  endpoint?: string;
  /** 一般分區的海報是直的；彩虹頻道的縮圖是橫的 */
  portrait?: boolean;
  /** 有給的話標題旁多一顆「看全部」 */
  onMore?: () => void;
  /** 每格要连到的播放页；做成真的连结，右键才能「在新分页开启」 */
  playHref: (it: RankItem) => string;
  /** 每格右上角放 ☆，收藏起来日后再看 */
  starLater?: boolean;
  /**
   * 点进播放页时把「哪个榜、哪个分页」带过去（rank、rtab 参数），
   * 播放页下方才能再列出同一个榜，看完一支直接点下一支
   */
  carryToPlay?: boolean;
  initialTab?: 'latest' | 'hot';
  /** 播放页用：正在播的那支（source-id），标「播放中」、点了不动 */
  currentKey?: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'latest' | 'hot'>(initialTab);
  const [ranks, setRanks] = useState<{
    latest: RankItem[];
    hot: RankItem[];
  } | null>(null);

  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(!lazy);
  const [done, setDone] = useState(false);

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
    if (!enabled || !near) return;
    let stale = false; // 切到別的範圍後，舊範圍晚到的結果不要蓋上來
    setRanks(null);
    setDone(false);
    setTab(initialTab);
    fetch(`${endpoint}?${query}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!stale && d?.latest)
          setRanks({ latest: d.latest, hot: d.hot ?? [] });
      })
      .catch(() => undefined)
      .finally(() => !stale && setDone(true));
    return () => {
      stale = true;
    };
    // initialTab 只在第一次载入用，之后切分页不要重抓
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint, query, enabled, near]);

  if (!ranks || ranks.latest.length === 0) {
    // 還沒抓完先佔位（不然捲不到它，也就永遠不會去抓）；抓完是空的才整列拿掉
    if (!lazy || done) return null;
    return (
      <div ref={ref}>
        <h2 className='mb-2 text-base font-bold text-gray-800 dark:text-white'>
          {title}
        </h2>
        <div className='h-36 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800' />
      </div>
    );
  }
  const items = ranks[tab];
  const hrefOf = (it: RankItem) =>
    carryToPlay
      ? `${playHref(it)}&rank=${encodeURIComponent(query)}&rtab=${tab}`
      : playHref(it);

  return (
    <div ref={ref} data-rank-strip={query}>
      <div className='mb-2 flex flex-wrap items-center gap-2'>
        <h2 className='text-base font-bold text-gray-800 dark:text-white'>
          {title}
        </h2>
        {(
          [
            { key: 'latest', name: '最新上架榜', n: ranks.latest.length },
            { key: 'hot', name: '熱門榜', n: ranks.hot.length },
          ] as { key: 'latest' | 'hot'; name: string; n: number }[]
        )
          .filter((t) => t.n > 0)
          .map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1 rounded-full text-sm ${
                tab === t.key
                  ? 'bg-rose-500 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
              }`}
            >
              {t.name}
            </button>
          ))}
        <span className='text-xs text-gray-500 dark:text-gray-400'>
          {tab === 'latest' ? latestHint : '依本月點擊數排名，點了直接播'}
        </span>
        {onMore && (
          <button
            onClick={onMore}
            className='text-xs text-rose-500 hover:underline'
          >
            看全部 ›
          </button>
        )}
      </div>
      <HScroll
        resetKey={`${query}:${tab}:${items.length}`}
        arrowTop={portrait ? '4.5rem' : '2.75rem'}
      >
        {items.map((it, i) => {
          const isCurrent = currentKey === `${it.source}-${it.id}`;
          return (
            <a
              key={`${it.source}-${it.id}`}
              href={hrefOf(it)}
              onClick={(e) => {
                if (isCurrent) {
                  e.preventDefault();
                  return;
                }
                if (!takeOverClick(e)) return;
                // 在播放页里换片要整页重载，播放器才会重建（router.push 不会 unmount）
                if (currentKey !== undefined) window.location.href = hrefOf(it);
                else router.push(hrefOf(it));
              }}
              className={`group shrink-0 text-left ${
                portrait ? 'w-28' : 'w-44'
              } ${isCurrent ? 'cursor-default' : ''}`}
              aria-current={isCurrent || undefined}
              data-rank
            >
              <div
                className={`relative overflow-hidden rounded-lg bg-gray-200 dark:bg-gray-800 ${
                  portrait ? 'aspect-[5/7]' : 'aspect-video'
                } ${isCurrent ? 'ring-2 ring-green-500' : ''}`}
              >
                {it.poster && (
                  <img
                    src={it.poster}
                    alt={it.title}
                    loading='lazy'
                    referrerPolicy='no-referrer'
                    className='h-full w-full object-cover transition-transform duration-300 group-hover:scale-105'
                  />
                )}
                <span className='absolute left-0 top-0 rounded-br-lg bg-rose-500 px-1.5 py-0.5 text-xs font-bold text-white'>
                  {tab === 'latest' ? shortDate(it.added) : i + 1}
                </span>
                {isCurrent && (
                  <span className='absolute bottom-1 left-1 rounded bg-green-500 px-1.5 py-0.5 text-[10px] text-white'>
                    播放中
                  </span>
                )}
                {starLater && (
                  <StarLaterButton
                    source={it.source}
                    id={it.id}
                    title={it.title}
                    poster={it.poster}
                    sourceName={it.source_name}
                    year={it.year}
                    query={it.title}
                    className='right-1 top-1'
                  />
                )}
              </div>
              <div className='mt-1 line-clamp-2 text-xs font-medium text-gray-900 dark:text-gray-100'>
                {it.title}
              </div>
              <div className='truncate text-xs text-gray-500 dark:text-gray-400'>
                {[
                  tab === 'hot' && it.hits ? `${it.hits} 次點擊` : '',
                  showSource ? it.source_name : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </a>
          );
        })}
      </HScroll>
    </div>
  );
}
