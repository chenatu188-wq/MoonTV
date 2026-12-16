/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import type Artplayer from 'artplayer';
import React from 'react';

import MobilePlayerFrame from './MobilePlayerFrame';

it('影片仍在載入時，允許手機使用者手動開始播放', () => {
  const video = document.createElement('video');
  const play = jest.spyOn(video, 'play').mockResolvedValue(undefined);
  const playerRef = { current: { video } as Artplayer };
  render(
    <MobilePlayerFrame playerRef={playerRef} streamKey='test' loading>
      {null}
    </MobilePlayerFrame>
  );
  expect(screen.getByRole('button', { name: '快進 10 秒' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  expect(play).toHaveBeenCalledTimes(1);
});

it('保留直式畫面空間並讓手機快速快轉、倒退、切換倍速與全螢幕', () => {
  const playerRef = { current: null as Artplayer | null };
  render(
    <MobilePlayerFrame playerRef={playerRef} streamKey='test'>
      <video data-testid='video' />
    </MobilePlayerFrame>
  );
  const video = screen.getByTestId('video') as HTMLVideoElement;
  const forward = screen.getByRole('button', { name: '快進 10 秒' });
  expect(forward).toBeDisabled();
  const player = { video, playbackRate: 1, fullscreenWeb: false };
  playerRef.current = player as Artplayer;
  Object.defineProperties(video, {
    readyState: { value: 1 },
    duration: { value: 45 },
    videoHeight: { value: 1920 },
    videoWidth: { value: 1080 },
  });
  fireEvent.loadedMetadata(video);
  expect(video.parentElement?.className).toContain('155vw');
  video.currentTime = 40;
  fireEvent.click(forward);
  expect(video.currentTime).toBe(45);
  video.currentTime = 5;
  fireEvent.click(screen.getByRole('button', { name: '倒退 10 秒' }));
  expect(video.currentTime).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: '切換倍速，目前 1 倍' }));
  expect(player.playbackRate).toBe(1.25);
  fireEvent.click(screen.getByRole('button', { name: '全螢幕' }));
  expect(player.fullscreenWeb).toBe(true);
});

it('倍速可一路切到 2.5、3 倍再回到 1 倍', () => {
  const playerRef = { current: null as Artplayer | null };
  render(
    <MobilePlayerFrame playerRef={playerRef} streamKey='test'>
      <video data-testid='video' />
    </MobilePlayerFrame>
  );
  const video = screen.getByTestId('video') as HTMLVideoElement;
  const player = { video, playbackRate: 2, fullscreenWeb: false };
  playerRef.current = player as Artplayer;
  Object.defineProperties(video, {
    readyState: { value: 1 },
    duration: { value: 45 },
  });
  fireEvent.loadedMetadata(video);
  const button = screen.getByRole('button', { name: /切換倍速/ });
  for (const rate of [2.5, 3, 1]) {
    fireEvent.click(button);
    expect(player.playbackRate).toBe(rate);
  }
});
