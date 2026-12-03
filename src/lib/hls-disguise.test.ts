import {
  fixPlaylist,
  hasDisguisedSegments,
  neededTargetDuration,
} from './hls-disguise';

describe('hasDisguisedSegments', () => {
  it('片段伪装成 jpeg／png 要认出来', () => {
    expect(
      hasDisguisedSegments('#EXTM3U\n#EXTINF:5,\n/videos/a/indexd8887.jpeg\n')
    ).toBe(true);
    expect(
      hasDisguisedSegments('#EXTINF:5,\nhttps://x.com/0001.PNG?t=1\n')
    ).toBe(true);
  });
  it('一般 ts 片段不算', () => {
    expect(
      hasDisguisedSegments('#EXTM3U\n#EXTINF:4.5,\nhttps://bf.x.com/A0rg.ts\n')
    ).toBe(false);
    expect(hasDisguisedSegments('#EXTINF:5,\n30c84.ts?hash=abc.jpg\n')).toBe(
      false
    );
  });
  it('空清单不算', () => {
    expect(hasDisguisedSegments('#EXTM3U\n')).toBe(false);
  });
});

const BAD =
  '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:5.848578,\nhttps://ad.com/index2.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:2.000000,\nhls/a.ts\n';

describe('neededTargetDuration', () => {
  it('插进来的广告比 TARGETDURATION 长', () => {
    expect(neededTargetDuration(BAD)).toBe(6);
  });
  it('合规格（四舍五入后没超过）回 0', () => {
    expect(
      neededTargetDuration('#EXT-X-TARGETDURATION:5\n#EXTINF:5.4,\na.ts\n')
    ).toBe(0);
  });
});

describe('fixPlaylist', () => {
  const px = (u: string) => `/api/hls-fix?url=${encodeURIComponent(u)}`;
  it('拉高 TARGETDURATION、相对网址补成绝对', () => {
    const out = fixPlaylist(BAD, 'https://v.com/x/index.m3u8', px);
    expect(out).toContain('#EXT-X-TARGETDURATION:6');
    expect(out).toContain('\nhttps://v.com/x/hls/a.ts');
    expect(out).toContain('\nhttps://ad.com/index2.ts');
  });
  it('多画质清单：子清单走 proxy', () => {
    const out = fixPlaylist(
      '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/a/hls/index.m3u8\n',
      'https://v.com/x/index.m3u8',
      px
    );
    expect(out).toContain(px('https://v.com/a/hls/index.m3u8'));
  });
  it('加密金钥网址补成绝对', () => {
    const out = fixPlaylist(
      '#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI="enc.key"\n#EXTINF:4,\na.ts\n',
      'https://v.com/x/index.m3u8',
      px
    );
    expect(out).toContain('URI="https://v.com/x/enc.key"');
  });
});
