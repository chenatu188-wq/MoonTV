import { NextResponse } from 'next/server';

import { listPendingKeywords } from '@/lib/adult-keywords';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * 给站长 Mac 上的同步脚本读的：彩虹频道自订关键字有哪些变更还没处理。
 * 放在 /api/cron 底下是因为这个前缀不需要登入（Mac 没有站台密码）。
 * 只能读、内容只有关键字本身，不含任何使用者资料；写入要走需要登入的 /api/adult/keywords。
 */
export async function GET() {
  return NextResponse.json(
    {
      pending: listPendingKeywords().map(({ op, keyword }) => ({
        op,
        keyword,
      })),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
