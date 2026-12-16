/** @jest-environment node */
import { publicAddress, publicResource, rasterImage } from './public-resource';

it('blocks local, private, metadata, CGNAT and mapped addresses', () => {
  for (const address of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    'fc00::1',
  ]) {
    expect(publicAddress(address)).toBe(false);
  }
  expect(publicAddress('8.8.8.8')).toBe(true);
  expect(publicAddress('2606:4700:4700::1111')).toBe(true);
});
it('rejects dangerous protocols and literal private destinations without fetching', async () => {
  for (const url of [
    'file:///etc/passwd',
    'http://localhost/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'https://user:password@example.com/',
    'http://example.com:8080/',
  ]) {
    await expect(publicResource(url)).rejects.toThrow();
  }
});
it('does not trust an HTML or SVG response labelled as an image', () => {
  expect(rasterImage(Buffer.from('<script>bad</script>'), 'image/png')).toBe(
    false
  );
  expect(rasterImage(Buffer.from('<svg/>'), 'image/svg+xml')).toBe(false);
  expect(rasterImage(Buffer.from([0xff, 0xd8, 0xff]), 'image/jpeg')).toBe(true);
});
