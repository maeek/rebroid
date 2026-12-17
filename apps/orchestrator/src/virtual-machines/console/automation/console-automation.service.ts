import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RfbClient, RfbTimeoutError, encoding } from '@rebroid/rfb';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import {
  LIBVIRT_CONSOLE,
  type LibvirtConsolePort,
} from '../../../libvirt/contracts/libvirt-console.port';
import {
  isHostId,
  isMachineUuid,
  type MachineRef,
} from '../../../libvirt/contracts/libvirt-host';
import {
  VmConsoleAutomationError,
  type VmConsoleAcquireOptions,
  type VmConsoleAutomationPort,
  type VmConsoleEndReason,
  type VmConsoleLease,
  type VmConsoleResolution,
} from '../../contracts/vm-console-automation.port';
import { MachineMetadataService } from '../../metadata/machine-metadata.service';
import { ConsoleMetrics } from '../sessions/console-metrics';
import { consolePipeLimits } from '../sessions/console-pipe';
import { ConsoleSessionService } from '../sessions/console-session.service';
import type { ConsoleRunWatch } from '../sessions/console-run-watch';
import {
  AutomationConnection,
  validPacing,
  type AutomationLease,
} from './console-automation-connection';
import { ConsoleAutomationState } from './console-automation-state';
import {
  defaultAutomationTimings,
  type ConsoleAutomationTimings,
} from './console-automation-timings';

const feature = 'feature.virtual-machines';
const maxDimension = 8192;

interface AutomationSettings {
  maxAutomation: number;
  keyPacingMs: number;
  /** Not in the production configuration: specs shorten the waits. */
  timings?: Partial<ConsoleAutomationTimings>;
}

/** One machine's connection, from the first acquire until it is over. */
interface Entry {
  ref: MachineRef;
  resolution: VmConsoleResolution;
  controller: AbortController;
  ready: Promise<AutomationConnection>;
  /** Acquires that wait for the connection or have not taken their lease yet. */
  claims: number;
  connection: AutomationConnection | null;
}

const keyOf = (ref: MachineRef) => `${ref.hostId}/${ref.uuid}`;

const unavailable = (message: string) =>
  new VmConsoleAutomationError('console_unavailable', message);

/** What a console close reason means to a lease. */
const endReasonOf = (reason: unknown): VmConsoleEndReason => {
  switch (reason) {
    case 'machine_stopped':
    case 'upstream_failed':
    case 'revoked':
      return reason;
    default:
      return 'closed';
  }
};

/** Raw locally, where bytes are free; ZRLE over SSH, where they are not. */
const pixelEncodingsOf = (transport: 'local' | 'ssh'): readonly number[] =>
  transport === 'local'
    ? [encoding.raw, encoding.copyRect, encoding.zrle, encoding.zlib]
    : [encoding.zrle, encoding.zlib, encoding.copyRect, encoding.raw];

const validResolution = (resolution: VmConsoleResolution) =>
  [resolution.width, resolution.height].every(
    (size) => Number.isInteger(size) && size >= 1 && size <= maxDimension,
  );

/** Resolves with `promise`, or rejects with the signal's reason when it aborts first. */
const abortable = <T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> => {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });
};

/**
 * The automation console: one RFB connection per machine, shared by every
 * lease on it. It ends with the same events as viewer sessions, because the
 * session service ends everything bound to a run (`watchRun`).
 */
