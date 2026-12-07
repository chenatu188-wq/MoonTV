/**
 * 长辈密码（PASSWORD_ELDER）登入的人，「FB 影片」和「舞蹈」看自己的追踪清单，
 * 看不到站长追踪的；站长也看不到长辈追踪的。所有用长辈密码登入的装置共用同一份。
 *
 * 存在 Railway 挂的硬碟（跟「限制长辈」开关同一个资料夹），重新部署也不会忘。
 * 只在 Node 端用（API route）。
 *
 * - 舞蹈：影片是伺服器直接向 YouTube 抓的，长辈的清单只存在这里，不经过 Mac。
 * - FB：影片只能由站长的 Mac 抓（fb.txt），所以 Mac 抓的是两边的联集。
 *   这里记「长辈追踪哪些粉专」(fb) 和「哪些粉专只有长辈追踪」(fbElderOnly)，
 *   读的时候各自过滤：长辈只看 fb 里的，站长看不到 fbElderOnly 里的。
 */
import { promises as fs } from 'fs';
import { NextRequest } from 'next/server';
import path from 'path';

import type { SharedFollow } from '@/lib/ai-manju-shared';
import { getAuthInfoFromCookie } from '@/lib/auth';

export interface ElderFollows {
  dance: SharedFollow[];
  /** 长辈追踪的粉专代号 */
  fb: string[];
  /** Mac 名单里只因为长辈才有的粉专（站长没追踪） */
  fbElderOnly: string[];
}

/** 每次用到才看环境变数（测试会改） */
const file = () =>
  process.env.ELDER_FOLLOWS_FILE ||
  path.join(
    path.dirname(process.env.ELDER_SWITCH_FILE || '/data/elder-limit.json'),
    'elder-follows.json'
  );

const EMPTY = (): ElderFollows => ({ dance: [], fb: [], fbElderOnly: [] });

/** 这个请求是不是用长辈密码登入的（不论「限制长辈」开关有没有开） */
export function isElderRequest(req: NextRequest): boolean {
  const elder = process.env.PASSWORD_ELDER;
  if (!elder) return false;
  return getAuthInfoFromCookie(req)?.password === elder;
}

export const sameFbPage = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

export function hasFbPage(list: string[], page: string): boolean {
  return list.some((p) => sameFbPage(p, page));
}

let cached: ElderFollows | null = null;

export async function readElderFollows(): Promise<ElderFollows> {
  if (cached) return cached;
  const value = EMPTY();
  try {
    const d = JSON.parse(await fs.readFile(file(), 'utf8'));
    if (Array.isArray(d.dance)) value.dance = d.dance;
    if (Array.isArray(d.fb))
      value.fb = d.fb.filter((p: unknown) => typeof p === 'string');
    if (Array.isArray(d.fbElderOnly))
      value.fbElderOnly = d.fbElderOnly.filter(
        (p: unknown) => typeof p === 'string'
      );
  } catch {
    // 还没有档案：空清单
  }
  cached = value;
  return value;
}

// 同时有两个请求要改时排队，免得后写的盖掉先写的
let chain: Promise<unknown> = Promise.resolve();

/** 改完存档；存档失败会丢错，这时记忆体也不改 */
export function updateElderFollows<T>(
  fn: (draft: ElderFollows) => T
): Promise<T> {
  const run = chain.then(async () => {
    const cur = await readElderFollows();
    const draft: ElderFollows = {
      dance: [...cur.dance],
      fb: [...cur.fb],
      fbElderOnly: [...cur.fbElderOnly],
    };
    const result = fn(draft);
    const target = file();
    await fs.mkdir(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(draft));
    await fs.rename(tmp, target);
    cached = draft;
    return result;
  });
  chain = run.catch(() => undefined);
  return run;
}

/**
 * 按一次追踪／移除粉专：改 draft，回传要不要叫 Mac 加／删（null 就是不用动 Mac 的名单）。
 * inMac：Mac 的名单（含还没处理的待办）现在有没有这个粉专。
 *
 * - 长辈追踪：记进 fb；Mac 没有就叫它加，并记成「只有长辈追踪」
 * - 长辈移除：从 fb 拿掉；如果只有长辈追踪就叫 Mac 删。
 *   fbElderOnly 先留着，等 Mac 真的删掉才清（不然删掉前那几分钟站长会看到）
 * - 站长追踪：如果原本是「只有长辈追踪」，改成两边都有，不用动 Mac；Mac 没有就叫它加
 * - 站长移除：长辈还在追踪就只是从站长这边藏起来；不然叫 Mac 删
 */
export function planFb(
  draft: ElderFollows,
  a: { elder: boolean; op: 'add' | 'rm'; page: string; inMac: boolean }
): 'add' | 'rm' | null {
  const { page, inMac } = a;
  const without = (list: string[]) => list.filter((p) => !sameFbPage(p, page));
  if (a.elder) {
    if (a.op === 'add') {
      if (!hasFbPage(draft.fb, page)) draft.fb.push(page);
      if (inMac) return null;
      if (!hasFbPage(draft.fbElderOnly, page)) draft.fbElderOnly.push(page);
      return 'add';
    }
    draft.fb = without(draft.fb);
    return hasFbPage(draft.fbElderOnly, page) && inMac ? 'rm' : null;
  }
  if (a.op === 'add') {
    draft.fbElderOnly = without(draft.fbElderOnly);
    return inMac ? null : 'add';
  }
  if (hasFbPage(draft.fb, page)) {
    if (!hasFbPage(draft.fbElderOnly, page)) draft.fbElderOnly.push(page);
    return null;
  }
  return inMac ? 'rm' : null;
}

/** 「只有长辈追踪」但 Mac 已经没有、长辈也没在追踪的，清掉 */
export function staleElderOnly(
  state: ElderFollows,
  inMac: (page: string) => boolean
): string[] {
  return state.fbElderOnly.filter((p) => !hasFbPage(state.fb, p) && !inMac(p));
}

/** 测试用 */
export function resetElderFollowsCache(): void {
  cached = null;
}
