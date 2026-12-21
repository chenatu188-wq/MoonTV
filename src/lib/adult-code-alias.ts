/**
 * 常被打錯的番號前綴：搜原本的番號找不到同一支片時，改用這個前綴再搜一次。
 * SNOS 和 SONE 同是 S1 的系列，字母很像，常被記混（SNOS-523 其實是 SONE-523）。
 */
const CODE_ALIASES: Record<string, string> = {
  SNOS: 'SONE',
};

/** 去掉橫線、空白、大小寫差異，方便比對番號 */
function compactCode(text: string): string {
  return text
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** 查詢是有別名的番號（SNOS-523）時，傳回改搜用的番號（SONE-523），否則 null */
export function aliasCodeQuery(query: string): string | null {
  const m = query.trim().match(/^([A-Za-z]{2,5})[-_ ]?(\d+)$/);
  if (!m) return null;
  const alias = CODE_ALIASES[m[1].toUpperCase()];
  return alias ? `${alias}-${m[2]}` : null;
}

/** 標題裡有沒有這個番號（SNOS-523 / SNOS523 / snos 523 都算，SNOS-5230 不算） */
export function titleHasCode(title: string, code: string): boolean {
  const target = compactCode(code);
  const text = compactCode(title);
  let from = 0;
  for (;;) {
    const i = text.indexOf(target, from);
    if (i < 0) return false;
    const next = text[i + target.length];
    if (next === undefined || !/[0-9]/.test(next)) return true;
    from = i + 1;
  }
}
