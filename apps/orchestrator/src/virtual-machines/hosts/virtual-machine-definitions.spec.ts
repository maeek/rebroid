import { Logger } from '@nestjs/common';
import {
  LibvirtAdapterError,
  type LibvirtNetworkConfigPort,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { VirtualMachineDefinitions } from './virtual-machine-definitions';

const [seedA, seedB] = seedHosts(['a', 'b']);
const web = 'a0000000-0000-4000-8000-000000000001';
const folder = 'virtual-machines/Lab_one-a';

describe('the definitions of virtual machines for a backup', () => {
  let fake: InMemoryLibvirt;
  let enabled: boolean;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    enabled = true;
    fake = new InMemoryLibvirt([
      { id: 'a', name: 'Lab one', seed: seedA },
      { id: 'b', name: 'Lab two', seed: seedB },
    ]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  const read = (signal = new AbortController().signal) =>
    new VirtualMachineDefinitions(
      { isEnabled: () => enabled } as never,
      { list: () => fake.list() } as never,
      fake.inventoryPort,
      fake.insightsPort,
      {
        read: async (ref, limit) => ({
          config: await fake.getNetworkXml(ref, limit),
        }),
      } as Pick<
        LibvirtNetworkConfigPort,
        'read'
      > as unknown as LibvirtNetworkConfigPort,
    ).read(signal);

  const onHost = (files: { path: string }[], host = folder) =>
    files.map(({ path }) => path).filter((path) => path.startsWith(host));

  it('reads the machines, networks and storage of every host', async () => {
    const { files, gaps } = await read();

    expect(gaps).toEqual([]);
    expect(onHost(files)).toEqual([
      `${folder}/machines/a-db-a0000000.xml`,
      `${folder}/machines/a-scratch-a0000000.xml`,
      `${folder}/machines/a-web-a0000000.xml`,
      `${folder}/networks/a-isolated-a1000000.xml`,
      `${folder}/networks/a-nat-a1000000.xml`,
      `${folder}/storage/a-images-a2000000.xml`,
      `${folder}/storage/a-nas-a2000000.xml`,
    ]);
    expect(onHost(files, 'virtual-machines/Lab_two-b')).not.toEqual([]);
    expect(files.map(({ content }) => content).join()).not.toContain(
      'console-secret',
    );
  });

  it('takes the stored definition of a running machine, not that of its run', async () => {
    jest.spyOn(fake, 'insightsPort', 'get').mockReturnValue({
      ...fake.insightsPort,
      pendingChanges: async ({ uuid }: { uuid: string }) => ({
        running: uuid === web,
        changes: [],
        xml:
          uuid === web ? { running: '<run/>', next: '<stored/>' } : undefined,
      }),
    } as never);

    const { files } = await read();

    expect(files.find(({ path }) => path.includes('a-web'))?.content).toBe(
      '<stored/>',
    );
    expect(files.find(({ path }) => path.includes('a-db'))?.content).toContain(
      '<name>a-db</name>',
    );
  });

  it('names a host that is away and reads the others', async () => {
    fake.drop('a');

    const { files, gaps } = await read();

    expect(gaps).toEqual([{ host: 'Lab one', reason: 'away' }]);
    expect(onHost(files)).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
  });

  it('keeps what an agent of an older release can read', async () => {
    fake.failNext('getStoragePoolXml', new LibvirtAdapterError('Unsupported'), {
      hostId: 'a',
      times: 2,
    });

    const { files, gaps } = await read();

    expect(gaps).toEqual([{ host: 'Lab one', reason: 'incomplete' }]);
    expect(onHost(files)).toHaveLength(5);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('does not miss what was removed since the host was listed', async () => {
    fake.failNext('getStoragePoolXml', new LibvirtAdapterError('NotFound'), {
      hostId: 'a',
    });

    const { files, gaps } = await read();

    expect(gaps).toEqual([]);
    expect(onHost(files)).toHaveLength(6);
  });

  it('gives a host that does not answer a limited time', async () => {
    const limit = new AbortController();
    jest.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
    // Like the adapter, which ends a call when its signal does.
    const pools = jest
      .spyOn(fake, 'getStoragePoolXml')
      .mockImplementation(
        (_ref, signal) =>
          new Promise((_resolve, reject) =>
            signal!.addEventListener('abort', () =>
              reject(new LibvirtAdapterError('Timeout')),
            ),
          ),
      );

    const reading = read();
    while (pools.mock.calls.length < 3)
      await new Promise((resolve) => setImmediate(resolve));
    limit.abort();
    const { files, gaps } = await reading;

    expect(gaps).toEqual([
      { host: 'Lab one', reason: 'incomplete' },
      { host: 'Lab two', reason: 'incomplete' },
    ]);
    expect(onHost(files)).toHaveLength(5);
  });

  it('stops with the backup', async () => {
    await expect(
      read(AbortSignal.abort(new Error('cancelled'))),
    ).rejects.toThrow('cancelled');
  });

  it('leaves out hosts that are turned off', async () => {
    fake.updateHost('a', { enabled: false });

    const { files, gaps } = await read();

    expect(gaps).toEqual([]);
    expect(onHost(files)).toEqual([]);
  });

  it('asks no host while virtual machines are off', async () => {
    enabled = false;

    expect(await read()).toEqual({ files: [], gaps: [] });
    expect(fake.calls).toEqual([]);
  });
});
