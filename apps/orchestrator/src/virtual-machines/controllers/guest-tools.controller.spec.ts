import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  beforeAll,
  vi,
} from 'vitest';
import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  LIBVIRT_MACHINE_DEFINITION,
  LIBVIRT_MACHINE_STORAGE,
  type MachineRef,
  type MediaChange,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { JOB_LOG } from '../../job-log/contracts/job-log.port';
import { GuestToolsDownloadService } from '../guest-tools/guest-tools-download.service';
import { GuestToolsService } from '../guest-tools/guest-tools.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { StoragePoolLifecycleService } from '../lifecycle/storage-pool-lifecycle.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import {
  lifecycleMachines as machines,
  openLifecycleWorld,
} from '../testing/lifecycle-world';
import {
  MachineGuestToolsController,
  PoolGuestToolsController,
} from './guest-tools.controller';
import { HostInventoryController } from './host-inventory.controller';
import { StoragePoolActionsController } from './storage-pool-actions.controller';

const [seedA, seedB] = seedHosts(['a', 'b']);
const pool = 'a2000000-0000-4000-8000-000000000001';
const admin = { 'x-rebroid-vm-user': 'admin', 'x-rebroid-vm-scope': 'all' };
const alice = { 'x-rebroid-vm-user': 'alice', 'x-rebroid-vm-scope': 'owner' };
const bob = { 'x-rebroid-vm-user': 'bob', 'x-rebroid-vm-scope': 'owner' };
const poolUrl = `/virtual-machines/hosts/a/storage-pools/${pool}`;
const toolsUrl = ({ hostId, uuid }: MachineRef) =>
  `/virtual-machines/hosts/${hostId}/machines/${uuid}/guest-tools`;

const disc = Buffer.alloc(40_000);
disc.write('CD001', 32_769, 'latin1');

/** One CD drive for each machine, which starts out with `drives`. */
const fakeDrives = (poolName: string) => {
  const drives = new Map<string, string | null>([['sda', null]]);
  const changes: MediaChange[] = [];
  return {
    drives,
    changes,
    storage: {
      listDisks: async () =>
        [...drives].map(([target, volume]) => ({
          target,
          device: 'cdrom',
          source: volume && { kind: 'volume', pool: poolName, volume },
        })),
      setMedia: async (_ref: MachineRef, change: MediaChange) => {
        changes.push(change);
        if (change.target === null) return { appliesAt: 'next-start' };
        drives.set(change.target, change.volume?.volume ?? null);
        return { appliesAt: 'now' };
      },
    },
    definitions: {
      read: async () => ({ running: true, persistent: true, devices: [] }),
    },
  };
};

