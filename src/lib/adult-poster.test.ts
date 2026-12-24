import { repairAdultPoster } from '@/lib/adult-poster';

const broken = 'https://fb.lj260522.top/upload/vod/20261124-1/cover.jpg';
const newBroken = 'https://fb.lj261214.top/upload/vod/cover.jpg';

it('保留其他片源與正常圖片', () => {
  expect(repairAdultPoster('other', 'COSX-063', broken)).toBe(broken);
  expect(repairAdultPoster('other', 'COSX-063', newBroken)).toBe(newBroken);
  expect(
    repairAdultPoster('apilj.com', 'COSX-063', 'https://img.test/cover.jpg')
  ).toBe('https://img.test/cover.jpg');
});

it.each([broken, newBroken])('辣椒一般番號改用 DMM 公開封面：%s', (url) => {
  expect(repairAdultPoster('apilj.com', 'COSX-063 標題', url)).toBe(
    'https://pics.dmm.co.jp/digital/video/cosx00063/cosx00063pl.jpg'
  );
});

it.each([broken, newBroken])('辣椒 HEYZO 番號改用官方縮圖：%s', (url) => {
  expect(repairAdultPoster('apilj.com', 'HEYZO-3544 標題', url)).toBe(
    'https://www.heyzo.com/contents/3000/3544/images/player_thumbnail.jpg'
  );
});

it.each([broken, newBroken])('無法辨識番號時不再傳回失效圖床：%s', (url) => {
  expect(repairAdultPoster('apilj.com', '無番號標題', url)).toBe('');
});
