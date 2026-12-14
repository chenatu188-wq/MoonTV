import { NextRequest, NextResponse } from 'next/server';

import {
  hasFbPage,
  isElderRequest,
  readElderFollows,
  staleElderOnly,
  updateElderFollows,
} from '@/lib/elder-follows';
import { type FbData, filterFbData, getFbData, inMacList } from '@/lib/fb-data';
import { listFbPending } from '@/lib/fb-follows';

export type { FbData, FbVideo } from '@/lib/fb-data';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * FB 不给没登入的程式读粉专影片，所以跟 TikTok 漫剧一样由站长的 Mac 定时抓
 *（~/projects/tiktok-manju/douyin/fb.mjs，无头浏览器、不登入），
 * 结果推到这个 repo 的 tiktok-data 分支，这里只负责读那份 JSON。
 * 长辈密码登入的只看长辈自己追踪的粉专，站长看不到只有长辈追踪的（lib/elder-follows.ts）。
 */
export async function GET(req: NextRequest) {
  let data: FbData;
  try {
    data = await getFbData();
  } catch (e) {
    return NextResponse.json(
      { error: `读不到 FB 资料：${(e as Error).message}` },
      { status: 502, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let state = await readElderFollows();
  const stale = staleElderOnly(state, (p) => inMacList(data, p));
  if (stale.length) {
    state = await updateElderFollows((d) => {
      d.fbElderOnly = d.fbElderOnly.filter((p) => !hasFbPage(stale, p));
    }).then(readElderFollows, () => state);
  }

  const elder = await isElderRequest(req);
  const view = filterFbData(data, listFbPending(), (page) =>
    elder ? hasFbPage(state.fb, page) : !hasFbPage(state.fbElderOnly, page)
  );
  return NextResponse.json(view, {
    headers: {
      // 长辈和站长看到的不一样，不让浏览器跨帐号沿用
      'Cache-Control': 'no-store',
    },
  });
}
