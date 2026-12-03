import { qualityFromSize } from './utils';

describe('qualityFromSize', () => {
  it('直式短剧依短边算', () => {
    expect(qualityFromSize(1080, 1920)).toBe('1080p');
    expect(qualityFromSize(1920, 1080)).toBe('1080p');
    expect(qualityFromSize(1854, 1000)).toBe('720p');
    expect(qualityFromSize(0, 0)).toBe('未知');
  });
});
