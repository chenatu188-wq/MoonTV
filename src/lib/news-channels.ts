/**
 * 「新闻台」分页：台湾各家电视台在 YouTube 的官方 24 小时直播，用官方嵌入播放器播。
 * 频道 ID 2026-12-03 实测过（都在直播、都允许嵌入）。要加台就在这里加一行。
 */
export interface NewsChannel {
  key: string;
  name: string;
  channelId: string;
  /** news：新闻台（多半 24 小时）；talk：政论节目（播出时段才有直播） */
  group: 'news' | 'talk';
}

export const NEWS_CHANNELS: NewsChannel[] = [
  // 台视（UC8ROUUjHzEQm-ndb69CX8Ww）2026-12-03 拿掉：24 小时台被版权方禁止嵌入
  {
    key: 'tvbs',
    name: 'TVBS 新闻',
    channelId: 'UC5nwNW4KdC0SzrhF9BXEYOQ',
    group: 'news',
  },
  {
    key: 'set',
    name: '三立新闻',
    channelId: 'UC2TuODJhC03pLgd6MpWP0iw',
    group: 'news',
  },
  {
    key: 'ftv',
    name: '民视新闻',
    channelId: 'UC2VmWn8dAqkzlQqvy02E1PA',
    group: 'news',
  },
  {
    key: 'ebc',
    name: '东森新闻',
    channelId: 'UCR3asjvr_WAaxwJYEDV_Bfw',
    group: 'news',
  },
  {
    key: 'cti',
    name: '中天新闻',
    channelId: 'UCpu3bemTQwAU8PqM4kJdoEQ',
    group: 'news',
  },
  {
    key: 'ctv',
    name: '中视新闻',
    channelId: 'UCmH4q-YjeazayYCVHHkGAMA',
    group: 'news',
  },
  {
    key: 'cts',
    name: '华视新闻',
    channelId: 'UCDCJyLpbfgeVE9iZiEam-Kg',
    group: 'news',
  },
  {
    key: 'pts',
    name: '公视新闻',
    channelId: 'UCexpzYDEnfmAvPSfG4xbcjA',
    group: 'news',
  },
  {
    key: 'mnews',
    name: '镜新闻',
    channelId: 'UC4LjkybVKXCDlneVXlKAbmw',
    group: 'news',
  },
  {
    key: 'global',
    name: '寰宇新闻',
    channelId: 'UCp2f7tGJGN6R9Muxipem8Nw',
    group: 'news',
  },
  {
    key: 'ebcfn',
    name: '东森财经',
    channelId: 'UCuzqko_GKcj9922M1gUo__w',
    group: 'news',
  },
  {
    key: 'ustv',
    name: '非凡新闻',
    channelId: 'UCYIVkruUoN04UjV9pkBTswg',
    group: 'news',
  },
  // 政论：两边都放。24 小时的排前面，其他只有播出时段才有直播
  {
    key: 'situation',
    name: '少康战情室',
    channelId: 'UCLZBXiS9ZrIXgKBs_SMfGBQ',
    group: 'talk',
  },
  {
    key: 'ftvforum',
    name: '民视赞夯',
    channelId: 'UCS3nuaXXw7nsiSzdJ5HJaoQ',
    group: 'talk',
  },
  {
    key: 'hotnews',
    name: '大新闻大爆卦',
    channelId: 'UCCqASHJXWs5_Lst_jWp40dw',
    group: 'talk',
  },
  {
    key: 'forward',
    name: '前进新台湾',
    channelId: 'UC9tnW2dpPDNc_aEOnhsRs4g',
    group: 'talk',
  },
  {
    key: 'khaikang',
    name: '头家来开讲',
    channelId: 'UCfdolM7txv3EcuhpLlKLYeQ',
    group: 'talk',
  },
  {
    key: 'taipai',
    name: '新台派上线',
    channelId: 'UCLG2sbIo3Rktb77h6q9yuDw',
    group: 'talk',
  },
  {
    key: 'tornado',
    name: '新闻龙卷风',
    channelId: 'UCMetIbaFeT7AzX1K_YOGEjA',
    group: 'talk',
  },
  {
    key: 'bao57',
    name: '57 爆新闻',
    channelId: 'UCUj9oqtKhwSfM6YWD3qyMnQ',
    group: 'talk',
  },
  {
    key: 'ctime',
    name: '关键时刻',
    channelId: 'UCKQVSNdzGBJSXaUmS4TOWww',
    group: 'talk',
  },
];

export interface NewsLive {
  key: string;
  name: string;
  channelId: string;
  group: 'news' | 'talk';
  /** 现在在播的那一支；查不到是空字串（前端改用 live_stream?channel= 让 YouTube 自己挑） */
  videoId: string;
  title: string;
  live: boolean;
  /** 还没开播的预告：几点开播（Unix 秒）；不是预告是 0 */
  startsAt?: number;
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
  startsAt: number;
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
  const upcoming = videoId !== '' && /"isUpcoming":true/.test(html);
  const raw =
    /"videoDetails":\{"videoId":"[\w-]{11}","title":"((?:[^"\\]|\\.)*)"/.exec(
      html
    )?.[1];
  return {
    videoId,
    title: raw ? unescapeJson(raw) : '',
    // 页面版本不同，有的写 isLiveNow、有的只有 isLive；还没开播的预告也写 isLive，要排除
    live: videoId !== '' && !upcoming && /"isLive(?:Now)?":true/.test(html),
    startsAt: upcoming
      ? Number(/"scheduledStartTime":"(\d+)"/.exec(html)?.[1] ?? 0)
      : 0,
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

/** YouTube 播放器回报的状态：播放状态（1 播放中）和是不是静音；看不懂回 null */
export function ytPlayerInfo(
  data: unknown
): { state: number | null; muted: boolean | null } | null {
  let msg: { event?: unknown; info?: unknown };
  try {
    msg = typeof data === 'string' ? JSON.parse(data) : (data as typeof msg);
  } catch {
    return null;
  }
  if (!msg || typeof msg !== 'object') return null;
  if (msg.event === 'onStateChange' && typeof msg.info === 'number') {
    return { state: msg.info, muted: null };
  }
  if (msg.event !== 'infoDelivery' || !msg.info || typeof msg.info !== 'object')
    return null;
  const info = msg.info as { playerState?: unknown; muted?: unknown };
  const state = typeof info.playerState === 'number' ? info.playerState : null;
  const muted = typeof info.muted === 'boolean' ? info.muted : null;
  return state === null && muted === null ? null : { state, muted };
}
