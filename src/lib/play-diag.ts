/**
 * 播放诊断：开始播一个网址后 20 秒还没真的播起来（或播放器报错），
 * 就把走了哪条路、video 状态、事件顺序回报到 /api/play-diag。
 * 只有手机（触控装置）才回报，电脑不吵。
 */
const WAIT_MS = 20_000;

type Diag = {
  url: string;
  t0: number;
  events: string[];
  sent: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  video: HTMLVideoElement | null;
  cleanup: (() => void) | null;
};

let cur: Diag | null = null;

const VIDEO_EVENTS = [
  'loadstart',
  'loadedmetadata',
  'loadeddata',
  'canplay',
  'play',
  'playing',
  'waiting',
  'stalled',
  'suspend',
  'abort',
  'emptied',
  'error',
  'pause',
];

function isMobile(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints > 0 ||
      /iPhone|iPad|Android/.test(navigator.userAgent))
  );
}

function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return u.host + u.pathname.slice(0, 40);
  } catch {
    return url.slice(0, 60);
  }
}

function send(reason: string) {
  const d = cur;
  if (!d || d.sent) return;
  d.sent = true;
  const v = d.video;
  const err = v?.error;
  const body = JSON.stringify({
    reason,
    ua: navigator.userAgent,
    src: hostOf(d.url),
    mse: 'MediaSource' in window,
    mms: 'ManagedMediaSource' in window,
    native: v ? v.canPlayType('application/vnd.apple.mpegurl') : '',
    state: v
      ? {
          ready: v.readyState,
          net: v.networkState,
          t: Math.round(v.currentTime * 10) / 10,
          paused: v.paused,
          muted: v.muted,
          buffered: v.buffered.length
            ? `${v.buffered.start(0).toFixed(1)}-${v.buffered
                .end(v.buffered.length - 1)
                .toFixed(1)}`
            : '',
          error: err ? `${err.code} ${err.message}` : '',
          srcAttr: (v.currentSrc || v.getAttribute('src') || '').slice(0, 30),
          remote: v.disableRemotePlayback,
        }
      : null,
    events: d.events.slice(-60),
  });
  try {
    if (!navigator.sendBeacon?.('/api/play-diag', body)) {
      fetch('/api/play-diag', { method: 'POST', body, keepalive: true }).catch(
        () => undefined
      );
    }
  } catch {
    // ignore
  }
}

/** 记一笔事件（路径选择、hls.js 错误等） */
export function diagMark(msg: string) {
  if (!cur) return;
  cur.events.push(`${Date.now() - cur.t0}ms ${msg}`.slice(0, 160));
}

/** 开始追一个新网址（换集、换源都会重来） */
export function diagStart(video: HTMLVideoElement, url: string) {
  if (cur?.url === url && cur.video === video) return;
  diagStop();
  if (!isMobile()) return;
  const d: Diag = {
    url,
    t0: Date.now(),
    events: [],
    sent: false,
    timer: null,
    video,
    cleanup: null,
  };
  cur = d;
  const onEvent = (e: Event) => {
    diagMark(`v:${e.type} rs=${video.readyState}`);
    // 出错先别送：播放页会自动换方式重试，等 20 秒看最后结果
    if (e.type === 'error') diagMark(`v:error code=${video.error?.code}`);
  };
  const onTime = () => {
    if (video.currentTime > 0.5) diagStop();
  };
  VIDEO_EVENTS.forEach((n) => video.addEventListener(n, onEvent));
  video.addEventListener('timeupdate', onTime);
  d.cleanup = () => {
    VIDEO_EVENTS.forEach((n) => video.removeEventListener(n, onEvent));
    video.removeEventListener('timeupdate', onTime);
  };
  d.timer = setTimeout(() => send('no-progress-20s'), WAIT_MS);
}

export function diagStop() {
  if (!cur) return;
  if (cur.timer) clearTimeout(cur.timer);
  cur.cleanup?.();
  cur = null;
}
