'use client';

import { useEffect, useRef, useState } from 'react';

import {
  type NewsLive,
  NEWS_CHANNELS,
  newsEmbedUrl,
} from '@/lib/news-channels';

import PageLayout from '@/components/PageLayout';

/** 上次看哪一台，下次打开直接播那台（每台装置各自记） */
const LAST_KEY = 'moontv_news_last';

/** 还没查到直播影片前先用频道清单，按了也能播（交给 YouTube 挑频道的直播） */
const PLACEHOLDER: NewsLive[] = NEWS_CHANNELS.map((c) => ({
  ...c,
  videoId: '',
  title: '',
  live: false,
}));

function readLast(): string {
  try {
    return localStorage.getItem(LAST_KEY) ?? '';
  } catch {
    return '';
  }
}

export default function NewsPage() {
  const [channels, setChannels] = useState<NewsLive[]>(PLACEHOLDER);
  const [activeKey, setActiveKey] = useState('');
  // 第一次查完（不论成功失败）才放播放器：频道直播网址（没有影片 ID 时用的）不会自动开播
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setActiveKey(readLast() || NEWS_CHANNELS[0].key);
    let alive = true;
    const load = () =>
      fetch('/api/news', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { channels?: NewsLive[] } | null) => {
          if (alive && d?.channels?.length) setChannels(d.channels);
        })
        .catch(() => undefined)
        .finally(() => alive && setReady(true));
    load();
    // 节目换了直播影片也会换；只更新清单上的标题，正在播的不打断
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const active = channels.find((c) => c.key === activeKey);
  // 播放器只在换台时换网址；清单定时更新拿到新影片 ID 也不重新载入，免得看到一半被打断
  const [embed, setEmbed] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (ready && active && embed?.key !== active.key) {
      setEmbed({ key: active.key, url: newsEmbedUrl(active) });
    }
  }, [ready, active, embed]);

  const playerBoxRef = useRef<HTMLDivElement>(null);
  const choose = (key: string) => {
    setActiveKey(key);
    // 手机上台名在下面，换台后捲回播放器，不然看不到换了
    playerBoxRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
    try {
      localStorage.setItem(LAST_KEY, key);
    } catch {
      // 无痕模式存不了就算了
    }
  };

  return (
    <PageLayout activePath='/news'>
      <div className='px-4 py-4 sm:px-10 sm:py-8'>
        <div className='mb-4'>
          <h1 className='text-2xl font-bold text-gray-900 dark:text-gray-100'>
            新闻台
          </h1>
          <p className='mt-1 text-sm text-gray-500 dark:text-gray-400'>
            台湾各家电视台的 YouTube 官方 24 小时直播，点台名就换台
          </p>
        </div>

        <div className='mx-auto max-w-5xl'>
          <div
            ref={playerBoxRef}
            className='aspect-video w-full scroll-mt-4 overflow-hidden rounded-xl bg-black'
          >
            {embed && (
              <iframe
                key={embed.url}
                src={embed.url}
                title={active?.name ?? '新闻直播'}
                className='h-full w-full'
                allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
                allowFullScreen
                data-news-player
              />
            )}
          </div>
          {active && (
            <p className='mt-2 line-clamp-2 text-sm text-gray-700 dark:text-gray-300'>
              <span className='font-bold'>{active.name}</span>
              {active.title && ` · ${active.title}`}
            </p>
          )}

          <div className='mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'>
            {channels.map((c) => {
              const on = c.key === activeKey;
              return (
                <button
                  key={c.key}
                  onClick={() => choose(c.key)}
                  className={`overflow-hidden rounded-lg text-left ring-2 transition ${
                    on
                      ? 'ring-green-500'
                      : 'ring-transparent hover:ring-gray-300 dark:hover:ring-gray-600'
                  } bg-gray-100 dark:bg-gray-800`}
                  data-news-channel={c.key}
                >
                  <div className='relative aspect-video bg-gray-300 dark:bg-gray-700'>
                    {c.videoId && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`}
                        alt=''
                        loading='lazy'
                        className='h-full w-full object-cover'
                      />
                    )}
                    {c.live && (
                      <span className='absolute left-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white'>
                        LIVE
                      </span>
                    )}
                  </div>
                  <div className='p-2'>
                    <div className='text-sm font-bold text-gray-900 dark:text-gray-100'>
                      {c.name}
                    </div>
                    <div className='mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400'>
                      {c.title || (c.videoId ? '' : '点了直接看直播')}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </PageLayout>
  );
}