describe('guest tools routes', () => {
  let server: NestFastifyApplication;
  let world: Awaited<ReturnType<typeof openLifecycleWorld>>;
  let media: ReturnType<typeof fakeDrives>;
  const ended = vi.fn();
  const job = {
    id: 'job',
    line: vi.fn(),
    progress: vi.fn(),
    facts: vi.fn(),
    succeed: () => ended('succeeded'),
    fail: (error: string) => ended(error),
    cancel: vi.fn(),
  };

  beforeAll(() => {
    Logger.overrideLogger(false);
  });

  beforeEach(async () => {
    ended.mockClear();
    const fake = new InMemoryLibvirt([
      { id: 'a', seed: seedA },
      { id: 'b', seed: seedB },
    ]);
    world = await openLifecycleWorld(fake);
    const { pools } = world.model.listStoragePools(
      { userId: 'admin', scope: 'all' },
      'a',
    );
    media = fakeDrives(pools.find(({ uuid }) => uuid === pool)?.name ?? '');
    server = await serveControllers({
      controllers: [
        MachineGuestToolsController,
        PoolGuestToolsController,
        HostInventoryController,
        StoragePoolActionsController,
      ],
      providers: [
        GuestToolsService,
        GuestToolsDownloadService,
        world.database.guestToolsProvider,
        { provide: InventoryReadModel, useValue: world.model },
        { provide: VirtualMachineLifecycleService, useValue: world.lifecycle },
        {
          provide: StoragePoolLifecycleService,
          useValue: new StoragePoolLifecycleService(
            world.changes,
            fake.storagePoolLifecyclePort,
            world.model,
          ),
        },
        { provide: LIBVIRT_MACHINE_STORAGE, useValue: media.storage },
        { provide: LIBVIRT_MACHINE_DEFINITION, useValue: media.definitions },
        { provide: JOB_LOG, useValue: { start: () => job } },
      ],
      features: { assertEnabled: () => undefined },
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await server.close();
    await world.close();
  });

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    headers: Record<string, string> = admin,
    payload?: object,
  ) => server.inject({ method, url, headers, payload });

  /** Serves `body` for every download. */
  const serve = (body: Buffer) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(new Uint8Array(body), {
          headers: { 'content-length': String(body.length) },
        }),
    );
  const settled = async () => {
    for (let turn = 0; turn < 200 && ended.mock.calls.length === 0; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 5));
    return ended.mock.calls[0]?.[0] as string;
  };
  const download = async (
    name = 'tools.iso',
    payload: { sha256?: string } = {},
  ) => {
    serve(disc);
    const response = await call(
      'POST',
      `${poolUrl}/guest-tools/download`,
      admin,
      {
        url: `https://example.org/${name}`,
        ...payload,
      },
    );
    const result = await settled();
    ended.mockClear();
    return { response, result };
  };
  const toolsOf = async (ref: MachineRef, headers = alice) =>
    (await call('GET', toolsUrl(ref), headers)).json();
  const stored = async (): Promise<{
    volumes: { name: string }[];
    guestTools: string[];
  }> => (await call('GET', `${poolUrl}/volumes`)).json();

  it('downloads a disc, approves it and lets the owner of a machine insert it', async () => {
    const { response, result } = await download();
    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({
      volume: 'tools.iso',
      sizeBytes: disc.length,
    });
    expect(result).toBe('succeeded');
    expect(await stored()).toMatchObject({
      volumes: expect.arrayContaining([
        expect.objectContaining({ name: 'tools.iso' }),
      ]),
      guestTools: ['tools.iso'],
    });
    expect(await world.database.guestTools.listHost('a')).toEqual([
      expect.objectContaining({
        sourceUrl: 'https://example.org/tools.iso',
        sha256: createHash('sha256').update(disc).digest('hex'),
        approvedByUserId: 'admin',
      }),
    ]);

    const { tools, inserted, replacesDisc } = await toolsOf(machines.web);
    expect(tools).toEqual([{ id: expect.any(String), name: 'tools.iso' }]);
    expect({ inserted, replacesDisc }).toEqual({
      inserted: null,
      replacesDisc: false,
    });

    const put = await call('POST', toolsUrl(machines.web), alice, {
      id: tools[0].id,
    });
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual({ appliesAt: 'now' });
    expect(media.drives.get('sda')).toBe('tools.iso');
    expect((await toolsOf(machines.web)).inserted).toEqual({
      id: tools[0].id,
      appliesAt: 'now',
    });

    const out = await call('DELETE', toolsUrl(machines.web), alice);
    expect(out.json()).toEqual({ appliesAt: 'now' });
    expect(media.drives.get('sda')).toBeNull();
  });

  it('keeps no image that hashes to something else', async () => {
    const { result } = await download('tools.iso', { sha256: '0'.repeat(64) });
    expect(result).toContain('another SHA-256');
    expect((await stored()).volumes.map(({ name }) => name)).not.toContain(
      'tools.iso',
    );
    expect(await world.database.guestTools.listHost('a')).toEqual([]);
  });

  it('refuses a name that is taken, and a link without HTTPS', async () => {
    await download();
    const { response } = await download();
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'volume_exists' });
    const plain = await call('POST', `${poolUrl}/guest-tools/download`, admin, {
      url: 'http://example.org/tools.iso',
    });
    expect(plain.statusCode).toBe(400);
  });

  it('takes another disc out only when asked, and never ejects it', async () => {
    await download();
    media.drives.set('sda', 'install.iso');
    const { tools, replacesDisc } = await toolsOf(machines.web);
    expect(replacesDisc).toBe(true);
    await call('DELETE', toolsUrl(machines.web), alice);
    expect(media.changes).toEqual([]);

    const [{ id }] = tools;
    const refused = await call('POST', toolsUrl(machines.web), alice, { id });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'guest_tools_replaces_disc' });
    expect(media.drives.get('sda')).toBe('install.iso');

    await call('POST', toolsUrl(machines.web), alice, { id, replace: true });
    expect(media.drives.get('sda')).toBe('tools.iso');
  });

  it('adds a drive to a machine without one', async () => {
    await download();
    media.drives.clear();
    const { tools } = await toolsOf(machines.web);
    const put = await call('POST', toolsUrl(machines.web), alice, {
      id: tools[0].id,
    });
    expect(put.json()).toEqual({ appliesAt: 'next-start' });
    expect(media.changes[0].target).toBeNull();
  });

  it('offers only what is approved, on the same host, for machines that the caller sees', async () => {
    await download();
    const [{ id }] = (await toolsOf(machines.web)).tools;
    expect((await call('GET', toolsUrl(machines.web), bob)).statusCode).toBe(
      404,
    );
    expect(
      (await call('POST', toolsUrl(machines.web), bob, { id })).statusCode,
    ).toBe(404);
    expect((await toolsOf(machines.ci, bob)).tools).toEqual([]);
    expect(
      (await call('POST', toolsUrl(machines.ci), bob, { id })).statusCode,
    ).toBe(404);

    const approve = (approved: boolean, headers = admin) =>
      call('PUT', `${poolUrl}/volumes/tools.iso/guest-tools`, headers, {
        approved,
      });
    expect((await approve(false, alice)).statusCode).toBe(403);
    expect((await approve(false)).statusCode).toBe(204);
    expect((await toolsOf(machines.web)).tools).toEqual([]);
    expect(
      (await call('POST', toolsUrl(machines.web), alice, { id })).statusCode,
    ).toBe(404);
    expect(media.changes).toEqual([]);
    expect((await approve(true)).statusCode).toBe(204);
    expect((await toolsOf(machines.web)).tools).toHaveLength(1);
  });

  it('approves only a disc that is there', async () => {
    const [other] = (await stored()).volumes;
    const approve = (name: string) =>
      call('PUT', `${poolUrl}/volumes/${name}/guest-tools`, admin, {
        approved: true,
      });
    expect((await approve('missing.iso')).statusCode).toBe(404);
    expect((await approve(other.name)).json()).toMatchObject({
      code: 'guest_tools_not_a_disc',
    });
  });

  it('forgets the approval with the volume', async () => {
    await download();
    const gone = await call('DELETE', `${poolUrl}/volumes/tools.iso`);
    expect(gone.statusCode).toBe(204);
    expect(await world.database.guestTools.listHost('a')).toEqual([]);
  });
});
