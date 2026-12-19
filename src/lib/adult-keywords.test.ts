import {
  addPendingKeyword,
  applyPendingKeywords,
  clearPendingKeywords,
  listPendingKeywords,
  sanitizeKeyword,
  sanitizeKeywords,
  settleKeywords,
} from './adult-keywords';

describe('adult-keywords', () => {
  beforeEach(() => clearPendingKeywords());

  it('关键字去掉控制字元、空白，太长或空的丢掉', () => {
    expect(sanitizeKeyword('  巨乳\n')).toBe('巨乳');
    expect(sanitizeKeyword('')).toBeNull();
    expect(sanitizeKeyword('a'.repeat(21))).toBeNull();
    expect(sanitizeKeyword(3)).toBeNull();
    expect(sanitizeKeywords(['a', 'a', 1, 'b'])).toEqual(['a', 'b']);
  });

  it('待办套在共用清单上，同一个字只留最后一次', () => {
    addPendingKeyword('add', '黑丝', 1);
    addPendingKeyword('rm', '旧的', 2);
    addPendingKeyword('rm', '黑丝', 3);
    addPendingKeyword('add', '黑丝', 4);
    expect(
      applyPendingKeywords(['旧的', '人妻'], listPendingKeywords(5))
    ).toEqual(['人妻', '黑丝']);
  });

  it('共用清单已经反映的待办会被划掉，过期的也丢掉', () => {
    addPendingKeyword('add', '黑丝', 10);
    addPendingKeyword('rm', '旧的', 10);
    addPendingKeyword('add', '新的', 10);
    settleKeywords(['黑丝', '人妻']);
    expect(listPendingKeywords(11).map((p) => p.keyword)).toEqual(['新的']);
    expect(listPendingKeywords(10 + 25 * 3600 * 1000)).toEqual([]);
  });
});
