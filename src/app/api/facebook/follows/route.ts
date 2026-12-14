import { NextRequest, NextResponse } from 'next/server';

import {
  hasFbPage,
  isElderRequest,
  planFb,
  readElderFollows,
  updateElderFollows,
} from '@/lib/elder-follows';
import { type FbData, getFbData, inMacList } from '@/lib/fb-data';
import {
  addFbPending,
  listFbPending,
  MAX_FB_PAGES,
  MAX_FB_PENDING,
  parseFbPage,
} from '@/lib/fb-follows';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** 这个人看得到的待办（长辈只看自己追踪的，站长看不到只有长辈追踪的） */
async function visiblePending(elder: boolean) {
  const state = await readElderFollows();
  return listFbPending().filter((p) =>
    elder ? hasFbPage(state.fb, p.page) : !hasFbPage(state.fbElderOnly, p.page)
  );
}

export async function GET(req: NextRequest) {
  return json({ pending: await visiblePending(await isElderRequest(req)) });
}

/** body: { op: 'add' | 'rm', page: string, total?: number }；page 可以是粉专名称或网址 */
export async function POST(req: NextRequest) {
  let body: { op?: string; page?: string; total?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: '格式错误' }, 400);
  }
  const op = body.op;
  if (op !== 'add' && op !== 'rm') return json({ error: '格式错误' }, 400);

  const page = parseFbPage(String(body.page ?? ''));
  if (!page) {
    return json(
      {
        error:
          '认不出这个粉专。请贴粉专主页网址（例 https://www.facebook.com/NASA）；分享短网址认不出是哪个粉专',
      },
      400
    );
  }

  let data: FbData;
  try {
    data = await getFbData();
  } catch (e) {
    return json({ error: `读不到 FB 资料：${(e as Error).message}` }, 502);
  }
  const elder = await isElderRequest(req);
  const pending = listFbPending();
  const inMac = inMacList(data, page);
  if (op === 'add' && !inMac) {
    if (pending.length >= MAX_FB_PENDING)
      return json({ error: '待处理的变更太多，请稍后再试' }, 429);
    // 上限算的是 Mac 那边的联集（站长 + 长辈）
    const total =
      data.pages.length +
      data.failed.length +
      pending.filter((p) => p.op === 'add').length;
    if (total >= MAX_FB_PAGES)
      return json(
        { error: `最多追踪 ${MAX_FB_PAGES} 个粉专，请先移除不看的` },
        400
      );
  }

  let macOp: 'add' | 'rm' | null;
  try {
    macOp = await updateElderFollows((d) =>
      planFb(d, { elder, op, page, inMac })
    );
  } catch {
    return json({ error: '存档失败，请稍后再试' }, 500);
  }
  if (macOp) addFbPending(macOp, page);
  return json({ page, pending: await visiblePending(elder) });
}
