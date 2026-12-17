import { Injectable } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { release } from 'node:os';

export interface HostKernelReading {
  kernelRelease: string;
  unprivilegedBpfDisabled: number | null;
  hypervisor: boolean | null;
}

const readText = (path: string) =>
  readFile(path, 'utf8').then(
    (text) => text,
    () => null,
  );

export const parseSysctlInteger = (text: string | null) => {
  const value = text?.trim();
  return value && /^\d+$/.test(value) ? Number(value) : null;
};

/** The `hypervisor` CPU flag that kernels report when running under a virtual machine. */
export const cpuInfoHasHypervisorFlag = (text: string | null) => {
  if (!text) return null;
  const flags = text
    .split('\n')
    .find((line) => /^(flags|Features)\s*:/.test(line));
  if (!flags) return null;
  return (
    flags.split(':')[1]?.trim().split(/\s+/).includes('hypervisor') ?? null
  );
};

/**
 * Reads kernel-wide settings from the kernel the orchestrator runs on. They describe the
 * container engine's host only when both run on the same kernel, which callers check.
 */
@Injectable()
export class HostKernelProbe {
  async read(): Promise<HostKernelReading> {
    const [bpf, cpuInfo] = await Promise.all([
      readText('/proc/sys/kernel/unprivileged_bpf_disabled'),
      readText('/proc/cpuinfo'),
    ]);
    return {
      kernelRelease: release(),
      unprivilegedBpfDisabled: parseSysctlInteger(bpf),
      hypervisor: cpuInfoHasHypervisorFlag(cpuInfo),
    };
  }
}
