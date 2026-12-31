import { describe, it, expect } from 'vitest';
import { DomainMemoryStatTags } from '@rebroid/libvirt-rpc';
import { diskErrorOf, memoryHealthOf, messagesOf } from './health';

describe('health', () => {
  it('keeps memory figures the guest does not report as null, not zero', () => {
    const memory = memoryHealthOf([
      { tag: DomainMemoryStatTags.ACTUAL_BALLOON, val: 2_097_152n },
      { tag: DomainMemoryStatTags.RSS, val: 1_048_576n },
    ]);

    expect(memory.actualBytes).toBe(2 * 1024 ** 3);
    expect(memory.residentBytes).toBe(1024 ** 3);
    expect(memory.usableBytes).toBeNull();
    expect(memory.updatedAtMs).toBeNull();
  });

  it('names disk errors and drops repeated messages', () => {
    expect([0, 1, 2].map(diskErrorOf)).toEqual([
      'none',
      'unspecified',
      'no-space',
    ]);
    expect(
      messagesOf('tainting', ['custom-argv', ' custom-argv ', '']),
    ).toEqual([{ kind: 'tainting', text: 'custom-argv' }]);
  });
});
