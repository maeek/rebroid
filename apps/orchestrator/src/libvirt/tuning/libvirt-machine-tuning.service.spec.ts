import {
  DomainVcpuFlags,
  DomainXMLFlags,
  ErrorNumber,
  type LibvirtClient,
  type NonnullDomain,
  type TypedParam,
} from '@rebroid/libvirt-rpc';
import { mapLibvirtError } from '../connection/error-mapping';
import type {
  HostCallFunction,
  HostCallOptions,
} from '../connection/host-call';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { MachineTuningInputError } from '../contracts/libvirt-machine-tuning';
import { parseUuid } from '../inventory/uuid';
import { libvirtError } from '../testing/fake-libvirt';
import { LibvirtMachineTuningService } from './libvirt-machine-tuning.service';
import { MEMORY_PARAM_UNLIMITED, uintParam, ullongParam } from './typed-params';

const UUID = '11111111-2222-4333-8444-555555555555';
const ref = { hostId: 'h1', uuid: UUID };

const configXml = `<domain type='kvm'>
  <name>vm</name>
  <memory unit='KiB'>4194304</memory>
  <currentMemory unit='KiB'>4194304</currentMemory>
  <on_crash>destroy</on_crash>
  <devices>
    <disk type='file' device='disk'><source file='/images/vm.qcow2'/><target dev='vda' bus='virtio'/></disk>
    <disk type='file' device='cdrom'><target dev='sda' bus='sata'/></disk>
    <interface type='network'><mac address='52:54:00:00:00:01'/><source network='default'/></interface>
    <memballoon model='virtio'/>
  </devices>
</domain>`;
const liveXml = configXml
  .replace("<domain type='kvm'>", "<domain type='kvm' id='4'>")
  .replace('4194304</currentMemory>', '2097152</currentMemory>')
  .replace(
    "<source network='default'/>",
    "<source network='default'/><target dev='vnet3'/>",
  )
  .replace(
    "<memballoon model='virtio'/>",
    "<memballoon model='virtio'><stats period='5'/></memballoon>",
  );

const LIVE = 1;
const CONFIG = 2;

/** A typed-parameter read that answers the count first, then the values. */
const twoPhase =
  (values: (flags: number) => TypedParam[]) =>
  async ({ nparams, flags }: { nparams: number; flags: number }) => {
    const params = values(flags);
    return nparams === 0
      ? { params: [], nparams: params.length }
      : { params, nparams: params.length };
  };

