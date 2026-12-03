/**
 * 「新闻台」分页：台湾各家电视台在 YouTube 的官方 24 小时直播，用官方嵌入播放器播。
 * 频道 ID 2026-12-03 实测过（都在直播、都允许嵌入）。要加台就在这里加一行。
 */
export interface NewsChannel {
  key: string;
  name: string;
  channelId: string;
}

export const NEWS_CHANNELS: NewsChannel[] = [
  { key: 'tvbs', name: 'TVBS 新闻', channelId: 'UC5nwNW4KdC0SzrhF9BXEYOQ' },
  { key: 'set', name: '三立新闻', channelId: 'UC2TuODJhC03pLgd6MpWP0iw' },
  { key: 'ftv', name: '民视新闻', channelId: 'UC2VmWn8dAqkzlQqvy02E1PA' },
  { key: 'ebc', name: '东森新闻', channelId: 'UCR3asjvr_WAaxwJYEDV_Bfw' },
  { key: 'cti', name: '中天新闻', channelId: 'UCpu3bemTQwAU8PqM4kJdoEQ' },
  { key: 'ttv', name: '台视新闻', channelId: 'UC8ROUUjHzEQm-ndb69CX8Ww' },
  { key: 'ctv', name: '中视新闻', channelId: 'UCmH4q-YjeazayYCVHHkGAMA' },
  { key: 'cts', name: '华视新闻', channelId: 'UCDCJyLpbfgeVE9iZiEam-Kg' },
  { key: 'pts', name: '公视新闻', channelId: 'UCexpzYDEnfmAvPSfG4xbcjA' },
  { key: 'mnews', name: '镜新闻', channelId: 'UC4LjkybVKXCDlneVXlKAbmw' },
  { key: 'global', name: '寰宇新闻', channelId: 'UCp2f7tGJGN6R9Muxipem8Nw' },
  { key: 'ebcfn', name: '东森财经', channelId: 'UCuzqko_GKcj9922M1gUo__w' },
  { key: 'ustv', name: '非凡新闻', channelId: 'UCYIVkruUoN04UjV9pkBTswg' },
];

export interface NewsLive {
  key: string;
  name: string;
  channelId: string;
  /** 现在在播的那一支；查不到是空字串（前端改用 live_stream?channel= 让 YouTube 自己挑） */
  videoId: string;
  title: string;
  live: boolean;
  /** 查不到影片时的原因（http 状态、逾时、页面里找不到），除错用 */
  why?: string;
}

function unescapeJson(s: string): string {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s;
  }
}

/** 从频道 /live 页面取出现在直播的影片 */
export function parseLivePage(html: string): {
  videoId: string;
  title: string;
  live: boolean;
} {
  // 不同地区拿到的页面不一样：Railway 机房 IP 会拿到「要登入」的版本，
  // 没有 canonical 也没有 videoDetails，只剩 currentVideoEndpoint 等几个地方有影片 ID
  const patterns = [
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/,
    /"videoDetails":\{"videoId":"([\w-]{11})"/,
    /"currentVideoEndpoint":\{.{0,400}?"videoId":"([\w-]{11})"/,
    /"liveStreamabilityRenderer":\{"videoId":"([\w-]{11})"/,
    /oembed\?format=json&amp;url=https%3A%2F%2Fwww\.youtube\.com%2Fwatch%3Fv%3D([\w-]{11})/,
  ];
  let videoId = '';
  for (const re of patterns) {
    const m = re.exec(html);
    if (m) {
      videoId = m[1];
      break;
    }
  }
  const raw =
    /"videoDetails":\{"videoId":"[\w-]{11}","title":"((?:[^"\\]|\\.)*)"/.exec(
      html
    )?.[1];
  return {
    videoId,
    title: raw ? unescapeJson(raw) : '',
    // 页面版本不同，有的写 isLiveNow、有的只有 isLive
    live: videoId !== '' && /"isLive(?:Now)?":true/.test(html),
  };
}

/** 嵌入播放器网址：有影片 ID 就播那支，没有就交给 YouTube 挑这个频道的直播 */
export function newsEmbedUrl(ch: { videoId: string; channelId: string }) {
  // enablejsapi：播放器才会回报错误（被版权方禁止嵌入时要改显示「到 YouTube 看」）
  const q = 'autoplay=1&playsinline=1&rel=0&enablejsapi=1';
  return ch.videoId
    ? `https://www.youtube.com/embed/${ch.videoId}?${q}`
    : `https://www.youtube.com/embed/live_stream?channel=${ch.channelId}&${q}`;
}

/**
 * YouTube 播放器回报的错误码。101／150／152／153 都是「这支不能在别的网站播」
 * （例如台视的 24 小时台被版权方限制），2／5／100 是影片坏了或不见了。
 * 不是错误讯息回 null。
 */
export function ytErrorCode(data: unknown): number | null {
  let msg: { event?: unknown; info?: unknown };
  try {
    msg = typeof data === 'string' ? JSON.parse(data) : (data as typeof msg);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object' || msg.event !== 'onError') return null;
  return typeof msg.info === 'number' ? msg.info : null;
}
