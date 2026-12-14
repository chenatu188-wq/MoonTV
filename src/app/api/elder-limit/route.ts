import { NextRequest, NextResponse } from 'next/server';

import { getElderLimit, setElderLimit } from '@/lib/elder-switch';
import { getSessionRole } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

async function isOwner(request: NextRequest): Promise<boolean> {
  return (await getSessionRole(request)) === 'owner';
}

/**
 * 「限制长辈密码」开关。
 * GET 不用登入（middleware 每个请求都要来问，而且只是一个开或关）；
 * owner 表示是不是用主密码登入，设置面板拿来决定要不要显示开关。
 */
export async function GET(request: NextRequest) {
  return NextResponse.json(
    { limited: await getElderLimit(), owner: await isOwner(request) },
    { headers }
  );
}

/** 只有主密码能切换 */
export async function POST(request: NextRequest) {
  if (!(await isOwner(request))) {
    return NextResponse.json(
      { error: '只有用主密码登入才能改' },
      { status: 403, headers }
    );
  }
  let limited: unknown;
  try {
    ({ limited } = await request.json());
  } catch {
    limited = undefined;
  }
  if (typeof limited !== 'boolean') {
    return NextResponse.json({ error: '格式不对' }, { status: 400, headers });
  }
  try {
    await setElderLimit(limited);
  } catch {
    return NextResponse.json(
      { error: '存不进去，开关没有改到' },
      { status: 500, headers }
    );
  }
  return NextResponse.json({ limited, owner: true }, { headers });
}
