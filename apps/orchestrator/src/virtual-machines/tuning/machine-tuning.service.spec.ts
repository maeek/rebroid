import { describe, it, expect, vi } from 'vitest';
import { UnprocessableEntityException } from '@nestjs/common';
import {
  MachineTuningInputError,
  type LibvirtMachineTuningPort,
  type MachineTuning,
} from '@rebroid/libvirt-adapter/contracts';
import { userContext } from '../lifecycle/machine-actions';
import type { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { scopeModel } from '../testing/scope-model';
import { MachineTuningService } from './machine-tuning.service';

const ref = { hostId: 'a', uuid: 'a0000000-0000-4000-8000-000000000001' };
const owner = { userId: 'alice', scope: 'owner' as const };
const admin = { userId: 'admin', scope: 'all' as const };
const tuning = { running: true } as MachineTuning;

const world = () => {
  const calls: string[] = [];
  const record = (name: string) => async (): Promise<void> => {
    calls.push(name);
  };
  const port = {
    readTuning: vi.fn(async () => tuning),
    setVcpus: vi.fn(record('setVcpus')),
    pinVcpu: vi.fn(record('pinVcpu')),
    pinEmulator: vi.fn(record('pinEmulator')),
    pinIothread: vi.fn(record('pinIothread')),
    addIothread: vi.fn(record('addIothread')),
    removeIothread: vi.fn(record('removeIothread')),
    setMemory: vi.fn(record('setMemory')),
    setMemoryStatsPeriod: vi.fn(record('setMemoryStatsPeriod')),
    setSchedulerParameters: vi.fn(record('setSchedulerParameters')),
    setMemoryLimits: vi.fn(record('setMemoryLimits')),
    setNumaTuning: vi.fn(record('setNumaTuning')),
    setInterfaceBandwidth: vi.fn(record('setInterfaceBandwidth')),
    setBlockIoTune: vi.fn(record('setBlockIoTune')),
    setLifecycleAction: vi.fn(record('setLifecycleAction')),
  } satisfies LibvirtMachineTuningPort;
  const actions: string[] = [];
  const lifecycle = {
    runExclusive: vi.fn(
      async (
        _context: unknown,
        machine: typeof ref,
        what: { action: string },
        work: (machine: typeof ref) => Promise<unknown>,
      ) => {
        actions.push(what.action);
        return work(machine);
      },
    ),
  } as unknown as VirtualMachineLifecycleService;
  return {
    port,
    calls,
    actions,
    service: new MachineTuningService(
      port,
      lifecycle,
      scopeModel(owner.userId),
    ),
  };
};

describe('MachineTuningService', () => {
  it('reads and changes tuning for administrators only', async () => {
    const { service, port } = world();
    await expect(service.read(owner, ref)).rejects.toMatchObject({
      kind: 'NotFound',
    });
    await expect(
      service.update(userContext(owner), ref, { scope: 'live', vcpus: 2 }),
    ).rejects.toMatchObject({ kind: 'NotFound' });
    expect(port.setVcpus).not.toHaveBeenCalled();
    await expect(service.read(admin, ref)).resolves.toBe(tuning);
  });

  it('applies the parts in the order libvirt needs, as one `tune` change, and reads again', async () => {
    const { service, calls, actions, port } = world();
    const result = await service.update(userContext(admin), ref, {
      scope: 'both',
      lifecycle: { crash: 'restart' },
      iothreadPins: [{ id: 1, cpus: [2] }],
      vcpuPins: [{ vcpu: 0, cpus: [0, 1] }],
      vcpus: 4,
      addIothreads: [1],
      memoryKib: 2048,
    });
    expect(calls).toEqual([
      'addIothread',
      'setVcpus',
      'pinVcpu',
      'pinIothread',
      'setMemory',
      'setLifecycleAction',
    ]);
    expect(port.pinVcpu).toHaveBeenCalledWith(
      ref,
      0,
      [0, 1],
      'both',
      undefined,
    );
    expect(actions).toEqual(['tune']);
    expect(result).toEqual({ tuning, applied: 6 });
  });

  it('refuses an empty change', async () => {
    const { service } = world();
    await expect(
      service.update(userContext(admin), ref, { scope: 'live', scheduler: {} }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('names the refused part and how many came before it', async () => {
    const { service, port } = world();
    port.pinVcpu.mockRejectedValueOnce(
      new MachineTuningInputError(
        'cpus_out_of_range',
        'cpus',
        'Host CPU 9 does not exist.',
      ),
    );
    const error = await service
      .update(userContext(admin), ref, {
        scope: 'live',
        vcpus: 2,
        vcpuPins: [{ vcpu: 1, cpus: [9] }],
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(UnprocessableEntityException);
    expect((error as UnprocessableEntityException).getResponse()).toMatchObject(
      {
        code: 'definition_invalid',
        errors: [{ field: 'vcpuPins.0.cpus', code: 'cpus_out_of_range' }],
        applied: 1,
      },
    );
  });
});
