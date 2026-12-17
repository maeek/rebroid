import { Duplex } from 'node:stream';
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
const generatedSocketPath = (domainId: number, name: string): string =>
  `/var/lib/libvirt/qemu/domain-${domainId}-${name}/vnc.sock`;

/** The XML facts of a configuration; `running` machines have their socket path. */
export const factsOfFakeConsole = (
  config: FakeConsoleConfig,
  run: { domainId: number; name: string } | null,
): ConsoleXmlFacts => {
  const socket = config.vnc === 'socket' || config.vnc === 'socket-not-shared';
  const path = run
    ? (config.socketPath ?? generatedSocketPath(run.domainId, run.name))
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
    vdagent: config.clipboard.startsWith('agent-')
      ? { connected: config.clipboard === 'agent-connected' }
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

/** What a factory is asked for: the run a viewer asked to open. */
interface VncEndpointRequest {
  ref: MachineRef;
  domainId: number;
  password: string | null;
}

/**
 * Makes the stream `openVnc` hands out (the consumer's end). Tests plug a
 * real fake RFB server in here; the default is `stubVncEndpoints`.
 */
export type VncEndpointFactory = (request: VncEndpointRequest) => Duplex;

/** Two connected `Duplex` ends: what one writes, the other reads, and ending or destroying one ends the other. */
const duplexPair = (): [Duplex, Duplex] => {
  const ends: Duplex[] = [];
  const create = (peer: 0 | 1) =>
    new Duplex({
      read() {},
      write(chunk, _encoding, callback) {
        ends[peer].push(chunk);
        callback();
      },
      final(callback) {
        ends[peer].push(null);
        callback();
      },
      destroy(error, callback) {
        if (!ends[peer].destroyed) ends[peer].destroy();
        callback(error);
      },
    });
  ends.push(create(1), create(0));
  return [ends[0], ends[1]];
};

/** An opened stub endpoint: the test drives the `server` end. */
export interface StubVncPeer extends VncEndpointRequest {
  server: Duplex;
}

/** The default endpoints: each `openVnc` gets a `Duplex` pair whose server end is recorded for the test to drive. */
export const stubVncEndpoints = (peers: StubVncPeer[]): VncEndpointFactory => {
  return (request) => {
    const [client, server] = duplexPair();
    peers.push({ ...request, server });
    return client;
  };
};
