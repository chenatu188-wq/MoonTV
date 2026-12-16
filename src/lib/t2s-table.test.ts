import { toSimplifiedFull, toTraditionalRough } from './t2s-table';

describe('toSimplifiedFull', () => {
  it('转得动 cn-converter 漏掉的字', () => {
    expect(toSimplifiedFull('意外荒島')).toBe('意外荒岛');
    expect(toSimplifiedFull('雲上雙花')).toBe('云上双花');
    expect(toSimplifiedFull('萬妖圖錄傳')).toBe('万妖图录传');
  });

  it('简体与非中文不变', () => {
    expect(toSimplifiedFull('万妖图录传 S2 abc')).toBe('万妖图录传 S2 abc');
  });
});

describe('toTraditionalRough', () => {
  it('简体转繁体', () => {
    expect(toTraditionalRough('地宫蛇母')).toBe('地宮蛇母');
    expect(toTraditionalRough('云上双花')).toBe('雲上雙花');
  });

  it('有歧义的字不转、繁体不变', () => {
    expect(toTraditionalRough('干')).toBe('干');
    expect(toTraditionalRough('雲上雙花 S2')).toBe('雲上雙花 S2');
  });
});
