import { it, expect, vi } from 'vitest';
import { PassThrough, Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { consumeSingleFileUpload } from './http-upload';

it.each(['abort', 'close'])(
  'stops the file consumer on request %s',
  async (event) => {
    const input = new PassThrough();
    const request = Object.assign(input, {
      headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
    });
    const consume = vi.fn((stream: Readable) => text(stream));
    const result = consumeSingleFileUpload({
      request,
      fieldName: 'file',
      maxBytes: 16,
      missingError: () => new Error('missing'),
      limitError: () => new Error('too large'),
      canceledError: () => new Error('canceled'),
      consume,
    });
    input.write(
      '--boundary\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\n\r\npartial',
    );
    const file = consume.mock.calls[0][0];
    if (event === 'abort') request.emit('aborted');
    else request.destroy();
    await expect(result).rejects.toThrow('canceled');
    expect(file.destroyed).toBe(true);
    input.destroy();
  },
);

it('rejects a request that disconnected before upload preparation completed', () => {
  const request = Object.assign(new PassThrough(), {
    headers: { 'content-type': 'multipart/form-data; boundary=boundary' },
  });
  request.destroy();
  const consume = vi.fn();
  expect(() =>
    consumeSingleFileUpload({
      request,
      consume,
      fieldName: 'file',
      maxBytes: 16,
      missingError: () => new Error('missing'),
      limitError: () => new Error('too large'),
      canceledError: () => new Error('canceled'),
    }),
  ).toThrow('canceled');
  expect(consume).not.toHaveBeenCalled();
});
