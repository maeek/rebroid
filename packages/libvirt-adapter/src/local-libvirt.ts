import { noHostMetrics, type HostMetricsSink } from './connection/host-metrics';
import {
  LocalSocketTransport,
  type HostTransport,
} from './connection/host-transport';
import { LocalConsoleSockets } from './console/console-sockets';
import { ScreenEncoder } from './console/screen-encoder';
import { SoundEncoder } from './console/sound-encoder';
import type { ShrinkPng } from './console/screen-picture';
import type { ConsoleVideo } from './contracts/console-video';
import type { HostId } from './contracts/libvirt-host';
import { createDirectLibvirt } from './direct-libvirt';
import type { GuestSockets } from './guest/guest-sockets';
import type { LibvirtHost } from './libvirt-host';

/** The libvirt daemon of the machine this process runs on. */
export const createLocalLibvirt = (options: {
  hostId: HostId;
  /** The directory of the daemon's `libvirt-sock`. */
  socketDir: string;
  /** Where the daemon's VNC sockets can be reached, at the same paths. */
  consoleSocketDirs: readonly string[];
  /** How the daemon's guests are reached. Without it, `openRdp` and `openGuest` are unsupported. */
  guestSockets?: GuestSockets;
  /** Without it, the pictures of screens are made small on this thread. */
  shrinkPng?: ShrinkPng;
  /** How the consoles are encoded for a viewer that takes H.264. Off by default. */
  consoleVideo?: ConsoleVideo;
  metrics?: HostMetricsSink;
  /** Tests only: replaces the socket in `socketDir`. */
  transport?: HostTransport;
}): LibvirtHost => {
  const { consoleVideo = 'off' } = options;
  return createDirectLibvirt({
    hostId: options.hostId,
    transport: options.transport ?? new LocalSocketTransport(options.socketDir),
    consoleSockets: new LocalConsoleSockets(options.consoleSocketDirs),
    guestSockets: options.guestSockets,
    shrinkPng: options.shrinkPng,
    screenEncoder:
      consoleVideo === 'off'
        ? undefined
        : new ScreenEncoder({ video: consoleVideo }),
    soundEncoder: new SoundEncoder(),
    metrics: options.metrics ?? noHostMetrics,
  }).host;
};
