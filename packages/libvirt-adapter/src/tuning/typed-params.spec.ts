import { describe, it, expect } from 'vitest';
import type { TypedParam } from '@rebroid/libvirt-rpc';
import {
  MEMORY_PARAM_UNLIMITED,
  blockIoTuneOf,
  blockIoTuneParams,
  interfaceBandwidthOf,
  interfaceBandwidthParams,
  memoryLimitParams,
  memoryLimitsOf,
  numaParams,
  numaTuningOf,
  schedulerParametersOf,
  schedulerParams,
  stringParam,
  uintParam,
  ullongParam,
} from './typed-params';

const llong = (field: string, value: bigint): TypedParam => ({
  field,
  value: { type: 3, value },
});

describe('typed parameters', () => {
  it('reads known scheduler fields and skips others', () => {
    expect(
      schedulerParametersOf([
        ullongParam('cpu_shares', 1024),
        ullongParam('vcpu_period', 100_000),
        llong('vcpu_quota', -1n),
        ullongParam('unknown_field', 5),
      ]),
    ).toEqual({ cpuShares: 1024, vcpuPeriod: 100_000, vcpuQuota: -1 });
  });

  it('writes quotas as LLONG and the rest as ULLONG', () => {
    expect(schedulerParams({ cpuShares: 512, emulatorQuota: -1 })).toEqual([
      { field: 'cpu_shares', value: { type: 4, value: 512n } },
      { field: 'emulator_quota', value: { type: 3, value: -1n } },
    ]);
  });

  it('turns the unlimited memory sentinel into null and back', () => {
    const read = memoryLimitsOf([
      ullongParam('hard_limit', MEMORY_PARAM_UNLIMITED),
      ullongParam('soft_limit', 524_288),
      ullongParam('swap_hard_limit', MEMORY_PARAM_UNLIMITED),
    ]);
    expect(read).toEqual({
      hardLimitKib: null,
      softLimitKib: 524_288,
      swapHardLimitKib: null,
    });
    expect(
      memoryLimitParams({ hardLimitKib: null, softLimitKib: 1024 }),
    ).toEqual([
      {
        field: 'hard_limit',
        value: { type: 4, value: MEMORY_PARAM_UNLIMITED },
      },
      { field: 'soft_limit', value: { type: 4, value: 1024n } },
    ]);
  });

  it('reads the NUMA mode by name and the node set as numbers', () => {
    expect(
      numaTuningOf([
        { field: 'numa_mode', value: { type: 1, value: 2 } },
        stringParam('numa_nodeset', '0-1,3'),
      ]),
    ).toEqual({ mode: 'interleave', nodeset: [0, 1, 3] });
    expect(numaTuningOf([])).toEqual({ mode: null, nodeset: null });
    expect(numaParams({ mode: 'strict', nodeset: [2, 0, 1] })).toEqual([
      { field: 'numa_mode', value: { type: 1, value: 0 } },
      stringParam('numa_nodeset', '0-2'),
    ]);
  });

  it('reads interface shaping, with an average of 0 as no limit', () => {
    expect(
      interfaceBandwidthOf([
        uintParam('inbound.average', 1000),
        uintParam('inbound.peak', 2000),
        uintParam('inbound.burst', 512),
        uintParam('inbound.floor', 0),
        uintParam('outbound.average', 0),
      ]),
    ).toEqual({
      inbound: { average: 1000, peak: 2000, burst: 512, floor: 0 },
      outbound: null,
    });
  });

  it('clears a direction with an average of 0 and sends a floor only when given', () => {
    expect(
      interfaceBandwidthParams({
        inbound: { average: 100, peak: 0, burst: 0 },
        outbound: null,
      }),
    ).toEqual([
      uintParam('inbound.average', 100),
      uintParam('inbound.peak', 0),
      uintParam('inbound.burst', 0),
      uintParam('outbound.average', 0),
    ]);
    expect(
      interfaceBandwidthParams({
        inbound: { average: 100, peak: 0, burst: 0, floor: 50 },
      }),
    ).toContainEqual(uintParam('inbound.floor', 50));
  });

  it('reads and writes block I/O limits by libvirt name', () => {
    expect(
      blockIoTuneOf([
        ullongParam('total_bytes_sec', 10_485_760),
        ullongParam('read_iops_sec_max_length', 5),
        stringParam('group_name', ''),
      ]),
    ).toEqual({
      limits: { totalBytesSec: 10_485_760, readIopsSecMaxLength: 5 },
      groupName: null,
    });
    expect(
      blockIoTuneParams({
        limits: { writeIopsSec: 200, sizeIopsSec: 4096 },
        groupName: 'shared',
      }),
    ).toEqual([
      ullongParam('write_iops_sec', 200),
      ullongParam('size_iops_sec', 4096),
      stringParam('group_name', 'shared'),
    ]);
  });
});
