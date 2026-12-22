import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  diskTargetPattern,
  isHostPath,
  libvirtNamePattern,
} from '@rebroid/core/virtual-machines/limits';
import {
  CHECKPOINT_NAME_PATTERN,
  DISK_TARGET_PATTERN,
  isStoragePoolTargetPath,
  MACHINE_NAME_PATTERN,
  STORAGE_POOL_NAME_PATTERN,
} from '@rebroid/libvirt-adapter/contracts';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { MachineStorageService } from '../storage/machine-storage.service';
import { requestValidation } from '../testing/request-validation';
import { MachineStorageController } from './machine-storage.controller';

const url =
  '/virtual-machines/hosts/a/machines/a0000000-0000-4000-8000-000000000001/storage';
const headers = {
  'x-rebroid-vm-user': 'admin',
  'x-rebroid-vm-scope': 'all',
};
const expectedChainRevision = 'a'.repeat(64);
const commit = { kind: 'commit', active: true, base: 1, expectedChainRevision };
const destination = { path: '/images/copy.raw', format: 'raw' };

describe('machine storage routes', () => {
  let server: NestFastifyApplication;
  const storage = {
    startBlockJob: jest.fn(),
    createCheckpoint: jest.fn(),
    beginBackup: jest.fn(),
    freezeFilesystems: jest.fn(),
  };

  beforeEach(async () => {
    for (const method of Object.values(storage)) method.mockReset();
    storage.startBlockJob.mockResolvedValue(null);
    storage.createCheckpoint.mockResolvedValue({});
    storage.freezeFilesystems.mockResolvedValue(2);
    const module = await Test.createTestingModule({
      controllers: [MachineStorageController],
      providers: [
        { provide: MachineStorageService, useValue: storage },
        {
          provide: FeatureFlagsService,
          useValue: { assertEnabled: () => undefined },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  const post = (path: string, payload?: object) =>
    server.inject({ method: 'POST', url: `${url}/${path}`, headers, payload });

  it.each([
    [{ kind: 'pull', bandwidthMiBs: 0 }, { kind: 'pull' }],
    [
      { kind: 'rebase', bandwidthMiBs: 5 },
      { kind: 'rebase', base: null, bandwidthMiBs: 5 },
    ],
    [
      { kind: 'commit', base: 1, top: 3, expectedChainRevision },
      { kind: 'commit', active: false, base: 1, top: 3 },
    ],
    [
      { kind: 'commit', active: true, base: 1, expectedChainRevision },
      { kind: 'commit', active: true, base: 1 },
    ],
    [
      { kind: 'copy', destination },
      {
        kind: 'copy',
        destination: { type: 'file', ...destination },
        shallow: false,
        reuseExternal: false,
      },
    ],
  ])('starts the block job %j', async (body, request) => {
    const response = await post('disks/vda/job', body);
    expect(response.statusCode).toBe(200);
    expect(storage.startBlockJob.mock.lastCall?.slice(2)).toEqual([
      'vda',
      request,
      'expectedChainRevision' in body ? expectedChainRevision : undefined,
    ]);
  });

  it('leaves a blank description out of a checkpoint', async () => {
    const disks = [{ target: 'vda', include: true }];
    await post('checkpoints', { name: 'cp-1', description: ' ', disks });
    expect(storage.createCheckpoint.mock.lastCall?.[2]).toEqual({
      name: 'cp-1',
      disks,
    });
    await post('checkpoints', { name: 'cp-1', description: ' before ' });
    expect(storage.createCheckpoint.mock.lastCall?.[2]).toEqual({
      name: 'cp-1',
      description: 'before',
    });
  });

  it('starts a qcow2 backup', async () => {
    const body = {
      disks: [{ target: 'vda', include: true }],
      destinationDir: '/var/backups',
      checkpointName: 'cp-2',
    };
    expect((await post('backup', body)).statusCode).toBe(204);
    expect(storage.beginBackup.mock.lastCall?.[2]).toEqual({
      ...body,
      format: 'qcow2',
    });
  });

  it('freezes every filesystem without a body', async () => {
    const response = await post('filesystems/freeze');
    expect(response.json()).toEqual({ count: 2 });
    expect(storage.freezeFilesystems.mock.lastCall?.[2]).toBeUndefined();
  });

  it.each([
    [
      'disks/vda/job',
      { kind: 'copy', destination: { ...destination, path: '/' } },
      'destination',
    ],
    [
      'disks/vda/job',
      { kind: 'copy', destination: { ...destination, more: 1 } },
      'destination',
    ],
    ['disks/vda/job', { kind: 'pull', active: null }, 'active'],
    ['disks/vda/job', { kind: 'copy' }, 'destination'],
    ['disks/vda/job', { ...commit, base: undefined }, 'base'],
    ['disks/vda/job', { ...commit, base: null }, 'base'],
    ['disks/vda/job', { ...commit, active: false }, 'top'],
    ['disks/vda/job', { ...commit, top: 2 }, 'top'],
    [
      'disks/vda/job',
      { ...commit, expectedChainRevision: undefined },
      'expectedChainRevision',
    ],
    ['disks/vda/resize', { bytes: 0 }, 'bytes'],
    ['checkpoints', { name: 'cp-1', disks: [[]] }, 'disks'],
    ['backup', { disks: [], destinationDir: '/var/backups' }, 'disks'],
    ['filesystems/thaw', { mountpoints: null }, 'mountpoints'],
  ])('refuses %s with %j', async (path, body, field) => {
    const response = await post(path, body);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ fields: [field] });
  });
});

it('checks names and paths in requests as the adapter does', () => {
  expect(libvirtNamePattern).toEqual(MACHINE_NAME_PATTERN);
  expect(libvirtNamePattern).toEqual(CHECKPOINT_NAME_PATTERN);
  expect(libvirtNamePattern).toEqual(STORAGE_POOL_NAME_PATTERN);
  expect(diskTargetPattern).toEqual(DISK_TARGET_PATTERN);
  const characters = Array.from({ length: 0x100 }, (_, code) =>
    String.fromCharCode(code),
  );
  const paths = [
    ...characters.map((character) => `/a${character}`),
    ...['', '/', 'a', '/..', '/a/../b', '/a..b'],
    `/${'x'.repeat(4095)}`,
    `/${'x'.repeat(4096)}`,
  ];
  expect(paths.filter(isHostPath)).toEqual(
    paths.filter(isStoragePoolTargetPath),
  );
});
