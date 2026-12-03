import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 播放器诊断回报：手机播不起来时，前端把播放器状态丢过来，写进伺服器 log
 * （Railway logs 搜「[play-diag]」）。只记播放器事件，不记帐号密码。
 */
export async function POST(req: NextRequest) {
  try {
    const text = (await req.text()).slice(0, 6000);
    console.log('[play-diag]', text);
  } catch {
    // 回报失败就算了
  }
  return new NextResponse(null, { status: 204 });
}
