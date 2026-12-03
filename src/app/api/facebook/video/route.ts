import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * FB 影片代抓：2026-12 起 FB 的影片伺服器看到浏览器来要 mp4，会转址到另一个网址，
 * 而且那个回应带 Cross-Origin-Resource-Policy: same-origin，别的网站的 <video> 全部载入失败。
 * 伺服器（非浏览器的 User-Agent）去抓就正常，所以由这里转给浏览器。
 *
 * 只代抓 fbcdn 的影片网址，不是通用代理；要登入才能用（middleware 管 /api）。
 * 浏览器的 Range 照转，影片才能拖进度、接着上次看到的地方播。
 */
const ALLOWED = /^https:\/\/video[\w.-]*\.fbcdn\.net\//;
const PASS_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'last-modified',
  'etag',
];

export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams.get('u') || '';
  if (!ALLOWED.test(u) || u.length > 4000) {
    return new Response('bad url', { status: 400 });
  }
  const headers: Record<string, string> = {};
  const range = req.headers.get('range');
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;

  let upstream: Response;
  try {
    upstream = await fetch(u, {
      headers,
      redirect: 'follow',
      cache: 'no-store',
      signal: req.signal,
    });
  } catch {
    return new Response('upstream error', { status: 502 });
  }
  if (!upstream.ok || !upstream.body) {
    // 403／404 多半是网址过期（约 4 天），前端会改用 FB 嵌入播放器
    return new Response(`upstream ${upstream.status}`, {
      status: upstream.status === 404 || upstream.status === 403 ? 404 : 502,
    });
  }
  const out = new Headers();
  for (const h of PASS_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('Cache-Control', 'private, max-age=3600');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}
