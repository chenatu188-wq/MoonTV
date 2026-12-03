/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import {
  ELDER_HOME,
  ELDER_ROLE,
  isElderBlocked,
  ROLE_COOKIE,
} from '@/lib/elder';
import { currentGuestPass } from '@/lib/guest-pass';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 跳过不需要认证的路径
  if (shouldSkipAuth(pathname)) {
    return NextResponse.next();
  }

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';

  // 如果没有设置密码，直接放行
  if (storageType === 'localstorage' && !process.env.PASSWORD) {
    return NextResponse.next();
  }

  // 从cookie获取认证信息
  const authInfo = getAuthInfoFromCookie(request);

  if (!authInfo) {
    return handleAuthFailure(request, pathname);
  }

  // localstorage模式：在middleware中完成验证
  if (storageType === 'localstorage') {
    // 主密码、长辈固定密码（PASSWORD_ELDER，不会过期）
    const validPasswords = [
      process.env.PASSWORD,
      process.env.PASSWORD_ELDER,
    ].filter(Boolean);
    if (authInfo.password && validPasswords.includes(authInfo.password)) {
      // 开关在主密码的设置面板里（/api/elder-limit），关掉就不限制长辈
      const elder =
        !!process.env.PASSWORD_ELDER &&
        authInfo.password === process.env.PASSWORD_ELDER &&
        (await elderLimitOn(request));
      return withRole(request, elderGate(request, pathname, elder), elder);
    }
    // 访客密码：每个请求都跟「这一期」的密码比，换期后旧密码当场失效
    const guest = await currentGuestPass();
    if (!authInfo.password || authInfo.password !== guest?.code) {
      return handleAuthFailure(request, pathname);
    }
    return NextResponse.next();
  }

  // 其他模式：只验证签名
  // 检查是否有用户名（非localStorage模式下密码不存储在cookie中）
  if (!authInfo.username || !authInfo.signature) {
    return handleAuthFailure(request, pathname);
  }

  // 验证签名（如果存在）
  if (authInfo.signature) {
    const isValidSignature = await verifySignature(
      authInfo.username,
      authInfo.signature,
      process.env.PASSWORD || ''
    );

    // 签名验证通过即可
    if (isValidSignature) {
      return NextResponse.next();
    }
  }

  // 签名验证失败或不存在签名
  return handleAuthFailure(request, pathname);
}

// 「限制长辈密码」开关：middleware 读不到硬碟，去问 API，记 10 秒免得每个请求都问。
// 问不到（刚开机等）就看环境变数 ELDER_LIMIT，没设就是限制
const ELDER_CACHE_MS = 10_000;
let elderCache: { on: boolean; at: number } | null = null;
async function elderLimitOn(request: NextRequest): Promise<boolean> {
  if (elderCache && Date.now() - elderCache.at < ELDER_CACHE_MS) {
    return elderCache.on;
  }
  const base = process.env.PORT
    ? `http://127.0.0.1:${process.env.PORT}`
    : request.nextUrl.origin;
  try {
    const r = await fetch(`${base}/api/elder-limit`, { cache: 'no-store' });
    if (r.ok) {
      const d = (await r.json()) as { limited?: unknown };
      if (typeof d.limited === 'boolean') {
        elderCache = { on: d.limited, at: Date.now() };
        return d.limited;
      }
    }
  } catch {
    // 落到下面的预设值
  }
  return process.env.ELDER_LIMIT !== 'off';
}

// 长辈密码：大陆片源和 FB 都不给用。网页导去 AI 漫剧，API 直接拒绝
function elderGate(
  request: NextRequest,
  pathname: string,
  elder: boolean
): NextResponse {
  if (!elder || !isElderBlocked(pathname)) return NextResponse.next();
  if (pathname.startsWith('/api')) {
    return NextResponse.json({ error: '这个功能没有开放' }, { status: 403 });
  }
  return NextResponse.redirect(new URL(ELDER_HOME, request.url));
}

// 给前端藏选单用的记号：长辈补上，其他人有残留就清掉
function withRole(
  request: NextRequest,
  response: NextResponse,
  elder: boolean
): NextResponse {
  const has = request.cookies.get(ROLE_COOKIE)?.value === ELDER_ROLE;
  if (elder && !has) {
    const expires = new Date();
    expires.setDate(expires.getDate() + 400);
    response.cookies.set(ROLE_COOKIE, ELDER_ROLE, {
      path: '/',
      expires,
      sameSite: 'lax',
    });
  } else if (!elder && has) {
    response.cookies.set(ROLE_COOKIE, '', { path: '/', expires: new Date(0) });
  }
  return response;
}

// 验证签名
async function verifySignature(
  data: string,
  signature: string,
  secret: string
): Promise<boolean> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(secret);
  const messageData = encoder.encode(data);

  try {
    // 导入密钥
    const key = await crypto.subtle.importKey(
      'raw',
      keyData,
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );

    // 将十六进制字符串转换为Uint8Array
    const signatureBuffer = new Uint8Array(
      signature.match(/.{1,2}/g)?.map((byte) => parseInt(byte, 16)) || []
    );

    // 验证签名
    return await crypto.subtle.verify(
      'HMAC',
      key,
      signatureBuffer,
      messageData
    );
  } catch (error) {
    console.error('签名验证失败:', error);
    return false;
  }
}

// 处理认证失败的情况
function handleAuthFailure(
  request: NextRequest,
  pathname: string
): NextResponse {
  // 如果是 API 路由，返回 401 状态码
  if (pathname.startsWith('/api')) {
    return new NextResponse('Unauthorized', { status: 401 });
  }

  // 否则重定向到登录页面
  const loginUrl = new URL('/login', request.url);
  // 保留完整的URL，包括查询参数
  const fullUrl = `${pathname}${request.nextUrl.search}`;
  loginUrl.searchParams.set('redirect', fullUrl);
  return NextResponse.redirect(loginUrl);
}

// 判断是否需要跳过认证的路径
function shouldSkipAuth(pathname: string): boolean {
  const skipPaths = [
    '/_next',
    '/favicon.ico',
    '/robots.txt',
    '/manifest.json',
    '/icons/',
    '/logo.png',
    '/screenshot.png',
    // Android App 安装档：还没装 App 的长辈没登入也要下载得到
    '/download/',
  ];

  return skipPaths.some((path) => pathname.startsWith(path));
}

// 配置middleware匹配规则
export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|login|api/login|api/register|api/logout|api/cron|api/server-config|api/elder-limit).*)',
  ],
};
