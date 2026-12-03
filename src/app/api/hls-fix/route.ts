import { NextRequest, NextResponse } from 'next/server';

import { fixPlaylist } from '@/lib/hls-disguise';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** 内网、本机不准抓（这支要登入才能用，但还是挡一下） */
function isPrivateHost(host: string): boolean {
  return (
    host === 'localhost' ||
    host.endsWith('.internal') ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      host
    ) ||
    host.startsWith('[')
  );
}

/**
 * iPhone 内建播放器专用：把不合规格的 m3u8 清单修好再给它（见 lib/hls-disguise）。
 * 只经手清单文字，影片片段还是 iPhone 直接跟片源抓。
 */
export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get('url') ?? '';
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return new NextResponse('bad url', { status: 400 });
  }
  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) {
    return new NextResponse('bad url', { status: 400 });
  }
  try {
    const r = await fetch(target, {
      headers: { 'User-Agent': req.headers.get('user-agent') ?? 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return new NextResponse(null, { status: r.status });
    const text = await r.text();
    if (text.length > 5_000_000 || !text.includes('#EXTM3U')) {
      return new NextResponse('not m3u8', { status: 422 });
    }
    // 子清单跳转后的网址才是相对路径的基准
    const out = fixPlaylist(
      text,
      r.url || target.toString(),
      (u) => `/api/hls-fix?url=${encodeURIComponent(u)}`
    );
    return new NextResponse(out, {
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.name : 'error', {
      status: 502,
    });
  }
}
