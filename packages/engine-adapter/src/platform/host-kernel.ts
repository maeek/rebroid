import { readFile } from 'node:fs/promises';
import { release } from 'node:os';
import type { HostKernel } from '../contracts/engine-ports';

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
 * Reads the kernel that this process runs on. That is the one of the engine only when both are on
 * the same host, which whoever uses the answer checks by its release.
 */
export const readHostKernel = async (): Promise<HostKernel> => {
  const [bpf, cpuInfo] = await Promise.all([
    readText('/proc/sys/kernel/unprivileged_bpf_disabled'),
    readText('/proc/cpuinfo'),
  ]);
  return {
    release: release(),
    unprivilegedBpfDisabled: parseSysctlInteger(bpf),
    hypervisor: cpuInfoHasHypervisorFlag(cpuInfo),
  };
};
