import { hasDisguisedSegments } from './hls-disguise';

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
