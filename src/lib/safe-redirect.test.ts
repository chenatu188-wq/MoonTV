import { safeRedirect } from '@/lib/safe-redirect';

describe('safeRedirect', () => {
  it.each([
    ['/', '/'],
    [
      '/play?source=a&id=1&title=%E5%A4%A7',
      '/play?source=a&id=1&title=%E5%A4%A7',
    ],
    ['/browse?category=1#top', '/browse?category=1#top'],
  ])('站内路径保留：%p', (raw, expected) => {
    expect(safeRedirect(raw)).toBe(expected);
  });

  it.each([
    null,
    '',
    'javascript:alert(1)',
    ' javascript:alert(1)',
    'https://evil.example/',
    '//evil.example/',
    '/\\evil.example/',
    '/\t/evil.example/',
    '/.//evil.example/',
    'data:text/html,x',
  ])('其他一律回首页：%p', (raw) => {
    expect(safeRedirect(raw)).toBe('/');
  });
});
