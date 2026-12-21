import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DomainXMLFlags,
  type LibvirtClient,
  type NonnullDomain,
} from '@rebroid/libvirt-rpc';
import { realpath } from 'node:fs/promises';
import type { Duplex } from 'node:stream';
import {
  libvirtErrorKind,
  mapLibvirtError,
  rawErrorDetail,
} from '../connection/error-mapping';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  LibvirtConsolePort,
  ConsoleSetupResult,
  HostConsoleStatus,
  MachineConsoleInfo,
  MachineRun,
  OpenedVnc,
} from '../contracts/libvirt-console.port';
import type { MachineRef } from '../contracts/libvirt-host';
import { machineStateOf } from '../inventory/machine-state';
import { LibvirtHostRegistry } from '../hosts/libvirt-host-registry.service';
import { SshConsoleSessions } from './ssh-console-sessions';
import { parseUuid, uuidBytes } from '../inventory/uuid';
import { authenticateVnc } from './vnc-security';
import { XmlParseError } from '../xml/xml-document';
import { deriveConsoleInfo, type ConsoleHostFacts } from './console-info';
import { editConsoleXml, type ConsoleSetupHost } from './console-setup-xml';
import { isUnderDirs, type ConsoleSocketDirs } from './console-sockets';
import { readConsoleXml, type ConsoleXmlFacts } from './console-xml';
import {
  CONSOLE_CONNECT_DEADLINE_MS,
  connectUnixSocket,
} from './connect-unix-socket';

const logger = new Logger('LibvirtConsole');

/** What one pooled read learned about a machine's run and definition. */
interface ConsoleRead {
  /** libvirt's id of the run; null when the machine is shut off. */
  domainId: number | null;
  live: ConsoleXmlFacts;
  /** Null when the machine is shut off or its next-start definition cannot be read. */
  inactive: ConsoleXmlFacts | null;
}

const runIdOf = (dom: NonnullDomain): number | null =>
  dom.id >= 0 ? dom.id : null;

const parseOrFail = (xml: string): ConsoleXmlFacts => {
  try {
    return readConsoleXml(xml);
  } catch (error) {
    if (!(error instanceof XmlParseError)) throw error;
    // The XML holds the VNC password: the parser's text is not logged.
    logger.warn("A machine's XML could not be read.");
    throw new LibvirtAdapterError('Failed');
  }
};

/**
 * `LibvirtConsolePort` on the host registry's call pool. Reading uses the
 * live XML with libvirt's secure flag (the only way to see a VNC password) and,
 * for a running machine, the inactive XML for `restart-required`. The socket
 * path always comes from the live XML, never from a guess. The local host's
 * sockets are reached through the mounted directories, a remote host's through
 * a Unix-socket channel on its console SSH session.
 */
@Injectable()
export class LibvirtConsoleService implements LibvirtConsolePort {
  constructor(
    private readonly registry: LibvirtHostRegistry,
    private readonly config: ConfigService,
    private readonly ssh: SshConsoleSessions,
  ) {}

  async getConsoleInfo(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineConsoleInfo> {
    const uuid = uuidBytes(ref.uuid);
    const connection = this.registry.connection(ref.hostId);
    const read = await this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      (client, callSignal) =>
        this.read(client, callSignal, uuid, {
          withInactive: true,
          bracket: true,
        }),
    );
    // The call succeeded, so the host was connected; read its facts now.
    const state = connection.state;
    if (state.state !== 'connected') {
      throw new LibvirtAdapterError('HostUnavailable');
    }
    const host: ConsoleHostFacts = {
      kind: connection.host.kind,
      libvirtVersion: state.info.libvirtVersion,
      qemuVersion: state.info.qemuVersion,
    };
    return deriveConsoleInfo({
      ref,
      domainId: read.domainId,
      live: read.live,
      inactive: read.inactive,
      host,
      mounts: this.mounts(),
    });
  }

