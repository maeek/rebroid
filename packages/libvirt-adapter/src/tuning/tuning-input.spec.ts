import { describe, it, expect } from 'vitest';
import { MachineTuningInputError } from '../contracts/libvirt-machine-tuning';
import {
  checkBandwidthChange,
  checkBlockIoTuneChange,
  checkCpuSet,
  checkMemoryLimits,
  checkNumaChange,
  checkScope,
  checkSchedulerParameters,
  checkWhole,
  lifecycleCodes,
  scopeFlags,
  scopeIncludesLive,
} from './tuning-input';

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof MachineTuningInputError)
      return { code: error.code, field: error.field };
    throw error;
  }
  throw new Error('Expected a refusal.');
};

describe('tuning input', () => {
  it('maps scopes to libvirt flags', () => {
    expect(scopeFlags('live')).toBe(1);
    expect(scopeFlags('config')).toBe(2);
    expect(scopeFlags('both')).toBe(3);
    expect(scopeIncludesLive('both')).toBe(true);
    expect(scopeIncludesLive('config')).toBe(false);
    expect(refusal(() => checkScope('current'))).toEqual({
      code: 'value_out_of_range',
      field: 'scope',
    });
  });

  it('accepts whole numbers in range only', () => {
    expect(checkWhole(4, 'count', 1, 8)).toBe(4);
    for (const value of [0, 9, 1.5, Number.NaN, '4']) {
      expect(refusal(() => checkWhole(value, 'count', 1, 8))).toEqual({
        code: 'value_out_of_range',
        field: 'count',
      });
    }
  });

  it('sorts and deduplicates CPUs within the host', () => {
    expect(checkCpuSet([3, 1, 3], 4, 'cpus')).toEqual([1, 3]);
    for (const cpus of [[], [4], [-1], [0.5], ['1']]) {
      expect(refusal(() => checkCpuSet(cpus, 4, 'cpus'))).toEqual({
        code: 'cpus_out_of_range',
        field: 'cpus',
      });
    }
  });

  it('lets quotas be -1 but not shares or periods', () => {
    expect(checkSchedulerParameters({ vcpuQuota: -1, cpuShares: 0 })).toEqual({
      cpuShares: 0,
      vcpuQuota: -1,
    });
    expect(
      refusal(() => checkSchedulerParameters({ vcpuPeriod: -1 })).field,
    ).toBe('vcpuPeriod');
    expect(refusal(() => checkSchedulerParameters({})).code).toBe(
      'empty_change',
    );
  });

  it('keeps null memory limits as unlimited and refuses negatives', () => {
    expect(checkMemoryLimits({ hardLimitKib: null, softLimitKib: 0 })).toEqual({
      hardLimitKib: null,
      softLimitKib: 0,
    });
    expect(refusal(() => checkMemoryLimits({ hardLimitKib: -5 })).field).toBe(
      'hardLimitKib',
    );
  });

  it('checks NUMA nodes against the host', () => {
    expect(checkNumaChange({ nodeset: [1, 0] }, 2)).toEqual({
      nodeset: [0, 1],
    });
    expect(refusal(() => checkNumaChange({ nodeset: [2] }, 2)).code).toBe(
      'cpus_out_of_range',
    );
    expect(
      refusal(() => checkNumaChange({ mode: 'bogus' as never }, 2)).field,
    ).toBe('mode');
    expect(refusal(() => checkNumaChange({}, 2)).code).toBe('empty_change');
  });

  it('checks bandwidth against libvirt’s UINT range and floors on inbound only', () => {
    expect(
      checkBandwidthChange({
        outbound: null,
        inbound: { average: 1, peak: 0, burst: 0 },
      }),
    ).toEqual({ inbound: { average: 1, peak: 0, burst: 0 }, outbound: null });
    expect(
      refusal(() =>
        checkBandwidthChange({ inbound: { average: 0, peak: 0, burst: 0 } }),
      ).field,
    ).toBe('inbound.average');
    expect(
      refusal(() =>
        checkBandwidthChange({
          outbound: { average: 1, peak: 0, burst: 0, floor: 1 },
        }),
      ).field,
    ).toBe('outbound.floor');
    expect(
      refusal(() =>
        checkBandwidthChange({
          inbound: { average: 4_294_967_296, peak: 0, burst: 0 },
        }),
      ).field,
    ).toBe('inbound.average');
  });

  it('checks block I/O limits and group names', () => {
    expect(
      checkBlockIoTuneChange({ limits: { totalIopsSec: 0 }, groupName: 'g1' }),
    ).toEqual({ limits: { totalIopsSec: 0 }, groupName: 'g1' });
    expect(
      refusal(() => checkBlockIoTuneChange({ limits: { readBytesSec: -1 } }))
        .field,
    ).toBe('readBytesSec');
    expect(
      refusal(() => checkBlockIoTuneChange({ groupName: 'a b' })).field,
    ).toBe('groupName');
    expect(refusal(() => checkBlockIoTuneChange({})).code).toBe('empty_change');
  });

  it('maps lifecycle events and actions, refusing core dumps outside crashes', () => {
    expect(lifecycleCodes('crash', 'coredump-restart')).toEqual({
      type: 2,
      action: 5,
    });
    expect(lifecycleCodes('reboot', 'rename-restart')).toEqual({
      type: 1,
      action: 2,
    });
    expect(
      refusal(() => lifecycleCodes('poweroff', 'coredump-destroy')).code,
    ).toBe('unsupported_action');
    expect(
      refusal(() => lifecycleCodes('poweroff', 'explode' as never)).code,
    ).toBe('unsupported_action');
  });
});
