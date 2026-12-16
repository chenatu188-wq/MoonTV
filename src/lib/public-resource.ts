/** Resolve, validate, and pin each upstream connection; never follow redirects blindly. */
import { lookup } from 'dns/promises';
import http from 'http';
import https from 'https';
import type { LookupFunction } from 'net';
import { isIP } from 'net';

export function publicAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a, b] = address.split('.').map(Number);
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0)) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  // Global unicast only; excludes loopback, ULA, link-local, mapped IPv4, NAT64, multicast.
  return (
    isIP(address) === 6 &&
    /^[23][0-9a-f]{3}:/i.test(address) &&
    !address.toLowerCase().startsWith('2001:db8:')
  );
}

export async function publicResource(
  raw: string,
  maxBytes = 5_000_000,
  redirects = 0
): Promise<{
  body: Buffer;
  contentType: string;
  url: string;
  status: number;
}> {
  if (redirects > 3) throw new Error('Too many redirects');
  const url = new URL(raw);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !['80', '443'].includes(url.port)) ||
    /(^localhost$|\.localhost$|\.internal$|\.local$)/i.test(url.hostname)
  ) {
    throw new Error('Invalid upstream');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address))) {
    throw new Error('Private upstream blocked');
  }
  const address = addresses[0];
  const pinned = ((
    _host: string,
    _options: unknown,
    callback: (err: Error | null, addr: string, family: number) => void
  ) => callback(null, address.address, address.family)) as LookupFunction;
  const result = await new Promise<{
    body: Buffer;
    contentType: string;
    location?: string;
    status: number;
  }>((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        lookup: pinned,
        family: address.family,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Referer: 'https://movie.douban.com/',
        },
      },
      (response) => {
        const status = response.statusCode || 502;
        if ([301, 302, 303, 307, 308].includes(status)) {
          response.destroy();
          resolve({
            body: Buffer.alloc(0),
            contentType: '',
            location: response.headers.location,
            status,
          });
          return;
        }
        if (Number(response.headers['content-length'] || 0) > maxBytes) {
          response.destroy();
          reject(new Error('Upstream too large'));
          return;
        }
        let size = 0;
        const parts: Buffer[] = [];
        response.on('data', (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) {
            response.destroy(new Error('Upstream too large'));
            return;
          }
          parts.push(part);
        });
        response.on('error', reject);
        response.on('end', () =>
          resolve({
            body: Buffer.concat(parts),
            contentType: String(response.headers['content-type'] || ''),
            status,
          })
        );
      }
    );
    const deadline = setTimeout(
      () => req.destroy(new Error('Upstream timeout')),
      10_000
    );
    req.on('close', () => clearTimeout(deadline));
    req.on('error', reject);
  });
  if (result.location)
    return publicResource(
      new URL(result.location, url).href,
      maxBytes,
      redirects + 1
    );
  if (result.status >= 300 && result.status < 400)
    throw new Error('Missing redirect target');
  return { ...result, url: url.href };
}

export function rasterImage(body: Buffer, mime: string): boolean {
  const type = mime.split(';')[0].toLowerCase();
  return (
    (type === 'image/jpeg' &&
      body[0] === 0xff &&
      body[1] === 0xd8 &&
      body[2] === 0xff) ||
    (type === 'image/png' &&
      body
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (type === 'image/gif' &&
      /^GIF8[79]a/.test(body.subarray(0, 6).toString())) ||
    (type === 'image/webp' &&
      body.subarray(0, 4).toString() === 'RIFF' &&
      body.subarray(8, 12).toString() === 'WEBP') ||
    (type === 'image/avif' &&
      body.subarray(4, 8).toString() === 'ftyp' &&
      /^avif|^avis/.test(body.subarray(8, 12).toString()))
  );
}