describe('LibvirtMachineTuningService', () => {
  let dom: NonnullDomain;
  let persistent: number;
  const client = {
    domainLookupByUuid: jest.fn(async () => ({ dom })),
    domainIsPersistent: jest.fn(async () => ({ persistent })),
    domainGetXmlDesc: jest.fn(async ({ flags }: { flags: number }) => ({
      xml: flags & DomainXMLFlags.INACTIVE ? configXml : liveXml,
    })),
    nodeGetCpuMap: jest.fn(async () => ({
      cpumap: new Uint8Array([0b0000_1011]),
      online: 3,
      ret: 4,
    })),
    nodeGetCellsFreeMemory: jest.fn(async () => ({
      cells: [1_073_741_824n, 536_870_912n],
    })),
    nodeGetFreePages: jest.fn(async ({ pages }: { pages: number[] }) => {
      if (pages[0] === 1_048_576)
        throw libvirtError(ErrorNumber.ERR_OPERATION_FAILED, 'no 1G pages');
      return { counts: [16n] };
    }),
    domainGetVcpusFlags: jest.fn(async ({ flags }: { flags: number }) => {
      if (flags & DomainVcpuFlags.MAXIMUM) return { num: 4 };
      return { num: flags & CONFIG ? 4 : 2 };
    }),
    domainGetVcpuPinInfo: jest.fn(
      async ({ ncpumaps, flags }: { ncpumaps: number; flags: number }) => ({
        cpumaps: new Uint8Array(ncpumaps).fill(flags & LIVE ? 0b0011 : 0b1111),
        num: ncpumaps,
      }),
    ),
    domainGetVcpus: jest.fn(async () => ({
      info: [
        { number: 0, state: 1, cpuTime: 5_000n, cpu: 1 },
        { number: 1, state: 2, cpuTime: 7_000n, cpu: -1 },
      ],
      cpumaps: new Uint8Array(),
    })),
    domainGetEmulatorPinInfo: jest.fn(async () => ({
      cpumaps: new Uint8Array([0b1100]),
      ret: 1,
    })),
    domainGetIothreadInfo: jest.fn(async ({ flags }: { flags: number }) => {
      if (flags & LIVE) throw libvirtError(ErrorNumber.ERR_NO_SUPPORT);
      return {
        info: [
          { iothreadId: 2, cpumap: new Uint8Array([0b0001]) },
          { iothreadId: 1, cpumap: new Uint8Array([0b0110]) },
        ],
        ret: 2,
      };
    }),
    domainGetSchedulerType: jest.fn(async () => ({
      type: 'posix',
      nparams: 2,
    })),
    domainGetSchedulerParametersFlags: jest.fn(async () => ({
      params: [
        ullongParam('cpu_shares', 1024),
        { field: 'vcpu_quota', value: { type: 3 as const, value: -1n } },
      ],
    })),
    domainGetMemoryParameters: jest.fn(
      twoPhase(() => [
        ullongParam('hard_limit', MEMORY_PARAM_UNLIMITED),
        ullongParam('soft_limit', 1_048_576),
      ]),
    ),
    domainGetNumaParameters: jest.fn(async () => {
      throw libvirtError(ErrorNumber.ERR_OPERATION_UNSUPPORTED);
    }),
    domainGetInterfaceParameters: jest.fn(
      twoPhase((flags) => [
        uintParam('inbound.average', flags & LIVE ? 1000 : 0),
        uintParam('outbound.average', 0),
      ]),
    ),
    domainGetBlockIoTune: jest.fn(
      async (args: { disk: string; nparams: number; flags: number }) => {
        if (args.disk === 'sda')
          throw libvirtError(ErrorNumber.ERR_OPERATION_FAILED, 'no medium');
        return twoPhase(() => [ullongParam('total_iops_sec', 500)])(args);
      },
    ),
    domainSetVcpusFlags: jest.fn(),
    domainPinVcpuFlags: jest.fn(),
    domainSetMemoryParameters: jest.fn(),
    domainSetInterfaceParameters: jest.fn(),
    domainSetLifecycleAction: jest.fn(),
  };
  const options: HostCallOptions[] = [];
  const registry = {
    call: jest.fn(
      async (
        _hostId: string,
        callOptions: HostCallOptions,
        fn: HostCallFunction<unknown>,
      ) => {
        options.push(callOptions);
        try {
          return await fn(
            client as unknown as LibvirtClient,
            new AbortController().signal,
          );
        } catch (error) {
          throw mapLibvirtError(error);
        }
      },
    ),
  };
  const service = new LibvirtMachineTuningService(registry as never);

  beforeEach(() => {
    jest.clearAllMocks();
    options.length = 0;
    persistent = 1;
    dom = { name: 'vm', uuid: parseUuid(UUID) as Uint8Array, id: 4 };
  });

  it('reads a running machine’s tuning on both sides, leaving unsupported sections null', async () => {
    const tuning = await service.readTuning(ref);

    expect(tuning.running).toBe(true);
    expect(tuning.persistent).toBe(true);
    expect(tuning.host).toEqual({
      cpuCount: 4,
      onlineCpus: [0, 1, 3],
      numaCells: [
        { cell: 0, freeBytes: 1_073_741_824 },
        { cell: 1, freeBytes: 536_870_912 },
      ],
      hugePages: [{ sizeKib: 2048, freePages: 16 }],
    });
    expect(tuning.vcpus).toEqual({
      live: { current: 2, maximum: 4 },
      config: { current: 4, maximum: 4 },
    });
    expect(tuning.vcpuPins.live).toHaveLength(4);
    expect(tuning.vcpuPins.live?.[3]).toEqual({ vcpu: 3, cpus: [0, 1] });
    expect(tuning.vcpuPins.config?.[0]).toEqual({
      vcpu: 0,
      cpus: [0, 1, 2, 3],
    });
    expect(client.domainGetVcpuPinInfo).toHaveBeenCalledWith(
      expect.objectContaining({ ncpumaps: 4, maplen: 1, flags: LIVE }),
      expect.anything(),
    );
    expect(tuning.vcpuPlacement).toEqual([
      { vcpu: 0, state: 'running', cpu: 1, cpuTimeNs: 5000 },
      { vcpu: 1, state: 'blocked', cpu: null, cpuTimeNs: 7000 },
    ]);
    expect(tuning.emulatorPin).toEqual({ live: [2, 3], config: [2, 3] });
    expect(tuning.iothreads).toEqual({
      live: null,
      config: [
        { id: 1, cpus: [1, 2] },
        { id: 2, cpus: [0] },
      ],
    });
    expect(tuning.scheduler).toEqual({
      type: 'posix',
      parameters: {
        live: { cpuShares: 1024, vcpuQuota: -1 },
        config: { cpuShares: 1024, vcpuQuota: -1 },
      },
    });
    expect(client.domainGetSchedulerParametersFlags).toHaveBeenCalledWith(
      expect.objectContaining({ nparams: 2 }),
      expect.anything(),
    );
    expect(tuning.memoryLimits.live).toEqual({
      hardLimitKib: null,
      softLimitKib: 1_048_576,
    });
    expect(client.domainGetMemoryParameters).toHaveBeenCalledWith(
      expect.objectContaining({ nparams: 0 }),
      expect.anything(),
    );
    expect(tuning.numa).toEqual({ live: null, config: null });
    expect(tuning.balloon).toEqual({
      live: { currentKib: 2_097_152, maximumKib: 4_194_304 },
      config: { currentKib: 4_194_304, maximumKib: 4_194_304 },
    });
    expect(tuning.memoryStatsPeriod).toEqual({ live: 5, config: 0 });
    expect(tuning.interfaces).toEqual([
      {
        mac: '52:54:00:00:00:01',
        target: 'vnet3',
        bandwidth: {
          live: {
            inbound: { average: 1000, peak: 0, burst: 0, floor: 0 },
            outbound: null,
          },
          config: { inbound: null, outbound: null },
        },
      },
    ]);
    expect(client.domainGetInterfaceParameters).toHaveBeenCalledWith(
      expect.objectContaining({ device: '52:54:00:00:00:01' }),
      expect.anything(),
    );
    expect(tuning.disks).toEqual([
      {
        target: 'vda',
        device: 'disk',
        ioTune: {
          live: { limits: { totalIopsSec: 500 }, groupName: null },
          config: { limits: { totalIopsSec: 500 }, groupName: null },
        },
      },
      { target: 'sda', device: 'cdrom', ioTune: { live: null, config: null } },
    ]);
    expect(tuning.lifecycle.config).toEqual({
      onPoweroff: null,
      onReboot: null,
      onCrash: 'destroy',
      onLockfailure: null,
    });
    expect(options).toEqual([
      expect.objectContaining({ kind: 'read', deadlineMs: 20_000 }),
    ]);
  });

  it('reads only the stored side of a machine that is off', async () => {
    dom = { ...dom, id: -1 };

    const tuning = await service.readTuning(ref);

    expect(tuning.running).toBe(false);
    expect(tuning.vcpus.live).toBeNull();
    expect(tuning.vcpuPins.live).toBeNull();
    expect(tuning.vcpuPlacement).toBeNull();
    expect(tuning.interfaces[0].target).toBeNull();
    expect(client.domainGetVcpus).not.toHaveBeenCalled();
    for (const call of client.domainGetVcpusFlags.mock.calls)
      expect(call[0].flags & LIVE).toBe(0);
  });

  it('keeps host facts it cannot read out of the snapshot', async () => {
    client.nodeGetCellsFreeMemory.mockRejectedValueOnce(
      libvirtError(ErrorNumber.ERR_INTERNAL_ERROR, 'NUMA not available'),
    );
    client.nodeGetFreePages
      .mockRejectedValueOnce(libvirtError(ErrorNumber.ERR_OPERATION_FAILED))
      .mockRejectedValueOnce(libvirtError(ErrorNumber.ERR_OPERATION_FAILED));

    const { host } = await service.readTuning(ref);

    expect(host.numaCells).toEqual([]);
    expect(host.hugePages).toBeNull();
  });

  it('refuses a live change of a machine that is off before calling libvirt', async () => {
    dom = { ...dom, id: -1 };

    await expect(service.setVcpus(ref, 2, 'both')).rejects.toEqual(
      new LibvirtAdapterError('InvalidState'),
    );
    expect(client.domainSetVcpusFlags).not.toHaveBeenCalled();

    await service.setVcpus(ref, 2, 'config');
    expect(client.domainSetVcpusFlags).toHaveBeenCalledWith(
      { dom, nvcpus: 2, flags: CONFIG },
      expect.anything(),
    );
  });

  it('refuses a stored change of a transient machine', async () => {
    persistent = 0;

    await expect(service.setVcpus(ref, 2, 'config')).rejects.toMatchObject({
      kind: 'InvalidState',
    });
  });

  it('refuses invalid input without connecting', async () => {
    await expect(service.setVcpus(ref, 0, 'live')).rejects.toBeInstanceOf(
      MachineTuningInputError,
    );
    expect(registry.call).not.toHaveBeenCalled();
  });

  it('pins a virtual CPU with a bitmap of the host’s size', async () => {
    await service.pinVcpu(ref, 1, [2, 0], 'both');

    expect(client.domainPinVcpuFlags).toHaveBeenCalledWith(
      { dom, vcpu: 1, cpumap: new Uint8Array([0b0101]), flags: LIVE | CONFIG },
      expect.anything(),
    );
    expect(options[0]).toMatchObject({
      procedure: 'domainPinVcpuFlags',
      kind: 'lifecycle',
    });
  });

  it('carries a host-checked input error out of the call unmapped', async () => {
    const error = await service.pinVcpu(ref, 0, [4], 'live').catch((e) => e);

    expect(error).toBeInstanceOf(MachineTuningInputError);
    expect(error).toMatchObject({ code: 'cpus_out_of_range', field: 'cpus' });
    expect(client.domainPinVcpuFlags).not.toHaveBeenCalled();
  });

  it('writes an unlimited memory limit as libvirt’s sentinel', async () => {
    await service.setMemoryLimits(ref, { hardLimitKib: null }, 'live');

    expect(client.domainSetMemoryParameters).toHaveBeenCalledWith(
      {
        dom,
        params: [ullongParam('hard_limit', MEMORY_PARAM_UNLIMITED)],
        flags: LIVE,
      },
      expect.anything(),
    );
  });

  it('shapes an interface found on each side the scope changes', async () => {
    const change = { inbound: { average: 100, peak: 200, burst: 50 } };

    await service.setInterfaceBandwidth(ref, 'vnet3', change, 'live');
    expect(client.domainSetInterfaceParameters).toHaveBeenCalledWith(
      expect.objectContaining({ device: 'vnet3', flags: LIVE }),
      expect.anything(),
    );

    // The stored definition has no target names, only the MAC.
    await expect(
      service.setInterfaceBandwidth(ref, 'vnet3', change, 'both'),
    ).rejects.toMatchObject({ code: 'unknown_device' });

    await service.setInterfaceBandwidth(
      ref,
      '52:54:00:00:00:01',
      change,
      'both',
    );
    expect(client.domainSetInterfaceParameters).toHaveBeenLastCalledWith(
      expect.objectContaining({
        device: '52:54:00:00:00:01',
        flags: LIVE | CONFIG,
      }),
      expect.anything(),
    );
  });

  it('sets a crash action by libvirt code', async () => {
    await service.setLifecycleAction(
      ref,
      'crash',
      'coredump-restart',
      'config',
    );

    expect(client.domainSetLifecycleAction).toHaveBeenCalledWith(
      { dom, type: 2, action: 5, flags: CONFIG },
      expect.anything(),
    );
  });
});
