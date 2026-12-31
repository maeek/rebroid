import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
  type MockInstance,
} from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { VolumeUploadAuthorizationService } from './volume-upload-authorization.service';

const service = new VolumeUploadAuthorizationService(
  new ConfigService({
    app: { webInternalUrl: 'http://web.test', sharedSecret: 'test-secret' },
  }),
);
const credentials = { host: 'rebroid.test', cookie: 'session=1' };
const identity = { userId: 'admin', label: 'Admin' };
const report = {
  hostId: 'local',
  poolUuid: '11111111-1111-1111-1111-111111111111',
  name: 'debian.iso',
  sizeBytes: 7,
  outcome: 'success',
} as const;

describe(VolumeUploadAuthorizationService.name, () => {
  let warn: MockInstance;
  let send: MockInstance<typeof fetch>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockReturnValue();
    send = vi.spyOn(globalThis, 'fetch');
  });

  it('lets in only an account that web names', async () => {
    send.mockResolvedValueOnce(Response.json(identity));
    await expect(service.authorize(credentials)).resolves.toEqual(identity);
    send.mockResolvedValueOnce(Response.json({ ok: true }));
    await expect(service.authorize(credentials)).resolves.toBeNull();
    send.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(service.authorize(credentials)).resolves.toBeNull();
    send.mockRejectedValueOnce(new Error('refused'));
    await expect(service.authorize(credentials)).resolves.toBeNull();
  });

  it('says whether web recorded the upload', async () => {
    send.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(service.record(identity, report)).resolves.toBe(true);
    expect(JSON.parse(send.mock.calls[0][1]!.body as string)).toEqual({
      ...identity,
      ...report,
    });
    send.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(service.record(identity, report)).resolves.toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