  async getRun(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<MachineRun | null> {
    // An unknown host is `NotFound` here; an unknown machine is a null result.
    this.registry.connection(ref.hostId);
    const uuid = parseUuid(ref.uuid);
    if (!uuid) return null;
    try {
      return await this.registry.call(
        ref.hostId,
        { procedure: 'domainGetState', kind: 'read', signal },
        async (client, callSignal) => {
          const options = { signal: callSignal };
          const { dom } = await client.domainLookupByUuid({ uuid }, options);
          const { state } = await client.domainGetState(
            { dom, flags: 0 },
            options,
          );
          return {
            runId: runIdOf(dom),
            state: machineStateOf(state, 0).state,
          };
        },
      );
    } catch (error) {
      if (error instanceof LibvirtAdapterError && error.kind === 'NotFound') {
        return null;
      }
      throw error;
    }
  }

  async setUpConsole(
    ref: MachineRef,
    signal?: AbortSignal,
  ): Promise<ConsoleSetupResult> {
    const uuid = uuidBytes(ref.uuid);
    const connection = this.registry.connection(ref.hostId);
    return this.registry.call(
      ref.hostId,
      { procedure: 'domainDefineXmlFlags', kind: 'lifecycle', signal },
      async (client, callSignal) => {
        const options = { signal: callSignal };
        const { dom } = await client.domainLookupByUuid({ uuid }, options);
        // A transient machine has no stored definition to edit.
        const { persistent } = await client.domainIsPersistent(
          { dom },
          options,
        );
        if (persistent === 0) throw new LibvirtAdapterError('Unsupported');
        const { xml } = await client.domainGetXmlDesc(
          { dom, flags: DomainXMLFlags.INACTIVE | DomainXMLFlags.SECURE },
          options,
        );
        const state = connection.state;
        if (state.state !== 'connected') {
          throw new LibvirtAdapterError('HostUnavailable');
        }
        const edit = this.edit(xml, state.info);
        if (edit.changed) {
          await client.domainDefineXmlFlags(
            { xml: edit.xml, flags: 0 },
            options,
          );
          return { appliesAt: 'next-start' };
        }
        if (dom.id < 0) return { appliesAt: 'already' };
        // The stored definition is set up; the running machine may not be.
        const live = await client.domainGetXmlDesc(
          { dom, flags: DomainXMLFlags.SECURE },
          options,
        );
        return {
          appliesAt: this.edit(live.xml, state.info).changed
            ? 'next-start'
            : 'already',
        };
      },
    );
  }

  private edit(xml: string, host: ConsoleSetupHost) {
    try {
      return editConsoleXml(xml, host);
    } catch (error) {
      if (!(error instanceof XmlParseError)) throw error;
      logger.warn("A machine's XML could not be edited.");
      throw new LibvirtAdapterError('Failed');
    }
  }

  async openVnc(
    ref: MachineRef,
    runId: number,
    signal?: AbortSignal,
  ): Promise<OpenedVnc> {
    const uuid = uuidBytes(ref.uuid);
    const remote = this.registry.connection(ref.hostId).host.kind !== 'local';
    const read = await this.registry.call(
      ref.hostId,
      { procedure: 'domainGetXmlDesc', kind: 'read', signal },
      (client, callSignal) =>
        this.read(client, callSignal, uuid, {
          withInactive: false,
          bracket: false,
        }),
    );
    if (read.domainId === null || read.domainId !== runId) {
      throw new LibvirtAdapterError('InvalidState');
    }
    const vnc = read.live.vnc;
    if (!vnc || vnc.listen !== 'socket' || vnc.socketPath === null) {
      throw new LibvirtAdapterError('InvalidState');
    }
    if (remote) {
      const stream = await this.openRemote(ref, vnc.socketPath, signal);
      try {
        await this.confirmRun(ref, uuid, runId, signal);
      } catch (error) {
        stream.destroy();
        throw error;
      }
      await authenticateVnc(stream, vnc.password, ref.hostId, signal);
      return { stream, transport: 'ssh' };
    }
    const socketPath = await this.reachablePath(vnc.socketPath);
    const stream = await connectUnixSocket(
      socketPath,
      CONSOLE_CONNECT_DEADLINE_MS,
      signal,
    ).catch((error: unknown) => {
      if (signal?.aborted) throw signal.reason;
      const cause = error instanceof Error ? error.cause : undefined;
      if (cause) {
        logger.warn(
          `Connecting to the VNC socket on host ${ref.hostId} failed: ${rawErrorDetail(cause)}`,
        );
      }
      throw mapLibvirtError(error);
    });
    try {
      // A socket at a fixed path could belong to the next run: confirm this one still runs.
      await this.confirmRun(ref, uuid, runId, signal);
    } catch (error) {
      stream.destroy();
      throw error;
    }
    await authenticateVnc(stream, vnc.password, ref.hostId, signal);
    return { stream, transport: 'local' };
  }

  /**
   * A Unix-socket channel to the socket at `path` on a remote host. The path
   * is the live XML's, used as is on the host; only a path that cannot be a
   * socket path is refused.
   */
  private async openRemote(
    ref: MachineRef,
    path: string,
    signal?: AbortSignal,
  ): Promise<Duplex> {
    if (!path.startsWith('/') || path.includes('\0')) {
      throw new LibvirtAdapterError('Unsupported');
    }
    return this.ssh.openChannel(ref.hostId, path, signal);
  }

  hostConsoleStatus(hostId: string): HostConsoleStatus {
    if (!this.isRemote(hostId)) return { lastFailure: null, sshSession: 'n/a' };
    return this.ssh.status(hostId);
  }

  private isRemote(hostId: string): boolean {
    try {
      return this.registry.connection(hostId).host.kind !== 'local';
    } catch {
      return false;
    }
  }

  private async confirmRun(
    ref: MachineRef,
    uuid: Uint8Array,
    runId: number,
    signal?: AbortSignal,
  ): Promise<void> {
    const current = await this.registry.call(
      ref.hostId,
      { procedure: 'domainLookupByUuid', kind: 'read', signal },
      async (client, callSignal) =>
        runIdOf(
          (await client.domainLookupByUuid({ uuid }, { signal: callSignal }))
            .dom,
        ),
    );
    if (current !== runId) throw new LibvirtAdapterError('InvalidState');
  }

  /**
   * One pooled read: the run's id and the XML. The domain is looked up before
   * and after the XML read (`bracket`); libvirt never reuses an id, so equal
   * ids mean the XML belongs to that run. `openVnc` skips the second lookup:
   * its `confirmRun` after the socket opens brackets the XML read as well.
   */
  private async read(
    client: LibvirtClient,
    signal: AbortSignal,
    uuid: Uint8Array,
    reading: { withInactive: boolean; bracket: boolean },
  ): Promise<ConsoleRead> {
    const options = { signal };
    const { dom } = await client.domainLookupByUuid({ uuid }, options);
    // Both reads go out together: they are one round trip to the host.
    const [{ xml }, inactiveXml] = await Promise.all([
      client.domainGetXmlDesc({ dom, flags: DomainXMLFlags.SECURE }, options),
      reading.withInactive && dom.id >= 0
        ? this.readInactive(client, dom, signal)
        : null,
    ]);
    if (reading.bracket) {
      const again = await client.domainLookupByUuid({ uuid }, options);
      if (again.dom.id !== dom.id) {
        throw new LibvirtAdapterError('InvalidState');
      }
    }
    return {
      domainId: runIdOf(dom),
      live: parseOrFail(xml),
      inactive: inactiveXml === null ? null : parseOrFail(inactiveXml),
    };
  }

  private async readInactive(
    client: LibvirtClient,
    dom: NonnullDomain,
    signal: AbortSignal,
  ): Promise<string | null> {
    try {
      const { xml } = await client.domainGetXmlDesc(
        { dom, flags: DomainXMLFlags.INACTIVE },
        { signal },
      );
      return xml;
    } catch (error) {
      // A machine without a stored definition has nothing to restart into.
      const kind = libvirtErrorKind(error);
      if (kind === 'InvalidState' || kind === 'Unsupported') return null;
      throw error;
    }
  }

  private mounts(): ConsoleSocketDirs {
    return this.config.getOrThrow<string[]>('app.libvirt.consoleSocketDirs');
  }

  /**
   * The socket's path with symlinks resolved, when it lies under a mounted
   * directory both lexically and after resolution. A missing socket is a lost
   * connection; a path outside the mounts is unsupported.
   */
  private async reachablePath(socketPath: string): Promise<string> {
    const mounts = this.mounts();
    if (!isUnderDirs(socketPath, mounts)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    let resolved: string;
    try {
      resolved = await realpath(socketPath);
    } catch {
      throw new LibvirtAdapterError('ConnectionLost');
    }
    const realMounts = (
      await Promise.all(mounts.map((dir) => realpath(dir).catch(() => null)))
    ).filter((dir): dir is string => dir !== null);
    if (!isUnderDirs(resolved, realMounts)) {
      throw new LibvirtAdapterError('Unsupported');
    }
    return resolved;
  }
}
