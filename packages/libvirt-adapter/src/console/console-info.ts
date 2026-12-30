import type { MachineConsoleInfo } from '../contracts/libvirt-console.port';
import type { MachineRef } from '../contracts/libvirt-host';
import type { ConsoleXmlFacts, VncFacts } from './console-xml';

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
  /** Whether the host's socket at this path can be opened. */
  reaches: (socketPath: string) => boolean;
}

/** Why VNC needs a change, or null when it is set up as the console wants it. */
const setupReason = (vnc: VncFacts | null) => {
  if (!vnc) return 'no-vnc';
  if (vnc.listen !== 'socket') return 'tcp-listen';
  if (!vnc.shared) return 'not-shared';
  return null;
};

type ClipboardReason = Extract<
  MachineConsoleInfo['clipboard'],
  { state: 'unavailable' }
>['reason'];

const vncOf = (input: ConsoleInfoInput): MachineConsoleInfo['vnc'] => {
  const { live, inactive, reaches } = input;
  const reason = setupReason(live.vnc);
  if (reason) {
    // A running machine keeps its old graphics until it restarts.
    return input.domainId !== null && inactive && !setupReason(inactive.vnc)
      ? { state: 'restart-required' }
      : { state: 'setup-required', reason };
  }
  const path = live.vnc?.socketPath ?? null;
  if (path !== null && !reaches(path)) {
    return { state: 'unreachable', reason: 'outside-mounts' };
  }
  return {
    state: 'ready',
    socket: { path },
    passwordSet: live.vnc?.password != null,
  };
};

const clipboardOf = ({
  domainId,
  live,
  inactive,
  host,
}: ConsoleInfoInput): MachineConsoleInfo['clipboard'] => {
  const unavailable = (reason: ClipboardReason) => ({
    state: 'unavailable' as const,
    reason,
    // A running machine keeps its old channel until it restarts.
    ...(domainId !== null && inactive?.vdagent?.copypaste
      ? { afterRestart: true }
      : {}),
  });
  if (live.vdagent && !live.vdagent.copypaste) {
    return unavailable('copypaste-off');
  }
  if (live.vdagent) {
    return {
      state: live.vdagent.connected ? 'agent-connected' : 'agent-disconnected',
    };
  }
  if (!vdagentSupported(host.libvirtVersion, host.qemuVersion)) {
    return unavailable('host-too-old');
  }
  return unavailable(
    live.spiceAgentChannel ? 'spice-agent-channel' : 'no-channel',
  );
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
