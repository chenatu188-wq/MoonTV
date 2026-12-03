/**
 * 「限制长辈密码」开关的状态，存在 Railway 挂的硬碟（volume）上，重新部署也不会忘。
 * 只在 Node 端用（API route）；middleware 是 edge，读不到档案，改成问 /api/elder-limit。
 *
 * 档案不在（没挂硬碟、还没按过开关）就看环境变数 ELDER_LIMIT：设 off 才不限制。
 */
import { promises as fs } from 'fs';
import path from 'path';

const FILE = process.env.ELDER_SWITCH_FILE || '/data/elder-limit.json';

let cached: boolean | null = null;

function fallback(): boolean {
  return process.env.ELDER_LIMIT !== 'off';
}

export async function getElderLimit(): Promise<boolean> {
  if (cached !== null) return cached;
  let value = fallback();
  try {
    const data = JSON.parse(await fs.readFile(FILE, 'utf8'));
    if (typeof data.limited === 'boolean') value = data.limited;
  } catch {
    // 没有档案或读不到：用环境变数的预设
  }
  cached = value;
  return value;
}

/** 存档失败会丢错：这时连记忆体也不改，免得画面显示已切换、重新部署后又变回去 */
export async function setElderLimit(limited: boolean): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(
    tmp,
    JSON.stringify({ limited, at: new Date().toISOString() })
  );
  await fs.rename(tmp, FILE);
  cached = limited;
}
