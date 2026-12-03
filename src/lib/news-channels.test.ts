import {
  newsEmbedUrl,
  parseLivePage,
  ytErrorCode,
  ytPlayerInfo,
} from './news-channels';

describe('parseLivePage', () => {
  it('取出直播中的影片与标题', () => {
    const html =
      '<link rel="canonical" href="https://www.youtube.com/watch?v=pCrix0jMxaI">' +
      '"videoDetails":{"videoId":"pCrix0jMxaI","title":"🔴LIVE \\"整点\\"新闻"' +
      '"isLiveNow":true';
    expect(parseLivePage(html)).toEqual({
      videoId: 'pCrix0jMxaI',
      title: '🔴LIVE "整点"新闻',
      live: true,
      startsAt: 0,
    });
  });

  it('只有 isLive 也算直播；isLiveContent 不算', () => {
    const page =
      '<link rel="canonical" href="https://www.youtube.com/watch?v=pCrix0jMxaI">';
    expect(parseLivePage(page + '"isLive":true').live).toBe(true);
    expect(parseLivePage(page + '"isLiveContent":true').live).toBe(false);
  });

  it('没有 canonical 时从 videoDetails 取影片 ID', () => {
    const html =
      '"videoDetails":{"videoId":"XzugacEXwRs","title":"东森"' +
      '"isLive":true';
    expect(parseLivePage(html)).toEqual({
      videoId: 'XzugacEXwRs',
      title: '东森',
      live: true,
      startsAt: 0,
    });
  });

  it('「要登入」版本：从 currentVideoEndpoint 取，不会拿到推荐影片', () => {
    const html =
      '"videoId":"V1p33hqPrUk"' +
      '"currentVideoEndpoint":{"clickTrackingParams":"x","commandMetadata":{"webCommandMetadata":{"url":"/watch?v=pCrix0jMxaI"}},"watchEndpoint":{"videoId":"pCrix0jMxaI"}}' +
      '"playabilityStatus":{"status":"LOGIN_REQUIRED"}"isLive":true';
    expect(parseLivePage(html)).toEqual({
      videoId: 'pCrix0jMxaI',
      title: '',
      live: true,
      startsAt: 0,
    });
  });

  it('还没开播的预告不算直播，带开播时间', () => {
    const html =
      '"videoDetails":{"videoId":"iKiP4e0XG48","title":"57"' +
      '"isLive":true"isUpcoming":true"scheduledStartTime":"1796310000"';
    expect(parseLivePage(html)).toMatchObject({
      videoId: 'iKiP4e0XG48',
      live: false,
      startsAt: 1796310000,
    });
  });

  it('频道没在直播（页面不是影片）', () => {
    expect(parseLivePage('<html>channel page</html>')).toEqual({
      videoId: '',
      title: '',
      live: false,
      startsAt: 0,
    });
  });
});

describe('newsEmbedUrl', () => {
  it('有影片 ID 就播那支', () => {
    expect(
      newsEmbedUrl({ videoId: 'pCrix0jMxaI', channelId: 'UCx' })
    ).toContain('/embed/pCrix0jMxaI?');
  });
  it('没有就用频道直播', () => {
    expect(newsEmbedUrl({ videoId: '', channelId: 'UCabc' })).toContain(
      '/embed/live_stream?channel=UCabc&'
    );
  });
});

describe('ytErrorCode', () => {
  it('读出错误码', () => {
    expect(ytErrorCode('{"event":"onError","info":150}')).toBe(150);
    expect(ytErrorCode({ event: 'onError', info: 101 })).toBe(101);
  });
  it('其他讯息或看不懂的回 null', () => {
    expect(ytErrorCode('{"event":"infoDelivery","info":{}}')).toBeNull();
    expect(ytErrorCode('not json')).toBeNull();
    expect(ytErrorCode(null)).toBeNull();
  });
});

describe('ytPlayerInfo', () => {
  it('读出播放状态和静音', () => {
    expect(
      ytPlayerInfo(
        '{"event":"infoDelivery","info":{"playerState":1,"muted":true}}'
      )
    ).toEqual({ state: 1, muted: true });
    expect(ytPlayerInfo({ event: 'onStateChange', info: 2 })).toEqual({
      state: 2,
      muted: null,
    });
  });
  it('没有相关资讯回 null', () => {
    expect(
      ytPlayerInfo('{"event":"infoDelivery","info":{"volume":5}}')
    ).toBeNull();
    expect(ytPlayerInfo('x')).toBeNull();
  });
});
