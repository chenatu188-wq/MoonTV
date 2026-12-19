import { NextResponse } from 'next/server';

import {
  addPendingKeyword,
  applyPendingKeywords,
  listPendingKeywords,
  MAX_ADULT_KEYWORDS,
  MAX_PENDING_KEYWORDS,
  sanitizeKeyword,
  sanitizeKeywords,
  settleKeywords,
} from '@/lib/adult-keywords';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Mac 推上来的共用关键字（跟 TikTok 资料放同一个分支） */
const DATA_URL =
  'https://raw.githubusercontent.com/chenatu188-wq/MoonTV/tiktok-data/adult-keywords.json';
const FRESH_MS = 5 * 60 * 1000;
/** 有变更在等的时候勤一点去看 */
const FRESH_PENDING_MS = 45 * 1000;
let cache: { keywords: string[]; at: number } | null = null;

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });

async function shared(): Promise<string[]> {
  const fresh = listPendingKeywords().length > 0 ? FRESH_PENDING_MS : FRESH_MS;
  if (!cache || Date.now() - cache.at > fresh) {
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      // 档案还没建立（第一次用）当成空清单
      const keywords =
        res.status === 404
          ? []
          : res.ok
          ? sanitizeKeywords((await res.json())?.keywords)
          : null;
      if (keywords) cache = { keywords, at: Date.now() };
    } catch {
      // GitHub 一时抓不到就沿用旧的
    }
  }
  const keywords = cache?.keywords ?? [];
  settleKeywords(keywords);
  return keywords;
}

async function state() {
  const confirmed = await shared();
  return { keywords: applyPendingKeywords(confirmed, listPendingKeywords()) };
}

export async function GET() {
  return json(await state());
}

/** body: { op: 'add' | 'rm', keywords: string[] } */
export async function POST(req: Request) {
  let body: { op?: string; keywords?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: '格式错误' }, 400);
  }
  const op = body.op;
  const raw = Array.isArray(body.keywords) ? body.keywords : [];
  const keywords = raw
    .map(sanitizeKeyword)
    .filter((k): k is string => k !== null);
  if ((op !== 'add' && op !== 'rm') || !keywords.length || raw.length > 100) {
    return json({ error: '格式错误' }, 400);
  }

  const confirmed = await shared();
  for (const kw of keywords) {
    const pending = listPendingKeywords();
    if (pending.some((p) => p.keyword === kw && p.op === op)) continue;
    if (pending.length >= MAX_PENDING_KEYWORDS)
      return json({ error: '待处理的变更太多，请稍后再试' }, 429);
    if (
      op === 'add' &&
      applyPendingKeywords(confirmed, pending).length >= MAX_ADULT_KEYWORDS &&
      !confirmed.includes(kw)
    )
      return json({ error: `最多 ${MAX_ADULT_KEYWORDS} 个关键字` }, 400);
    addPendingKeyword(op, kw);
  }
  return json(await state());
}
