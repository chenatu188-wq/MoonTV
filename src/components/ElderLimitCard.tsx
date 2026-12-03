'use client';

import { useEffect, useState } from 'react';

/**
 * 设置面板里的「限制长辈密码」开关，只有用主密码登入看得到。
 * 开着：长辈密码只能看 AI 漫剧、TikTok／抖音、音乐、舞蹈；关掉：什么都能看。
 */
export default function ElderLimitCard() {
  const [limited, setLimited] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    fetch('/api/elder-limit', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d?.owner && typeof d.limited === 'boolean') {
          setLimited(d.limited);
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (limited === null) return null;

  const toggle = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/elder-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limited: !limited }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && typeof d.limited === 'boolean') setLimited(d.limited);
      else setError(d.error || '没有改成功，请再试一次');
    } catch {
      setError('连不上网站，请再试一次');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className='flex items-center justify-between gap-3'
      data-elder-limit={limited ? 'on' : 'off'}
    >
      <div>
        <h4 className='text-sm font-medium text-gray-700 dark:text-gray-300'>
          限制长辈密码
        </h4>
        <p className='mt-1 text-xs text-gray-500 dark:text-gray-400'>
          {limited
            ? '开着：长辈只能看 AI 漫剧、TikTok／抖音、音乐、舞蹈，看不到电影剧集和 FB'
            : '关着：长辈什么都能看'}
        </p>
        {error && <p className='mt-1 text-xs text-red-500'>{error}</p>}
      </div>
      <button
        type='button'
        role='switch'
        aria-checked={limited}
        aria-label='限制长辈密码'
        disabled={busy}
        onClick={toggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
          limited ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
            limited ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}
