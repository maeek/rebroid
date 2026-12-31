import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type MockInstance,
} from 'vitest';
import { createHash } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { DiscDownloadError, openDiscDownload } from './disc-download';

const disc = Buffer.alloc(40_000);
disc.write('CD001', 32_769, 'latin1');
const discHash = createHash('sha256').update(disc).digest('hex');

const answer = (body: Buffer, headers: Record<string, string> = {}) =>
  new Response(new Uint8Array(body), {
    headers: { 'content-length': String(body.length), ...headers },
  });
const redirect = (location: string) =>
  new Response(null, { status: 301, headers: { location } });

describe('openDiscDownload', () => {
  const link = 'https://example.org/stable/virtio-win.iso';
  let fetched: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetched = vi.spyOn(globalThis, 'fetch');
  });
  afterEach(() => fetched.mockRestore());

  const open = (sha256: string | null = null, url = link) =>
    openDiscDownload(url, {
      sha256,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

  it('passes the image on and says what it hashed to', async () => {
    fetched.mockResolvedValueOnce(answer(disc));
    const download = await open(discHash);
    expect(download).toMatchObject({
      host: 'example.org',
      name: 'virtio-win.iso',
      sizeBytes: disc.length,
    });
    expect((await buffer(download.body)).equals(disc)).toBe(true);
    expect(download.sha256()).toBe(discHash);
  });

  it('keeps to HTTPS over a redirect to HTTP, and takes the name at its end', async () => {
    fetched
      .mockResolvedValueOnce(
        redirect('http://example.org/archive/virtio-win-0.1.302.iso'),
      )
      .mockResolvedValueOnce(answer(disc));
    const download = await open();
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      link,
      'https://example.org/archive/virtio-win-0.1.302.iso',
    ]);
    expect(download.name).toBe('virtio-win-0.1.302.iso');
    download.cancel();
  });

  it.each([
    ['another scheme', () => redirect('ftp://example.org/x.iso')],
    ['a loop of redirects', () => redirect('/again.iso')],
    ['a missing page', () => new Response('no', { status: 404 })],
    ['no size', () => new Response('streamed')],
  ])('refuses %s', async (_name, reply) => {
    fetched.mockImplementation(() => Promise.resolve(reply()));
    await expect(open()).rejects.toMatchObject({
      status: 502,
      response: { code: 'guest_tools_link_unavailable' },
    });
  });

  it('never uses a name from the link that is not a plain file name', async () => {
    fetched.mockResolvedValueOnce(answer(disc));
    const download = await open(null, 'https://example.org/a%2F..%2Fb.iso');
    expect(download.name).toBe('guest-tools.iso');
    download.cancel();
  });

  it('fails the body for a page instead of a disc', async () => {
    fetched.mockResolvedValueOnce(answer(Buffer.alloc(40_000, 'x')));
    const { body } = await open();
    await expect(buffer(body)).rejects.toThrow(DiscDownloadError);
  });

  it('fails the body for another hash than the expected one', async () => {
    fetched.mockResolvedValueOnce(answer(disc));
    const { body } = await open('0'.repeat(64));
    await expect(buffer(body)).rejects.toThrow('another SHA-256');
  });
});
