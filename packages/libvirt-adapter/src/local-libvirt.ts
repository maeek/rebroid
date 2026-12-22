import { noHostMetrics, type HostMetricsSink } from './connection/host-metrics';
import {
  LocalSocketTransport,
  type HostTransport,
} from './connection/host-transport';
import { LocalConsoleSockets } from './console/console-sockets';
import type { HostId } from './contracts/libvirt-host';
import { createDirectLibvirt } from './direct-libvirt';
import type { LibvirtHost } from './libvirt-host';

/** The libvirt daemon of the machine this process runs on. */
export const createLocalLibvirt = (options: {
  hostId: HostId;
  /** The directory of the daemon's `libvirt-sock`. */
  socketDir: string;
  /** Where the daemon's VNC sockets can be reached, at the same paths. */
  consoleSocketDirs: readonly string[];
  metrics?: HostMetricsSink;
  /** Tests only: replaces the socket in `socketDir`. */
  transport?: HostTransport;
}): LibvirtHost =>
  createDirectLibvirt({
    hostId: options.hostId,
    transport: options.transport ?? new LocalSocketTransport(options.socketDir),
    consoleSockets: new LocalConsoleSockets(options.consoleSocketDirs),
    metrics: options.metrics ?? noHostMetrics,
  }).host;
