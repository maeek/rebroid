import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  type Mock,
} from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { Readable } from 'node:stream';
import { LibvirtAdapterError } from '@rebroid/libvirt-adapter/contracts';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import { registerVolumeUploadRoutes } from './volume-upload-routes';

const host = 'rebroid.example.com';
const pool = '11111111-2222-4333-8444-555555555555';
const letters = 'abcdefab-2222-4333-8444-555555555555';
const headers = {
  cookie: 'next-auth.session-token=abc',
  host,
  origin: `https://${host}`,
  'x-rebroid-volume-upload': '1',
  'content-type': 'application/octet-stream',
};
const url = (name = 'disk.qcow2') =>
  `/virtual-machines/transfer/volumes?host=lab-1&pool=${pool}&name=${name}`;

let fastify: FastifyInstance;
let allowed: boolean;
let assertEnabled: Mock;
let upload: Mock;
let recorded: Array<Record<string, unknown>>;

beforeEach(async () => {
  allowed = true;
  assertEnabled = vi.fn();
  recorded = [];
  upload = vi.fn(async (_caller, _ref, _spec, body: Readable) => {
    for await (const chunk of body) void chunk;
  });
  fastify = Fastify();
  await registerVolumeUploadRoutes(fastify, {
    features: { assertEnabled },
    authorization: {
      authorize: async () =>
        allowed ? { userId: 'admin', label: 'Admin' } : null,
      record: async (_identity, report) => {
        recorded.push({ ...report });
        return true;
      },
    },
    pools: { uploadVolume: upload },
  });
});

afterEach(() => fastify.close());

const post = (
  path: string,
  extra: Record<string, string> = {},
  payload: Buffer | string = 'abcdef',
) =>
  fastify.inject({
    method: 'POST',
    url: path,
    headers: { ...headers, ...extra },
    payload,
  });

describe('volume upload route', () => {
  it('streams the body to the pool service as an administrator and audits it', async () => {
    const response = await post(url());

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ name: 'disk.qcow2', sizeBytes: 6 });
    expect(upload.mock.calls[0].slice(0, 3)).toEqual([
      { userId: 'admin', scope: 'all' },
      { hostId: 'lab-1', uuid: pool },
      { name: 'disk.qcow2', sizeBytes: 6 },
    ]);
    expect(recorded).toEqual([
      expect.objectContaining({ name: 'disk.qcow2', outcome: 'success' }),
    ]);
  });

  it('names the pool in lower case to the service', async () => {
    await post(url().replace(pool, letters.toUpperCase()));

    expect(upload.mock.calls[0][1]).toEqual({ hostId: 'lab-1', uuid: letters });
  });

  it('refuses a request web does not authorize, before the service', async () => {
    allowed = false;
    expect((await post(url())).statusCode).toBe(403);
    expect(upload).not.toHaveBeenCalled();
  });

  it('refuses an upload while virtual machines are off', async () => {
    assertEnabled.mockImplementation((feature) => {
      throw new FeatureDisabledException(feature);
    });
    const response = await post(url());
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'feature_disabled' });
    expect(assertEnabled).toHaveBeenCalledWith('feature.virtual-machines');
    expect(upload).not.toHaveBeenCalled();
  });

  it('refuses a missing header, a foreign origin and an unsafe or unknown name', async () => {
    expect(
      (await post(url(), { 'x-rebroid-volume-upload': '0' })).statusCode,
    ).toBe(400);
    expect(
      (await post(url(), { origin: 'https://evil.example.com' })).statusCode,
    ).toBe(403);
    expect((await post(url('disk.vmdk'))).statusCode).toBe(400);
    expect((await post(url('..%2Fdisk.qcow2'))).statusCode).toBe(400);
    expect(
      (await post(url(), { 'content-type': 'text/plain' })).statusCode,
    ).toBe(415);
    expect(upload).not.toHaveBeenCalled();
  });

  it('maps adapter failures to safe results and audits the failure', async () => {
    upload.mockRejectedValueOnce(
      new LibvirtAdapterError('InvalidState', undefined, 'volume_exists'),
    );
    const exists = await post(url());
    expect(exists.statusCode).toBe(409);
    expect(exists.json()).toMatchObject({ code: 'conflict' });

    upload.mockRejectedValueOnce(
      new LibvirtAdapterError(
        'InvalidState',
        'Not enough.',
        'insufficient_space',
      ),
    );
    const full = await post(url());
    expect(full.statusCode).toBe(507);
    expect(full.json()).toMatchObject({ code: 'insufficient_space' });

    upload.mockRejectedValueOnce(new Error('raw /secret/path failure'));
    const other = await post(url());
    expect(other.statusCode).toBe(500);
    expect(JSON.stringify(other.json())).not.toContain('secret');

    await new Promise((resolve) => setImmediate(resolve));
    expect(recorded.map((entry) => entry.outcome)).toEqual([
      'failure',
      'failure',
      'failure',
    ]);
  });
});
