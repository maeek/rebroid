import { describe, it, expect } from 'vitest';
import type { TypedParam } from '@rebroid/libvirt-rpc';
import { readMachineStats } from './machine-stats';

const u = (field: string, value: bigint): TypedParam => ({
  field,
  value: { type: 4, value },
});
const s = (field: string, value: string): TypedParam => ({
  field,
  value: { type: 7, value },
});

describe('readMachineStats', () => {
  it('reads CPU, memory, disks and interfaces', () => {
    const stats = readMachineStats(
      [
        u('cpu.time', 5_000_000_000n),
        u('vcpu.current', 2n),
        u('balloon.current', 1024n),
        u('balloon.maximum', 2048n),
        u('balloon.available', 1000n),
        u('balloon.usable', 400n),
        u('balloon.rss', 900n),
        u('block.count', 1n),
        s('block.0.name', 'vda'),
        u('block.0.rd.bytes', 10n),
        u('block.0.wr.bytes', 20n),
        u('net.count', 1n),
        s('net.0.name', 'vnet0'),
        u('net.0.rx.bytes', 7n),
        u('net.0.tx.bytes', 8n),
      ],
      123,
    );
    expect(stats).toMatchObject({
      sampledAtMs: 123,
      cpuTimeNs: 5_000_000_000,
      vcpus: 2,
      memory: {
        currentBytes: 1024 * 1024,
        availableBytes: 1000 * 1024,
        usedBytes: 600 * 1024,
        residentBytes: 900 * 1024,
      },
      disks: [
        { target: 'vda', readBytes: 10, writeBytes: 20, readRequests: null },
      ],
      interfaces: [{ target: 'vnet0', receivedBytes: 7, sentBytes: 8 }],
    });
  });

  it('leaves memory use unknown without a balloon driver', () => {
    const stats = readMachineStats([u('cpu.time', 1n)], 1);
    expect(stats?.memory.usedBytes).toBeNull();
  });

  it('is null for a machine that is not active', () => {
    expect(readMachineStats([], 1)).toBeNull();
  });
});
