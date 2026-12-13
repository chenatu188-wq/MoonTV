'use client';

import type Artplayer from 'artplayer';
import { Maximize, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

const mobileButton =
  'flex min-h-11 touch-manipulation flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-md bg-gray-800 px-0.5 text-xs font-medium text-white active:bg-gray-700 disabled:opacity-50';
const rates = [1, 1.25, 1.5, 2, 2.5, 3];

export default function MobilePlayerFrame({
  children,
  playerRef,
  streamKey,
  blocked = false,
  loading = false,
}: {
  children: ReactNode;
  playerRef: RefObject<Artplayer>;
  streamKey: string;
  blocked?: boolean;
  loading?: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [media, setMedia] = useState({
    portrait: false,
    ready: false,
    playing: false,
    rate: 1,
  });

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const sync = () => {
      const video = playerRef.current?.video;
      setMedia({
        portrait: !!video && video.videoHeight > video.videoWidth,
        ready: !!video && video.readyState >= 1,
        playing: !!video && !video.paused && !video.ended,
        rate: video?.playbackRate || 1,
      });
    };
    const events = [
      'emptied',
      'loadedmetadata',
      'resize',
      'play',
      'pause',
      'ended',
      'ratechange',
    ];
    events.forEach((event) => viewport.addEventListener(event, sync, true));
    sync();
    return () =>
      events.forEach((event) =>
        viewport.removeEventListener(event, sync, true)
      );
  }, [playerRef, streamKey]);

  const seek = (offset: number) => {
    const video = playerRef.current?.video;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0)
      return;
    video.currentTime = Math.max(
      0,
      Math.min(video.duration, video.currentTime + offset)
    );
  };

  const disabled = blocked || loading || !media.ready;
  return (
    <>
      <div
        ref={viewportRef}
        className={`relative w-full md:h-[300px] lg:h-full ${
          media.portrait ? 'h-[min(155vw,60svh)]' : 'h-[min(56.25vw,60svh)]'
        }`}
      >
        {children}
      </div>
      <div
        role='group'
        aria-label='手機播放控制'
        className='grid grid-cols-5 gap-1 rounded-b-xl bg-gray-950 p-2 md:hidden'
      >
        <button
          type='button'
          className={mobileButton}
          disabled={disabled}
          aria-label='倒退 10 秒'
          onClick={() => seek(-10)}
        >
          <RotateCcw size={15} aria-hidden='true' /> 10 秒
        </button>
        <button
          type='button'
          className={mobileButton}
          disabled={blocked || !streamKey}
          onClick={() => {
            const video = playerRef.current?.video;
            if (!video) return;
            // iOS 可能要先收到點擊，才會開始緩衝並送出 canplay。
            if (video.paused) void video.play().catch(() => undefined);
            else video.pause();
          }}
        >
          {media.playing ? (
            <Pause size={15} aria-hidden='true' />
          ) : (
            <Play size={15} aria-hidden='true' />
          )}
          {media.playing ? '暫停' : '播放'}
        </button>
        <button
          type='button'
          className={mobileButton}
          disabled={disabled}
          aria-label='快進 10 秒'
          onClick={() => seek(10)}
        >
          10 秒 <RotateCw size={15} aria-hidden='true' />
        </button>
        <button
          type='button'
          className={mobileButton}
          disabled={disabled}
          aria-label={`切換倍速，目前 ${media.rate} 倍`}
          onClick={() => {
            const player = playerRef.current;
            if (player)
              player.playbackRate =
                rates[(rates.indexOf(player.playbackRate) + 1) % rates.length];
          }}
        >
          {media.rate}×
        </button>
        <button
          type='button'
          className={mobileButton}
          disabled={disabled}
          onClick={() => {
            const player = playerRef.current;
            if (player) player.fullscreenWeb = true;
          }}
        >
          <Maximize size={15} aria-hidden='true' /> 全螢幕
        </button>
      </div>
    </>
  );
}
