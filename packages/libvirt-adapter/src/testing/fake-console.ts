import { createFakeRfbServer, type FakeRfbServer } from '@rebroid/rfb/testing';
import type { Duplex } from 'node:stream';
import type { ConsoleXmlFacts } from '../console/console-xml';
import type { MachineRef } from '../contracts/libvirt-host';

/**
 * What a fake machine's console is configured with, as plain data. A real
 * machine holds this in its XML; the fake answers `getConsoleInfo` with the
 * same policy (`deriveConsoleInfo`) over the facts this makes.
 */
export interface FakeConsoleConfig {
  /** `socket-not-shared` is a socket without `force-shared`. */
  vnc: 'none' | 'tcp' | 'socket' | 'socket-not-shared';
  /** The `passwd` of the VNC graphics. */
  password: string | null;
  tablet: boolean;
  /**
   * The guest agent channel: none, `qemu-vdagent` with a guest process on it
   * or not, or a `spicevmc` channel that owns the agent.
   */
  clipboard: 'none' | 'agent-connected' | 'agent-disconnected' | 'spicevmc';
  /** The running machine's socket path; libvirt's generated one by default. Ignored while shut off. */
  socketPath?: string;
}

export const defaultFakeConsole = (): FakeConsoleConfig => ({
  vnc: 'none',
  password: null,
  tablet: false,
  clipboard: 'none',
});

/** The generated path of a run: libvirt writes `vnc.sock` in the domain's directory. */
const generatedSocketPath = (runId: number, name: string): string =>
  `/var/lib/libvirt/qemu/domain-${runId}-${name}/vnc.sock`;

/** The XML facts of a configuration; `running` machines have their socket path. */
export const factsOfFakeConsole = (
  config: FakeConsoleConfig,
  run: { runId: number; name: string } | null,
): ConsoleXmlFacts => {
  const socket = config.vnc === 'socket' || config.vnc === 'socket-not-shared';
  const path = run
    ? (config.socketPath ?? generatedSocketPath(run.runId, run.name))
    : null;
  return {
    vnc:
      config.vnc === 'none'
        ? null
        : {
            listen: socket ? 'socket' : 'other',
            socketPath: socket ? path : null,
            shared: config.vnc === 'socket',
            password: config.password,
          },
    tablet: config.tablet,
    sound: false,
    vdagent: config.clipboard.startsWith('agent-')
      ? { connected: config.clipboard === 'agent-connected', copypaste: true }
      : null,
    spiceAgentChannel: config.clipboard === 'spicevmc',
  };
};

/**
 * What `setUpConsole` makes of a configuration: the same changes as the
 * adapter's XML edit (a shared socket listen, a tablet, the clipboard channel
 * when the host supports it and nothing owns the agent), on plain data.
 */
export const setUpFakeConsole = (
  config: FakeConsoleConfig,
  hostSupportsVdagent: boolean,
): { config: FakeConsoleConfig; changed: boolean } => {
  const next: FakeConsoleConfig = {
    ...config,
    vnc: 'socket',
    tablet: true,
    clipboard:
      config.clipboard === 'none' && hostSupportsVdagent
        ? 'agent-disconnected'
        : config.clipboard,
  };
  const changed =
    next.vnc !== config.vnc ||
    next.tablet !== config.tablet ||
    next.clipboard !== config.clipboard;
  return { config: changed ? next : config, changed };
};

/** What `takeClipboard` makes of a configuration. */
export const takeFakeClipboard = (config: FakeConsoleConfig) =>
  config.clipboard === 'spicevmc'
    ? {
        config: { ...config, clipboard: 'agent-disconnected' as const },
        changed: true,
      }
    : { config, changed: false };

/** What a factory is asked for: the run a viewer asked to open. */
interface VncEndpointRequest {
  ref: MachineRef;
  runId: number;
  /** The VNC password of the machine's console. The fake's own security phase uses it; endpoints may serve it. */
  password: string | null;
}

/**
 * Makes the raw stream to a machine's VNC server (the consumer's end), as the
 * transport hands it to the adapter. It must speak RFB: `openVnc` runs the
 * security handshake on it, with the machine's password, like the real
 * adapter. Tests plug a fake RFB server in here; the default is
 * `fakeRfbEndpoints`.
 */
export type VncEndpointFactory = (request: VncEndpointRequest) => Duplex;

/** An opened default endpoint: the test drives the `server`. */
export interface FakeVncPeer extends VncEndpointRequest {
  server: FakeRfbServer;
}

/**
 * The default endpoints: each `openVnc` gets a connection to a new fake RFB
 * server that asks for the machine's password (or none), recorded for the
 * test to drive.
 */
export const fakeRfbEndpoints = (peers: FakeVncPeer[]): VncEndpointFactory => {
  return (request) => {
    const server = createFakeRfbServer(
      request.password === null ? {} : { password: request.password },
    );
    peers.push({ ...request, server });
    return server.connect();
  };
};