@Injectable()
export class ConsoleAutomationService implements VmConsoleAutomationPort {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly config: ConfigService,
    @Inject(LIBVIRT_CONSOLE) private readonly consoles: LibvirtConsolePort,
    private readonly features: FeatureFlagsService,
    private readonly sessions: ConsoleSessionService,
    private readonly state: ConsoleAutomationState,
    private readonly metadata: MachineMetadataService,
    private readonly metrics: ConsoleMetrics,
  ) {}

  async acquire(
    machine: MachineRef,
    options: VmConsoleAcquireOptions,
  ): Promise<VmConsoleLease> {
    const { signal } = options;
    signal?.throwIfAborted();
    if (!isHostId(machine.hostId) || !isMachineUuid(machine.uuid)) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        'The machine reference is not valid.',
      );
    }
    // Events, holds and shared connections all compare the lower-case UUID.
    const ref: MachineRef = {
      hostId: machine.hostId,
      uuid: machine.uuid.toLowerCase(),
    };
    if (!validResolution(options.resolution)) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        `The resolution must be whole numbers from 1 to ${maxDimension}.`,
      );
    }
    if (
      (options.viewerInput !== 'allow' && options.viewerInput !== 'block') ||
      (options.keyPacingMs !== undefined && !validPacing(options.keyPacingMs))
    ) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        'The viewer input must be allow or block, and the key pacing from 0 to 1000 milliseconds.',
      );
    }
    if (!this.features.isEnabled(feature)) {
      throw new VmConsoleAutomationError(
        'feature_disabled',
        'Virtual machines are turned off.',
      );
    }
    const settings = this.settings();
    const key = keyOf(ref);
    let entry = this.entries.get(key);
    // A connection whose last lease went is putting the size back; wait for it to be gone.
    while (entry?.connection?.closing) {
      await abortable(entry.connection.done, signal);
      entry = this.entries.get(key);
    }
    if (entry) {
      const { width, height } = entry.resolution;
      if (
        width !== options.resolution.width ||
        height !== options.resolution.height
      ) {
        throw new VmConsoleAutomationError(
          'console_resolution_conflict',
          `Another automation holds this console at ${width}x${height}.`,
        );
      }
    } else {
      if (this.entries.size >= settings.maxAutomation) {
        throw new VmConsoleAutomationError(
          'automation_limit',
          'Rebroid already has the most automation consoles open it allows.',
        );
      }
      entry = this.open(ref, options, settings);
    }
    // The claim holds the entry open until this acquire has its lease (or has given up).
    entry.claims += 1;
    let lease: AutomationLease | undefined;
    try {
      const connection = await abortable(entry.ready, signal);
      if (connection.ended) {
        throw unavailable('The console ended before the lease began.');
      }
      lease = connection.addLease({
        viewerInput: options.viewerInput,
        keyPacingMs: options.keyPacingMs ?? settings.keyPacingMs,
      });
      this.state.activate(ref, connection.viewerInput);
      return lease;
    } finally {
      entry.claims -= 1;
      if (!lease) this.closeIfAbandoned(entry);
    }
  }

  private closeIfAbandoned(entry: Entry) {
    const { connection } = entry;
    if (
      connection &&
      entry.claims === 0 &&
      connection.leases.size === 0 &&
      !connection.ended &&
      !connection.closing
    ) {
      connection.finish('released');
    }
  }

  private open(
    ref: MachineRef,
    options: VmConsoleAcquireOptions,
    settings: AutomationSettings,
  ): Entry {
    const entry: Entry = {
      ref,
      resolution: { ...options.resolution },
      controller: new AbortController(),
      claims: 0,
      connection: null,
      // Runs after this literal is assigned, so `entry` exists by then.
      ready: Promise.resolve().then(() =>
        this.connect(entry, options.viewerInput, settings),
      ),
    };
    this.entries.set(keyOf(ref), entry);
    // Waiters see a failure; nobody else needs to.
    entry.ready.then(
      () => this.closeIfAbandoned(entry),
      () => undefined,
    );
    return entry;
  }

  /** Opens the machine's VNC for an entry, sets the resolution and wraps it all in a connection. */
  private async connect(
    entry: Entry,
    viewerInput: 'allow' | 'block',
    settings: AutomationSettings,
  ): Promise<AutomationConnection> {
    const { ref, controller, resolution } = entry;
    const { signal } = controller;
    let unwatch: (() => void) | undefined;
    let watch: ConsoleRunWatch | undefined;
    let announced = false;
    let counted = false;
    let client: RfbClient | undefined;
    const cleanUp = () => {
      unwatch?.();
      if (announced) this.state.deactivate(ref);
      if (counted) this.metrics.automationClosed(ref.hostId);
      if (this.entries.get(keyOf(ref)) === entry) {
        this.entries.delete(keyOf(ref));
      }
    };
    try {
      // Bound to the machine before the first await, so an event during the open ends it too.
      // The run is not known yet: the watch ends with any event for the machine until it is.
      watch = {
        hostId: ref.hostId,
        uuid: ref.uuid,
        domainId: null,
        end: (reason) => controller.abort(reason),
      };
      unwatch = this.sessions.watchRun(watch);
      const info = await this.consoles.getConsoleInfo(ref, signal);
      signal.throwIfAborted();
      if (!this.features.isEnabled(feature)) {
        throw new VmConsoleAutomationError(
          'feature_disabled',
          'Virtual machines are turned off.',
        );
      }
      if (info.domainId === null) {
        throw unavailable('The machine is not running.');
      }
      if (info.vnc.state !== 'ready') {
        throw unavailable('The console of this machine is not ready.');
      }
      const { domainId } = info;
      watch.domainId = domainId;
      const vnc = await this.consoles.openVnc(ref, domainId, signal);
      client = await RfbClient.connect(vnc.stream, {
        ...(vnc.password === null ? {} : { password: vnc.password }),
        pixelEncodings: pixelEncodingsOf(vnc.transport),
        signal,
      });
      signal.throwIfAborted();
      this.state.activate(ref, viewerInput);
      announced = true;
      this.metrics.automationOpened(ref.hostId);
      counted = true;
      const timings = { ...defaultAutomationTimings, ...settings.timings };
      const previous = { width: client.width, height: client.height };
      const resized = await this.fixResolution(
        client,
        resolution,
        timings.resizeMs,
      );
      signal.throwIfAborted();
      const connection = new AutomationConnection(
        ref,
        domainId,
        client,
        { ...resolution },
        resized ? previous : null,
        timings,
        {
          layoutOf: () => this.metadata.keyboardLayoutOf(ref),
          clipboardAvailable: () => this.clipboardAvailable(ref, domainId),
          onFinished: cleanUp,
          onLeasesChanged: () =>
            this.state.activate(ref, connection.viewerInput),
        },
      );
      entry.connection = connection;
      signal.addEventListener(
        'abort',
        () => connection.finish(endReasonOf(signal.reason)),
        { once: true },
      );
      void client.closed.then(() => {
        if (connection.ended) return;
        // The machine's stop event usually follows its socket closing by moments.
        setTimeout(
          () => connection.finish('upstream_failed'),
          consolePipeLimits.upstreamEndGraceMs,
        ).unref();
      });
      return connection;
    } catch (error) {
      const endedByEvent = signal.aborted;
      cleanUp();
      void client?.close();
      controller.abort();
      if (endedByEvent && !(error instanceof VmConsoleAutomationError)) {
        throw unavailable('The console ended while it was opening.');
      }
      throw error;
    }
  }

  /**
   * Asks the guest for the resolution. Returns whether the size may have
   * changed, so the last release puts the previous one back. A guest that
   * does not take it leaves the connection `scaled`.
   */
  private async fixResolution(
    client: RfbClient,
    resolution: VmConsoleResolution,
    timeoutMs: number,
  ): Promise<boolean> {
    if (
      client.width === resolution.width &&
      client.height === resolution.height
    ) {
      return false;
    }
    if (!client.extendedDesktopSize) return false;
    try {
      const result = await client.setDesktopSize(
        resolution.width,
        resolution.height,
        { timeoutMs },
      );
      return result.status === 0 || result.status === 4;
    } catch (error) {
      if (error instanceof RfbTimeoutError) return true;
      throw error;
    }
  }

  /** Whether the console reports a connected agent right now, in the run of the connection. */
  private async clipboardAvailable(ref: MachineRef, domainId: number) {
    try {
      const info = await this.consoles.getConsoleInfo(ref);
      return (
        info.domainId === domainId && info.clipboard.state === 'agent-connected'
      );
    } catch {
      return false;
    }
  }

  private settings(): AutomationSettings {
    return this.config.getOrThrow<AutomationSettings>(
      'app.virtualMachines.console',
    );
  }
}
