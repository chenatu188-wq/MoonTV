/**
 * 彩虹频道「搜索」页自己加的关键字：全站共用、不会被清掉的清单。
 *
 * 原本只存在浏览器 localStorage（伺服器没有资料库，/api/preferences 其实存不进去），
 * iPhone 的 Safari 一段时间没开就会把它清掉。做法跟舞蹈分区的共用追踪（lib/dance-follows.ts）一样：
 * 网页上的新增／移除先记在伺服器记忆体，站长的 Mac 每 5 分钟来问（/api/cron/adult-keywords），
 * 写进 tiktok-data 分支的 adult-keywords.json，之后每台装置、清过资料也都看得到。
 */

export const MAX_ADULT_KEYWORDS = 200;
export const MAX_PENDING_KEYWORDS = 200;
export const MAX_KEYWORD_LENGTH = 20;
/** 超过这么久还没被处理就放弃（Mac 关机之类） */
export const PENDING_KEYWORD_TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingKeyword {
  op: 'add' | 'rm';
  keyword: string;
  /** Unix 毫秒 */
  at: number;
}

/** 使用者送来的、或从档案读回来的一个关键字；格式不对回 null */
export function sanitizeKeyword(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const kw = Array.from(raw)
    .filter((c) => c >= ' ' && c !== '\u007f') // 去掉控制字元
    .join('')
    .trim();
  if (!kw || Array.from(kw).length > MAX_KEYWORD_LENGTH) return null;
  return kw;
}

export function sanitizeKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const r of raw) {
    const kw = sanitizeKeyword(r);
    if (kw && !out.includes(kw)) out.push(kw);
    if (out.length >= MAX_ADULT_KEYWORDS) break;
  }
  return out;
}

/** 把还没被 Mac 处理的变更套上去，前端按了马上看得到 */
export function applyPendingKeywords(
  confirmed: string[],
  pending: PendingKeyword[]
): string[] {
  let list = confirmed.slice();
  for (const p of pending) {
    if (p.op === 'add' && !list.includes(p.keyword)) list.push(p.keyword);
    if (p.op === 'rm') list = list.filter((k) => k !== p.keyword);
  }
  return list;
}

// 两支 API 路由可能被打包成不同模块，用 globalThis 确保共用同一份
const store = globalThis as unknown as {
  __adultKeywordQueue?: Map<string, PendingKeyword>;
};
const queue = (store.__adultKeywordQueue ??= new Map());

export function listPendingKeywords(now = Date.now()): PendingKeyword[] {
  queue.forEach((p, kw) => {
    if (now - p.at > PENDING_KEYWORD_TTL_MS) queue.delete(kw);
  });
  return Array.from(queue.values()).sort((a, b) => a.at - b.at);
}

/** 同一个关键字只留最后一次的决定 */
export function addPendingKeyword(
  op: 'add' | 'rm',
  keyword: string,
  at = Date.now()
): void {
  queue.delete(keyword);
  queue.set(keyword, { op, keyword, at });
}

export function clearPendingKeywords(): void {
  queue.clear();
}

/** 拿最新的共用清单对一遍：已经生效的待办就划掉 */
export function settleKeywords(confirmed: string[]): void {
  const set = new Set(confirmed);
  queue.forEach((p, kw) => {
    const present = set.has(kw);
    if ((p.op === 'add' && present) || (p.op === 'rm' && !present))
      queue.delete(kw);
  });
}
