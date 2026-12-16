import { NextResponse } from 'next/server';

import { publicResource, rasterImage } from '@/lib/public-resource';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get('url');
  if (!url)
    return NextResponse.json({ error: 'Missing image URL' }, { status: 400 });
  try {
    const result = await publicResource(url);
    if (
      result.status !== 200 ||
      !rasterImage(result.body, result.contentType)
    ) {
      return NextResponse.json(
        { error: 'Invalid upstream image' },
        { status: 422 }
      );
    }
    return new Response(new Uint8Array(result.body), {
      headers: {
        'Content-Type': result.contentType.split(';')[0],
        'Cache-Control': 'private, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'Upstream unavailable or blocked' },
      { status: 400 }
    );
  }
}
