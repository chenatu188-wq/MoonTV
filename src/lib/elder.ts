/**
 * 长辈密码（PASSWORD_ELDER）登入的人只能用 YouTube／TikTok／抖音官方嵌入的分区，
 * 看不到大陆 VOD 片源（首页、搜索、电影剧集等分类、播放页）和 FB 影片。
 *
 * 真正挡人的是 middleware（看 cookie 里签过章的身分）；这里的 ROLE_COOKIE 只是给前端
 * 藏选单用的记号，不是密码，被改掉也只会多看到几个点了进不去的按钮。
 *
 * 开关在主密码登入的设置面板（ElderLimitCard → /api/elder-limit），关掉后记号会被清掉、选单全部回来。
 */

export const ROLE_COOKIE = 'moontv_role';
export const ELDER_ROLE = 'elder';
/** 长辈被挡下时导去这里 */
export const ELDER_HOME = '/ai-manju';

/** 长辈不能开的页面（前缀比对；首页 / 另外处理） */
const BLOCKED_PAGES = [
  '/search',
  '/play',
  '/browse',
  '/douban',
  '/facebook',
  '/admin',
];

/** 长辈不能叫的 API（大陆片源、豆瓣、直播、FB 代抓、片源相关的收藏纪录） */
const BLOCKED_APIS = [
  '/api/search',
  '/api/detail',
  '/api/browse',
  '/api/douban',
  '/api/live',
  '/api/image-proxy',
  '/api/facebook',
  '/api/playrecords',
  '/api/favorites',
  '/api/searchhistory',
  '/api/admin',
  '/api/guest-pass',
];

function underPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isElderBlocked(pathname: string): boolean {
  if (pathname === '/') return true;
  const list = pathname.startsWith('/api/') ? BLOCKED_APIS : BLOCKED_PAGES;
  return list.some((p) => underPrefix(pathname, p));
}

/** 选单项目长辈看不看得到（href 可能带 ?category=） */
export function elderCanSee(href: string): boolean {
  return !isElderBlocked(href.split('?')[0]);
}

/** 浏览器端：这个装置是不是用长辈密码登入的 */
export function isElderClient(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie
    .split(';')
    .some((c) => c.trim() === `${ROLE_COOKIE}=${ELDER_ROLE}`);
}
