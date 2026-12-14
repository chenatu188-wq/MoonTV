/**
 * @jest-environment node
 */
import { webcrypto } from 'crypto';

import { currentGuestPass } from '@/lib/guest-pass';
import { createSessionToken, verifySessionToken } from '@/lib/session';

// jest 的环境里没有全域的 crypto，补上 Node 内建的 Web Crypto
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).crypto ??= webcrypto;

const original = process.env;
const later = () => Date.now() + 86400000;

beforeEach(() => {
  process.env = {
    ...original,
    PASSWORD: 'main-pass',
    PASSWORD_ELDER: 'second-pass',
    GUEST_PASS_DAYS: '14',
  };
  delete process.env.GUEST_PASS_SALT;
  delete process.env.AUTH_SECRET;
});
afterAll(() => {
  process.env = original;
});

describe('登入凭证', () => {
  it.each(['owner', 'elder', 'guest'] as const)(
    '%s 签发后验得过',
    async (r) => {
      expect(
        await verifySessionToken(await createSessionToken(r, later()))
      ).toBe(r);
    }
  );

  it('凭证里没有密码', async () => {
    const guest = (await currentGuestPass())?.code as string;
    expect(await createSessionToken('owner', later())).not.toContain(
      'main-pass'
    );
    const [, , sig] = (await createSessionToken('guest', later())).split('.');
    expect(sig).not.toBe(guest);
  });

  it('直接把密码当凭证没有用', async () => {
    const guest = (await currentGuestPass())?.code;
    for (const t of ['main-pass', 'second-pass', guest, undefined, 123, {}]) {
      expect(await verifySessionToken(t)).toBeNull();
    }
  });

  it('改身分、改到期时间、改签章都失效', async () => {
    const exp = later();
    const token = await createSessionToken('guest', exp);
    const sig = token.split('.')[2];
    const flipped = (sig[0] === '0' ? '1' : '0') + sig.slice(1);
    expect(await verifySessionToken(`owner.${exp}.${sig}`)).toBeNull();
    expect(await verifySessionToken(`guest.${exp + 1}.${sig}`)).toBeNull();
    expect(await verifySessionToken(`guest.${exp}.${flipped}`)).toBeNull();
  });

  it('过期失效', async () => {
    const exp = later();
    const token = await createSessionToken('owner', exp);
    expect(await verifySessionToken(token, exp - 1)).toBe('owner');
    expect(await verifySessionToken(token, exp)).toBeNull();
  });

  it('改主密码后全部失效', async () => {
    const tokens = await Promise.all(
      (['owner', 'elder', 'guest'] as const).map((r) =>
        createSessionToken(r, later())
      )
    );
    process.env.PASSWORD = 'new-pass';
    for (const t of tokens) expect(await verifySessionToken(t)).toBeNull();
  });

  it('改第二组固定密码只影响该身分', async () => {
    const second = await createSessionToken('elder', later());
    const owner = await createSessionToken('owner', later());
    process.env.PASSWORD_ELDER = 'changed';
    expect(await verifySessionToken(second)).toBeNull();
    expect(await verifySessionToken(owner)).toBe('owner');
  });

  it('访客密码换期或停用后失效', async () => {
    const token = await createSessionToken('guest', later());
    process.env.GUEST_PASS_SALT = 'rotated';
    expect(await verifySessionToken(token)).toBeNull();
    delete process.env.GUEST_PASS_SALT;
    process.env.GUEST_PASS_DAYS = '';
    expect(await verifySessionToken(token)).toBeNull();
  });
});
