import { describe, expect, it } from 'vitest';
import { cpuInfoHasHypervisorFlag, parseSysctlInteger } from './host-kernel';

describe('host kernel parsing', () => {
  it('parses sysctl integers', () => {
    expect(parseSysctlInteger('2\n')).toBe(2);
    expect(parseSysctlInteger('')).toBeNull();
    expect(parseSysctlInteger(null)).toBeNull();
  });

  it('finds the hypervisor CPU flag', () => {
    expect(
      cpuInfoHasHypervisorFlag(
        'processor\t: 0\nflags\t\t: fpu vme hypervisor lahf_lm\n',
      ),
    ).toBe(true);
    expect(
      cpuInfoHasHypervisorFlag('processor\t: 0\nflags\t\t: fpu vme lahf_lm\n'),
    ).toBe(false);
    expect(cpuInfoHasHypervisorFlag('processor\t: 0\n')).toBeNull();
  });
});
