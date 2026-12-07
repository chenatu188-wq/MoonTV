/**
 * @jest-environment node
 */
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';

const FILE = path.join(os.tmpdir(), `elder-follows-${process.pid}.json`);

import {
  type ElderFollows,
  planFb,
  readElderFollows,
  resetElderFollowsCache,
  staleElderOnly,
  updateElderFollows,
} from './elder-follows';

const empty = (): ElderFollows => ({ dance: [], fb: [], fbElderOnly: [] });

describe('planFb', () => {
  it('长辈追踪站长没有的粉专：叫 Mac 加，记成只有长辈追踪', () => {
    const d = empty();
    expect(
      planFb(d, { elder: true, op: 'add', page: 'NASA', inMac: false })
    ).toBe('add');
    expect(d).toEqual({ dance: [], fb: ['NASA'], fbElderOnly: ['NASA'] });
  });

  it('长辈追踪站长已经有的粉专：不动 Mac', () => {
    const d = empty();
    expect(
      planFb(d, { elder: true, op: 'add', page: 'nasa', inMac: true })
    ).toBeNull();
    expect(d.fb).toEqual(['nasa']);
    expect(d.fbElderOnly).toEqual([]);
  });

  it('长辈移除只有自己追踪的：叫 Mac 删，删掉前仍对站长藏着', () => {
    const d: ElderFollows = { dance: [], fb: ['NASA'], fbElderOnly: ['NASA'] };
    expect(
      planFb(d, { elder: true, op: 'rm', page: 'nasa', inMac: true })
    ).toBe('rm');
    expect(d.fb).toEqual([]);
    expect(d.fbElderOnly).toEqual(['NASA']);
  });

  it('长辈移除站长也有的：不动 Mac', () => {
    const d: ElderFollows = { dance: [], fb: ['NASA'], fbElderOnly: [] };
    expect(
      planFb(d, { elder: true, op: 'rm', page: 'NASA', inMac: true })
    ).toBeNull();
    expect(d.fb).toEqual([]);
  });

  it('站长移除长辈还在追踪的：只对站长藏起来', () => {
    const d: ElderFollows = { dance: [], fb: ['NASA'], fbElderOnly: [] };
    expect(
      planFb(d, { elder: false, op: 'rm', page: 'NASA', inMac: true })
    ).toBeNull();
    expect(d.fbElderOnly).toEqual(['NASA']);
  });

  it('站长追踪只有长辈追踪的：改成两边都有，不动 Mac', () => {
    const d: ElderFollows = { dance: [], fb: ['NASA'], fbElderOnly: ['NASA'] };
    expect(
      planFb(d, { elder: false, op: 'add', page: 'NASA', inMac: true })
    ).toBeNull();
    expect(d.fbElderOnly).toEqual([]);
  });

  it('站长自己的追踪／移除照旧叫 Mac', () => {
    const d = empty();
    expect(
      planFb(d, { elder: false, op: 'add', page: 'A', inMac: false })
    ).toBe('add');
    expect(planFb(d, { elder: false, op: 'rm', page: 'A', inMac: true })).toBe(
      'rm'
    );
    expect(d).toEqual(empty());
  });
});

describe('staleElderOnly', () => {
  it('Mac 已经删掉、长辈也没追踪的才清', () => {
    const s: ElderFollows = {
      dance: [],
      fb: ['B'],
      fbElderOnly: ['A', 'B', 'C'],
    };
    expect(staleElderOnly(s, (p) => p === 'C')).toEqual(['A']);
  });
});

describe('存档', () => {
  beforeAll(() => {
    process.env.ELDER_FOLLOWS_FILE = FILE;
  });
  afterAll(() => fs.rm(FILE, { force: true }));

  it('写进档案，重新读回来一样', async () => {
    await fs.rm(FILE, { force: true });
    resetElderFollowsCache();
    expect(await readElderFollows()).toEqual(empty());
    await Promise.all([
      updateElderFollows((d) => void d.fb.push('A')),
      updateElderFollows((d) => void d.fb.push('B')),
    ]);
    resetElderFollowsCache();
    expect((await readElderFollows()).fb).toEqual(['A', 'B']);
  });
});
