import { aliasCodeQuery, titleHasCode } from '@/lib/adult-code-alias';

test('SNOS 番號改搜 SONE，各種寫法都認得', () => {
  expect(aliasCodeQuery('SNOS-523')).toBe('SONE-523');
  expect(aliasCodeQuery('snos528')).toBe('SONE-528');
  expect(aliasCodeQuery(' SNOS 523 ')).toBe('SONE-523');
});

test('沒有別名的番號或一般關鍵字不改搜', () => {
  expect(aliasCodeQuery('SSIS-523')).toBeNull();
  expect(aliasCodeQuery('SNOS')).toBeNull();
  expect(aliasCodeQuery('三上悠亜')).toBeNull();
});

test('標題比對番號時不把較長的號碼當成同一支', () => {
  expect(titleHasCode('胸部若隐若现 坂道美琉 SONE523', 'SONE-523')).toBe(true);
  expect(titleHasCode('SONE-523【中文】胸前微露', 'SONE-523')).toBe(true);
  expect(titleHasCode('SONE-5230 别支片', 'SONE-523')).toBe(false);
  expect(titleHasCode('SNOS-203 选美冠军', 'SNOS-523')).toBe(false);
});
