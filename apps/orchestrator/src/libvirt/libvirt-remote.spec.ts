import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { LibvirtHost, LibvirtPorts } from '@rebroid/libvirt-adapter';
import {
  type MachineBlueprint,
  type MachineDefinitionChange,
  type MachineDefinitionOutcome,
  MachineTuningInputError,
} from '@rebroid/libvirt-adapter/contracts';
import {
  freshHostSeed,
  InMemoryLibvirt,
} from '@rebroid/libvirt-adapter/testing';
import {
  type AgentLoopback,
  startAgentLoopback,
} from './testing/agent-loopback';

const seed = freshHostSeed('h1');
const ref = { hostId: 'h1', uuid: seed.machines[0].uuid };

const blueprint: MachineBlueprint = {
  name: 'lab',
  uuid: '6b3f0d2a-4c1e-4f7a-9a51-0c2d7e1f8a01',
  osId: null,
  vcpus: 2,
  memoryMib: 2048,
  firmware: 'uefi',
  tpm: true,
  cpuMode: 'host-passthrough',
  clock: 'utc',
  hyperv: false,
  diskBus: 'virtio',
  disks: [
    {
      kind: 'clone',
      poolUuid: seed.pools[0].uuid,
      volume: 'lab.qcow2',
      from: { poolUuid: seed.pools[0].uuid, volume: 'base.qcow2' },
      mode: 'linked',
      sizeBytes: null,
    },
  ],
  cdrom: null,
  network: { kind: 'network', name: 'default', mac: null },
  nicModel: 'virtio',
  video: 'virtio',
  sound: false,
  guestAgent: true,
};

describe('changes on a host behind an agent', () => {
  const create =
    vi.fn<
      (
        ...args: Parameters<LibvirtPorts['machineProvisioning']['create']>
      ) => Promise<{ uuid: string }>
    >();
  const apply =
    vi.fn<
      (
        ...args: Parameters<LibvirtPorts['machineDefinition']['apply']>
      ) => Promise<MachineDefinitionOutcome>
    >();
  const setMemoryLimits =
    vi.fn<
      (
        ...args: Parameters<LibvirtPorts['machineTuning']['setMemoryLimits']>
      ) => Promise<void>
    >();
  const setVcpus =
    vi.fn<
      (
        ...args: Parameters<LibvirtPorts['machineTuning']['setVcpus']>
      ) => Promise<void>
    >();
  let fake: InMemoryLibvirt;
  let loopback: AgentLoopback;
  let ports: LibvirtPorts;

  beforeAll(async () => {
    fake = new InMemoryLibvirt([{ id: 'h1', seed }]);
    const view = fake.hostView('h1');
    const host: LibvirtHost = {
      ...view,
      ports: {
        ...view.ports,
        machineProvisioning: { ...view.ports.machineProvisioning, create },
        machineDefinition: { ...view.ports.machineDefinition, apply },
        machineTuning: {
          ...view.ports.machineTuning,
          setMemoryLimits,
          setVcpus,
        },
      },
    };
    loopback = await startAgentLoopback([host]);
    ports = loopback.ports;
  });

  afterAll(() => loopback?.close());

  it('creates a machine from its blueprint', async () => {
    create.mockResolvedValue({ uuid: blueprint.uuid });

    await expect(
      ports.machineProvisioning.create('h1', blueprint, null),
    ).resolves.toEqual({ uuid: blueprint.uuid });

    expect(create.mock.calls[0].slice(0, 3)).toEqual(['h1', blueprint, null]);
  });

  it('applies a definition change and brings its outcome back', async () => {
    const outcome: MachineDefinitionOutcome = {
      status: 'invalid',
      errors: [{ deviceId: 'disk:vda', field: 'bus', code: 'invalid' }],
    };
    apply.mockResolvedValue(outcome);
    const change: MachineDefinitionChange = {
      expectedRevision: 'r1',
      resources: { vcpus: 4, memoryMiB: 4096 },
      devices: [
        { op: 'update', id: 'disk:vda', fields: { bus: 'ide', serial: null } },
        { op: 'remove', id: 'sound:0' },
      ],
    };

    await expect(ports.machineDefinition.apply(ref, change)).resolves.toEqual(
      outcome,
    );

    expect(apply.mock.calls[0].slice(0, 2)).toEqual([ref, change]);
  });

  it('tells an absent memory limit from an unlimited one', async () => {
    setMemoryLimits.mockResolvedValue();

    await ports.machineTuning.setMemoryLimits(
      ref,
      { hardLimitKib: null, softLimitKib: 1024 },
      'both',
    );

    expect(setMemoryLimits.mock.calls[0][1]).toStrictEqual({
      hardLimitKib: null,
      softLimitKib: 1024,
    });
  });

  it('brings a tuning input error back as one', async () => {
    setVcpus.mockRejectedValue(
      new MachineTuningInputError(
        'value_out_of_range',
        'count',
        'The machine has at most 4 virtual CPUs.',
      ),
    );

    const failure = ports.machineTuning.setVcpus(ref, 99, 'live');

    await expect(failure).rejects.toBeInstanceOf(MachineTuningInputError);
    await expect(failure).rejects.toMatchObject({
      code: 'value_out_of_range',
      field: 'count',
      message: 'The machine has at most 4 virtual CPUs.',
    });
  });

  it('uploads a volume', async () => {
    const body = Buffer.alloc(3 * 1024 * 1024, 7);

    await ports.storagePools.uploadVolume(
      { hostId: 'h1', uuid: seed.pools[0].uuid },
      { name: 'upload.img', sizeBytes: body.length },
      Readable.from([body.subarray(0, 100_000), body.subarray(100_000)]),
    );

    expect(
      await ports.inventory.listVolumes('h1', seed.pools[0].uuid),
    ).toContainEqual(
      expect.objectContaining({
        name: 'upload.img',
        capacityBytes: body.length,
      }),
    );
  });
});
