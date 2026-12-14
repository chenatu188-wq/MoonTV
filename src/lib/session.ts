/**
 * localstorage 模式的登入凭证。
 *
 * cookie 里不放密码，只放伺服器签过章的「身分＋到期时间」。以前 cookie 直接存明文密码，
 * 有两个洞：网页上的脚本读得到主密码；而且把猜的密码塞进 cookie 去开任何一页都会被拿来比对，
 * 等于绕过登入 API 的错误次数限制，四位数访客密码很快就能试完。
 *
 * 签章把该身分目前的密码也算进去，所以改密码、访客密码换期，旧凭证当场失效。
 * 这个档案会在 middleware（edge runtime）里跑，只能用 Web Crypto。
 */
import { NextRequest } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { currentGuestPass } from '@/lib/guest-pass';

/** owner 主密码、elder 长辈固定密码（PASSWORD_ELDER）、guest 访客密码 */
export type SessionRole = 'owner' | 'elder' | 'guest';

const enc = new TextEncoder();

/** 这个身分目前的密码；没启用回 null */
async function credentialFor(role: string): Promise<string | null> {
  if (role === 'owner') return process.env.PASSWORD || null;
  if (role === 'elder') return process.env.PASSWORD_ELDER || null;
  if (role === 'guest') return (await currentGuestPass())?.code ?? null;
  return null;
}

// 签章金钥从主密码（加上可选的 AUTH_SECRET）慢速推导：拿到凭证的人没办法快速离线猜主密码。
// 推导一次约几十毫秒，记起来重复用
let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;

function signingKey(): Promise<CryptoKey> {
  const secret = `${process.env.PASSWORD}|${process.env.AUTH_SECRET ?? ''}`;
  if (cachedKey?.secret !== secret) {
    cachedKey = { secret, key: deriveKey(secret) };
  }
  return cachedKey.key;
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: enc.encode('moontv-session-v1'),
      iterations: 100_000,
    },
    base,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign', 'verify']
  );
}

const message = (role: string, exp: number, credential: string) =>
  enc.encode(`${role}|${exp}|${credential}`);

/** 产生登入凭证：身分.到期时间.签章 */
export async function createSessionToken(
  role: SessionRole,
  expiresAt: number
): Promise<string> {
  const credential = await credentialFor(role);
  if (!process.env.PASSWORD || !credential) {
    throw new Error(`身分 ${role} 没有设定密码`);
  }
  const sig = await crypto.subtle.sign(
    'HMAC',
    await signingKey(),
    message(role, expiresAt, credential)
  );
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${role}.${expiresAt}.${hex}`;
}

/** 验证登入凭证；无效或过期回 null */
export async function verifySessionToken(
  token: unknown,
  now = Date.now()
): Promise<SessionRole | null> {
  if (typeof token !== 'string' || !process.env.PASSWORD) return null;
  const m = /^([a-z]+)\.(\d{1,15})\.([0-9a-f]{64})$/.exec(token);
  if (!m) return null;
  const [, role, expText, hex] = m;
  const exp = Number(expText);
  if (exp <= now) return null;
  const credential = await credentialFor(role);
  if (!credential) return null;
  const sig = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    sig[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  const ok = await crypto.subtle.verify(
    'HMAC',
    await signingKey(),
    sig,
    message(role, exp, credential)
  );
  return ok ? (role as SessionRole) : null;
}

/** 这个请求是用哪种密码登入的；没登入回 null */
export async function getSessionRole(
  request: NextRequest
): Promise<SessionRole | null> {
  return verifySessionToken(getAuthInfoFromCookie(request)?.token);
}

/** 使用者是不是走 https（站台前面有代理，要看 x-forwarded-proto） */
export function isHttps(request: NextRequest): boolean {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
  return (proto || request.nextUrl.protocol.replace(':', '')) === 'https';
}
