import { realpath } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { mapLibvirtError, rawErrorDetail } from '../connection/error-mapping';
import type { OpenedVnc } from '../contracts/libvirt-console.port';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import { adapterLogger } from '../log';
import {
  CONSOLE_CONNECT_DEADLINE_MS,
  connectUnixSocket,
} from './connect-unix-socket';

const logger = adapterLogger('LibvirtConsole');

/** How the VNC sockets of one host are reached. */
export interface ConsoleSockets {
  readonly transport: OpenedVnc['transport'];
  /** Whether a socket at this path can be opened at all. */
  reaches(socketPath: string): boolean;
  /** Fails with a `LibvirtAdapterError`, or with the signal's reason. */
  open(socketPath: string, signal?: AbortSignal): Promise<Duplex>;
}

/** The directories of `LIBVIRT_CONSOLE_SOCKET_DIRS`, kept as normalized absolute paths. */
export type ConsoleSocketDirs = readonly string[];

/**
 * Whether `socketPath` is lexically inside one of `dirs`. `..` segments are
 * resolved first, so `/var/lib/libvirt/qemu/../../x` is outside. Symlinks are
 * the caller's to resolve (see `LocalConsoleSockets`).
 */
export const isUnderDirs = (
  socketPath: string,
  dirs: ConsoleSocketDirs,
): boolean => {
  if (!isAbsolute(socketPath) || socketPath.includes('\0')) return false;
  const resolved = resolve(socketPath);
  return dirs.some((dir) => resolved.startsWith(dir + sep));
};

/** The sockets in directories this process shares with the daemon. */
export class LocalConsoleSockets implements ConsoleSockets {
  readonly transport = 'local';

  constructor(private readonly dirs: ConsoleSocketDirs) {}

  reaches(socketPath: string): boolean {
    return isUnderDirs(socketPath, this.dirs);
  }

  async open(socketPath: string, signal?: AbortSignal): Promise<Duplex> {
    const path = await this.#resolved(socketPath);
    return connectUnixSocket(path, CONSOLE_CONNECT_DEADLINE_MS, signal).catch(
      (error: unknown) => {
        if (signal?.aborted) throw signal.reason;
        const cause = error instanceof Error ? error.cause : undefined;
        if (cause) {
          logger.warn(
            `Connecting to a VNC socket failed: ${rawErrorDetail(cause)}`,
          );
        }
        throw mapLibvirtError(error);
      },
    );
  }

  /**
   * The path with symlinks resolved, when it still lies under one of the
   * directories. A missing socket is a lost connection; a path outside them
   * is unsupported.
   */
  async #resolved(socketPath: string): Promise<string> {
    let resolved: string;
    try {
      resolved = await realpath(socketPath);
    } catch {
      throw new LibvirtAdapterError('ConnectionLost');
    }
    const dirs = await Promise.all(
      this.dirs.map((dir) => realpath(dir).catch(() => null)),
    );
    if (
      !isUnderDirs(
        resolved,
        dirs.filter((dir) => dir !== null),
      )
    ) {
      throw new LibvirtAdapterError('Unsupported');
    }
    return resolved;
  }
}
