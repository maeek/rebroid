import type { MachineConsoleInfo } from '../contracts/libvirt-console.port';
import type { HostKind, MachineRef } from '../contracts/libvirt-host';
import type { ConsoleXmlFacts, VncFacts } from './console-xml';
import { isUnderDirs, type ConsoleSocketDirs } from './console-sockets';

/** `qemu-vdagent` needs libvirt 8.4 and QEMU 6.1. */
const VDAGENT_MIN_LIBVIRT = [8, 4, 0] as const;
const VDAGENT_MIN_QEMU = [6, 1, 0] as const;

/** `12.10.0` as numbers; null for text that is not a dotted version. */
const parseVersion = (text: string): number[] | null => {
  const parts = text.split('.').map((part) => Number(part));
  return parts.length >= 2 && parts.every(Number.isInteger) ? parts : null;
};

const atLeast = (version: string, minimum: readonly number[]): boolean => {
  const parts = parseVersion(version);
  if (!parts) return false;
  for (let index = 0; index < minimum.length; index += 1) {
    const part = parts[index] ?? 0;
    if (part !== minimum[index]) return part > minimum[index];
  }
  return true;
};

/** Whether a host's libvirt and QEMU can run a `qemu-vdagent` channel. */
export const vdagentSupported = (
  libvirtVersion: string,
  qemuVersion: string,
): boolean =>
  atLeast(libvirtVersion, VDAGENT_MIN_LIBVIRT) &&
  atLeast(qemuVersion, VDAGENT_MIN_QEMU);

/** What the host contributes to the console's capabilities. */
export interface ConsoleHostFacts {
  kind: HostKind;
  /** For example `12.10.0`, as `HostInfo` reports it. */
  libvirtVersion: string;
  qemuVersion: string;
}

export interface ConsoleInfoInput {
  ref: MachineRef;
  domainId: number | null;
  /** The running machine's XML, or the definition when the machine is shut off. */
  live: ConsoleXmlFacts;
  /** The next start's definition; null when the machine is shut off or has none. */
  inactive: ConsoleXmlFacts | null;
  host: ConsoleHostFacts;
  /** Where a local host's sockets can be reached. */
  mounts: ConsoleSocketDirs;
}

/** Why VNC needs a change, or null when it is set up as the console wants it. */
const setupReason = (vnc: VncFacts | null) => {
  if (!vnc) return 'no-vnc';
  if (vnc.listen !== 'socket') return 'tcp-listen';
  if (!vnc.shared) return 'not-shared';
  return null;
};

const vncOf = (input: ConsoleInfoInput): MachineConsoleInfo['vnc'] => {
  const { live, inactive, host, mounts } = input;
  const reason = setupReason(live.vnc);
  if (reason) {
    // A running machine keeps its old graphics until it restarts.
    return input.domainId !== null && inactive && !setupReason(inactive.vnc)
      ? { state: 'restart-required' }
      : { state: 'setup-required', reason };
  }
  const path = live.vnc?.socketPath ?? null;
  if (host.kind === 'local' && path !== null && !isUnderDirs(path, mounts)) {
    return { state: 'unreachable', reason: 'outside-mounts' };
  }
  return {
    state: 'ready',
    socket: { path },
    passwordSet: live.vnc?.password != null,
  };
};

const clipboardOf = ({
  live,
  host,
}: ConsoleInfoInput): MachineConsoleInfo['clipboard'] => {
  if (live.vdagent && !live.vdagent.copypaste) {
    return { state: 'unavailable', reason: 'copypaste-off' };
  }
  if (live.vdagent) {
    return {
      state: live.vdagent.connected ? 'agent-connected' : 'agent-disconnected',
    };
  }
  if (live.spiceAgentChannel) {
    return { state: 'unavailable', reason: 'spice-agent-channel' };
  }
  const supported = vdagentSupported(host.libvirtVersion, host.qemuVersion);
  return {
    state: 'unavailable',
    reason: supported ? 'no-channel' : 'host-too-old',
  };
};

/** The console info policy: pure, so the in-memory fake answers with the same rules. */
export const deriveConsoleInfo = (
  input: ConsoleInfoInput,
): MachineConsoleInfo => ({
  ref: input.ref,
  runId: input.domainId,
  vnc: vncOf(input),
  pointer: input.live.tablet ? 'tablet' : 'relative-only',
  clipboard: clipboardOf(input),
});
