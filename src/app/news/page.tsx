'use client';

import { useEffect, useRef, useState } from 'react';

import {
  type NewsLive,
  NEWS_CHANNELS,
  newsEmbedUrl,
  ytErrorCode,
  ytPlayerInfo,
} from '@/lib/news-channels';

import PageLayout from '@/components/PageLayout';

/** 预告的开播时间，例如「今天 23:00」「12/4 20:00」 */
function startLabel(sec: number): string {
  const d = new Date(sec * 1000);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
  const today = new Date();
  return d.toDateString() === today.toDateString()
    ? `今天 ${hm}`
    : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 上次看哪一台，下次打开直接播那台（每台装置各自记） */
const LAST_KEY = 'moontv_news_last';

/** 有声自动播放等多久没播起来，就改静音播 */
const AUTOPLAY_WAIT_MS = 4000;

/** 这几个错误码是「版权方不准在别的网站播」，只能去 YouTube 看 */
const EMBED_BLOCKED = new Set([101, 150, 152, 153]);

function watchUrl(c: { videoId: string; channelId: string }): string {
  return c.videoId
    ? `https://www.youtube.com/watch?v=${c.videoId}`
    : `https://www.youtube.com/channel/${c.channelId}/live`;
}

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
    // 记住的台可能已经拿掉（例如台视），就从第一台开始
    const last = readLast();
    setActiveKey(
      NEWS_CHANNELS.some((c) => c.key === last) ? last : NEWS_CHANNELS[0].key
    );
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

  // 播不了的直播（记网址，同一台换了节目影片不同就再试一次）
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set());
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // 手机浏览器不准「有声音的自动播放」：几秒内没播起来就改静音播，画面上放「开声音」按钮
  const [muted, setMuted] = useState(false);
  const ytCommand = (func: string, args: unknown[] = []) =>
    iframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: 'command', func, args }),
      '*'
    );
  useEffect(() => {
    if (!embed) return;
    const url = embed.url;
    let heard = false;
    let playing = false;
    setMuted(false);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      heard = true;
      const code = ytErrorCode(e.data);
      if (code !== null && EMBED_BLOCKED.has(code)) {
        setBlocked((cur) => new Set(cur).add(url));
        return;
      }
      const info = ytPlayerInfo(e.data);
      if (!info) return;
      if (info.state === 1) playing = true;
      if (info.muted !== null) setMuted(info.muted);
    };
    window.addEventListener('message', onMessage);
    // 要先丢一句 listening，播放器才会回报（包括错误）；它什么时候准备好不一定，每半秒丢一次
    let tries = 0;
    const timer: ReturnType<typeof setInterval> = setInterval(() => {
      if (heard || ++tries > 40) return clearInterval(timer);
      iframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'listening', id: 'news', channel: 'widget' }),
        '*'
      );
    }, 500);
    const fallback = setTimeout(() => {
      if (playing) return;
      ytCommand('mute');
      ytCommand('playVideo');
      setMuted(true);
    }, AUTOPLAY_WAIT_MS);
    return () => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
      clearTimeout(fallback);
    };
  }, [embed]);
  const unmute = () => {
    ytCommand('unMute');
    ytCommand('setVolume', [100]);
    ytCommand('playVideo');
    setMuted(false);
  };
  const embedBlocked = !!embed && blocked.has(embed.url);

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

  const renderCard = (c: NewsLive) => {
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
          {blocked.has(newsEmbedUrl(c)) && (
            <span className='absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white'>
              要到 YouTube 看
            </span>
          )}
          {c.live && (
            <span className='absolute left-1.5 top-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white'>
              LIVE
            </span>
          )}
          {!c.live && !!c.startsAt && (
            <span className='absolute left-1.5 top-1.5 rounded bg-gray-900/80 px-1.5 py-0.5 text-[10px] font-bold text-white'>
              {startLabel(c.startsAt)} 开播
            </span>
          )}
        </div>
        <div className='p-2'>
          <div className='text-sm font-bold text-gray-900 dark:text-gray-100'>
            {c.name}
          </div>
          <div className='mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400'>
            {c.live || !ready
              ? c.title
              : `${
                  c.startsAt ? `${startLabel(c.startsAt)} 开播` : '现在没有直播'
                }${c.title ? `・${c.title}` : ''}`}
          </div>
        </div>
      </button>
    );
  };

  return (
    <PageLayout activePath='/news'>
      <div className='px-4 py-4 sm:px-10 sm:py-8'>
        <div className='mb-4'>
          <h1 className='text-2xl font-bold text-gray-900 dark:text-gray-100'>
            新闻台
          </h1>
          <p className='mt-1 text-sm text-gray-500 dark:text-gray-400'>
            台湾各家电视台和政论节目的 YouTube 官方直播，点一下就换台
          </p>
        </div>

        <div className='mx-auto max-w-5xl'>
          <div
            ref={playerBoxRef}
            className='relative aspect-video w-full scroll-mt-4 overflow-hidden rounded-xl bg-black'
          >
            {embed && embedBlocked && active && (
              <div
                className='flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-white'
                data-news-blocked
              >
                <p className='text-lg font-bold'>
                  {active.name}不让在别的网站播这个直播
                </p>
                <p className='text-sm text-gray-300'>
                  这是电视台在 YouTube 上的设定，我们这边改不了，要到 YouTube 看
                </p>
                <a
                  href={watchUrl(active)}
                  target='_blank'
                  rel='noopener noreferrer'
                  className='rounded-full bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-500'
                >
                  ▶ 到 YouTube 看{active.name}
                </a>
              </div>
            )}
            {embed && !embedBlocked && (
              <iframe
                ref={iframeRef}
                key={embed.url}
                src={embed.url}
                title={active?.name ?? '新闻直播'}
                className='h-full w-full'
                allow='autoplay; encrypted-media; picture-in-picture; fullscreen'
                allowFullScreen
                data-news-player
              />
            )}
            {embed && !embedBlocked && muted && (
              <button
                type='button'
                onClick={unmute}
                className='absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-red-600 px-5 py-2.5 text-base font-bold text-white shadow-lg hover:bg-red-500'
                data-news-unmute
              >
                🔊 点一下开声音
              </button>
            )}
          </div>
          {active && (
            <p className='mt-2 line-clamp-2 text-sm text-gray-700 dark:text-gray-300'>
              <span className='font-bold'>{active.name}</span>
              {!active.live && ready && (
                <span className='ml-1 text-amber-600 dark:text-amber-400'>
                  {active.startsAt
                    ? `（${startLabel(active.startsAt)} 开播）`
                    : '（现在没有直播）'}
                </span>
              )}
              {active.title && ` · ${active.title}`}
            </p>
          )}

          {(
            [
              ['news', '新闻台'],
              ['talk', '政论节目'],
            ] as const
          ).map(([group, label]) => {
            // 政论节目多半只在播出时段才有直播：正在播的排前面
            const list = channels
              .filter((c) => c.group === group)
              .sort((a, b) =>
                group === 'talk' ? Number(b.live) - Number(a.live) : 0
              );
            return (
              <section key={group} className='mt-6'>
                <h2 className='mb-3 text-lg font-bold text-gray-800 dark:text-gray-200'>
                  {label}
                </h2>
                <div className='grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'>
                  {list.map(renderCard)}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </PageLayout>
  );
}
