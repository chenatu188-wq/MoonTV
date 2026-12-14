/**
 * 登入后要跳去的网址：只收站内路径，其他一律回首页。
 * 不检查的话，别人可以做一个 /login?redirect=javascript:... 的连结，
 * 在你登入的当下于本站执行脚本，或把你带去假网站。
 */
export function safeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith('/')) return '/';
  try {
    const base = 'http://internal.invalid';
    const url = new URL(raw, base);
    if (url.origin !== base) return '/';
    const path = `${url.pathname}${url.search}${url.hash}`;
    // 像 /.//evil.com 整理后会变成 //evil.com，浏览器会当成外部网址
    return path.startsWith('//') ? '/' : path;
  } catch {
    return '/';
  }
}
