import {
  RfbProtocolError,
  RfbStreamClosedError,
  RfbTimeoutError,
  RfbUnknownKeyError,
  RfbUnsupportedError,
  encodePng,
  keysymForCode,
  qemuKeycode,
  type RfbClient,
} from '@rebroid/rfb';
import type { KeyboardLayoutId } from '@rebroid/rfb/keyboard';
import { setTimeout as delay } from 'node:timers/promises';
import { abortable } from '../../../common/abortable';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import {
  VmConsoleAutomationError,
  type VmConsoleClipboard,
  type VmConsoleEndReason,
  type VmConsoleKeyEvent,
  type VmConsoleLease,
  type VmConsolePointerEvent,
  type VmConsolePointerOptions,
  type VmConsoleResolution,
} from '../../contracts/vm-console-automation.port';
import type { ConsoleAutomationTimings } from './console-automation-timings';
import { mapPoint, resample } from './console-resample';
import { planTyping } from './console-type-text';

/** What a connection asks of the world around it. */
export interface AutomationConnectionDeps {
  /** Whether the machine has a tablet, so that a pointer position means something. */
  readonly absolutePointer: boolean;
  layoutOf(): KeyboardLayoutId;
  /** Whether the machine's console reports a connected guest agent now, in the run of this connection. */
  clipboardAvailable(): Promise<boolean>;
  /** Called once when the connection is over, whatever the reason. */
  onFinished(): void;
  /** Called when the set of leases changed and still has one. */
  onLeasesChanged(): void;
}

const isKnownKey = (code: string) =>
  qemuKeycode(code) !== undefined || keysymForCode(code) !== undefined;

const requireKnownKeys = (events: readonly VmConsoleKeyEvent[]) => {
  for (const { code } of events) {
    if (!isKnownKey(code)) {
      throw new VmConsoleAutomationError(
        'unknown_key',
        `Rebroid cannot send the key ${JSON.stringify(code)}.`,
      );
    }
  }
};

const tabletUnused = () =>
  new VmConsoleAutomationError(
    'pointer_unavailable',
    'The guest does not use its tablet pointer yet.',
  );

/** Waits, rethrowing the signal's own reason when it aborts. */
const pause = async (ms: number, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  if (ms <= 0) return;
  try {
    await delay(ms, undefined, signal ? { signal } : undefined);
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  }
};

/**
 * The one RFB connection to a machine's console and the leases that share it.
 * Operations that send input run one at a time, so two leases' key sequences
 * never interleave.
 */
export class AutomationConnection {
  readonly leases = new Set<AutomationLease>();
  /** Resolves when the connection is over. */
  readonly done: Promise<void>;
  private resolveDone!: () => void;
  private reason: VmConsoleEndReason | null = null;
  private busy: Promise<unknown> = Promise.resolve();
  private closingDown = false;
  /** What the automation put on the clipboard, and how often the guest had offered text by then. */
  private written?: { text: string; offers: number };
  /** The newest input: when it was sent, and what had arrived by then. */
  private lastInput: {
    at: number;
    frames: number;
    clipboardOffers: number;
  } | null = null;

  constructor(
    readonly ref: MachineRef,
    readonly runId: number,
    readonly client: RfbClient,
    readonly resolution: VmConsoleResolution,
    /** The size to put back on the last release; null when the size was not changed. */
    private readonly previousSize: VmConsoleResolution | null,
    private readonly timings: ConsoleAutomationTimings,
    private readonly deps: AutomationConnectionDeps,
  ) {
    this.done = new Promise((resolve) => {
      this.resolveDone = resolve;
    });
  }

  get ended(): VmConsoleEndReason | null {
    return this.reason;
  }

  /** The leases are over, and what they held and changed is being put back. */
  get closing(): boolean {
    return this.closingDown;
  }

  get mode(): 'native' | 'scaled' {
    return this.client.width === this.resolution.width &&
      this.client.height === this.resolution.height
      ? 'native'
      : 'scaled';
  }

  get viewerInput(): 'allow' | 'block' {
    for (const lease of this.leases) {
      if (lease.viewerInput === 'block') return 'block';
    }
    return 'allow';
  }

  addLease(options: {
    viewerInput: 'allow' | 'block';
    keyPacingMs: number;
  }): AutomationLease {
    const lease = new AutomationLease(this, options);
    this.leases.add(lease);
    return lease;
  }

  /** Ends the connection at once: every lease's `ended` settles with `reason`. */
  finish(reason: VmConsoleEndReason) {
    if (this.reason) return;
    this.reason = reason;
    this.endLeases(reason);
    void this.client.close();
    this.deps.onFinished();
    this.resolveDone();
  }

  private endLeases(reason: VmConsoleEndReason) {
    for (const lease of this.leases) lease.settle(reason);
    this.leases.clear();
  }

  /**
   * Ends a connection to a machine that goes on: the leases first, then lets
   * go of the keys and buttons they held and puts the previous size back, best
   * effort.
   */
  async windDown(reason: VmConsoleEndReason) {
    if (this.closingDown || this.reason) return;
    this.closingDown = true;
    this.endLeases(reason);
    try {
      // The operations were aborted; they still have to let go of what they hold.
      await Promise.race([
        this.busy,
        delay(this.timings.restoreMs, undefined, { ref: false }),
      ]);
      if (this.previousSize && !this.reason) {
        await this.client
          .setDesktopSize(this.previousSize.width, this.previousSize.height, {
            timeoutMs: this.timings.restoreMs,
          })
          .catch(() => undefined);
      }
    } finally {
      this.finish(reason);
    }
  }

  /** Takes a lease out. The last one winds the connection down. */
  async releaseLease(lease: AutomationLease) {
    if (!this.leases.delete(lease)) return;
    lease.settle('released');
    if (this.leases.size > 0) {
      this.deps.onLeasesChanged();
      return;
    }
    await this.windDown('released');
  }

  // ---- what leases do ----

  async screenshot() {
    if (this.lastInput) {
      await this.client.updatedSince(this.lastInput.frames, {
        timeoutMs: this.landingMs(this.lastInput),
      });
    }
    await this.client.settled({
      quietMs: this.timings.settleQuietMs,
      timeoutMs: this.timings.settleTimeoutMs,
    });
    const { width, height } = this.resolution;
    if (this.mode === 'native') {
      return { png: await this.client.screenshot(), width, height };
    }
    const scaled = resample(this.client.snapshot(), width, height);
    return { png: await encodePng(width, height, scaled.rgb), width, height };
  }

  /** Notes that input is about to be sent, so that the next picture or clipboard text waits for what it does. */
  private noteInput() {
    this.lastInput = {
      at: performance.now(),
      frames: this.client.updateCount,
      clipboardOffers: this.client.clipboardOffers,
    };
  }

  /** How long the input at `at` may still take to show in the guest. */
  private landingMs({ at }: { at: number }) {
    return Math.max(0, at + this.timings.inputLandMs - performance.now());
  }

  pointer(
    events: readonly VmConsolePointerEvent[],
    pacingMs: number,
    signal?: AbortSignal,
  ) {
    if (!this.deps.absolutePointer) {
      throw new VmConsoleAutomationError(
        'pointer_unavailable',
        'The machine has no tablet, so the pointer cannot be placed.',
      );
    }
    this.requireSendable(events);
    if (!validPacing(pacingMs)) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        'The pointer pacing must be from 0 to 1000 milliseconds.',
      );
    }
    return this.exclusive(async () => {
      signal?.throwIfAborted();
      const isPlaceable = await abortable(
        this.client.pointerPlaceable(this.timings.pointerMs),
        signal,
      );
      if (!isPlaceable) throw tabletUnused();
      await this.sendPointer(events, pacingMs, signal);
    });
  }

  private requireSendable(events: readonly VmConsolePointerEvent[]) {
    const { width, height } = this.resolution;
    const inside = (value: number, size: number) =>
      Number.isInteger(value) && value >= 0 && value < size;
    for (const event of events) {
      if (
        !inside(event.x, width) ||
        !inside(event.y, height) ||
        !inside(event.buttons, 256)
      ) {
        throw new VmConsoleAutomationError(
          'invalid_argument',
          `The pointer event is outside the ${width}x${height} screen.`,
        );
      }
    }
    if ((events.at(-1)?.buttons ?? 0) !== 0) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        'The last pointer event must hold no button.',
      );
    }
  }

  /** Sends pointer events paced; on a failure or abort the buttons still held are released in place. */
  private async sendPointer(
    events: readonly VmConsolePointerEvent[],
    pacingMs: number,
    signal?: AbortSignal,
  ) {
    let heldAt: VmConsolePointerEvent | null = null;
    try {
      for (const [index, event] of events.entries()) {
        signal?.throwIfAborted();
        this.sendPointerEvent(event);
        heldAt = event.buttons === 0 ? null : event;
        if (index < events.length - 1) await pause(pacingMs, signal);
      }
    } catch (error) {
      if (heldAt && !this.reason) {
        try {
          this.sendPointerEvent({ ...heldAt, buttons: 0 });
        } catch {
          // The connection is gone; its end is reported instead.
        }
      }
      throw error;
    }
  }

  private sendPointerEvent(event: VmConsolePointerEvent) {
    // QEMU would move the guest's pointer by these numbers instead of to them.
    if (this.client.absolutePointer === false) throw tabletUnused();
    const target =
      this.mode === 'native'
        ? event
        : mapPoint(event, this.resolution, {
            width: this.client.width,
            height: this.client.height,
          });
    this.noteInput();
    this.client.pointer(target.x, target.y, event.buttons);
  }

  /** Runs `run` after the input operations before it. */
  exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.busy.then(run, run);
    this.busy = result.catch(() => undefined);
    return result;
  }

  keys(
    events: readonly VmConsoleKeyEvent[],
    pacingMs: number,
    signal?: AbortSignal,
  ) {
    requireKnownKeys(events);
    return this.exclusive(() => this.sendKeys(events, pacingMs, signal));
  }

  /** Sends key events paced; on a failure or abort the keys still held are released. */
  private async sendKeys(
    events: readonly VmConsoleKeyEvent[],
    pacingMs: number,
    signal?: AbortSignal,
  ) {
    const held = new Set<string>();
    try {
      for (const [index, event] of events.entries()) {
        signal?.throwIfAborted();
        this.noteInput();
        this.client.keyEvent(event.code, event.down);
        if (event.down) held.add(event.code);
        else held.delete(event.code);
        if (index < events.length - 1) await pause(pacingMs, signal);
      }
    } catch (error) {
      if (!this.reason) {
        for (const code of [...held].reverse()) {
          try {
            this.client.keyEvent(code, false);
          } catch {
            // The connection is gone; nothing stays pressed.
          }
        }
      }
      throw error;
    }
  }

  async typeText(text: string, pacingMs: number, signal?: AbortSignal) {
    const plan = planTyping(text, this.deps.layoutOf());
    if (plan.untypable.length > 0) {
      throw new VmConsoleAutomationError(
        'text_untypable',
        `The keyboard layout has no key for ${plan.untypable.length} character(s).`,
        plan.untypable,
      );
    }
    await this.keys(plan.events, pacingMs, signal);
  }

  /** The guest clipboard. QEMU does not answer for an empty one. */
  private async readClipboard(): Promise<string> {
    // QEMU gives a client nothing back of what it put there itself.
    if (this.written?.offers === this.client.clipboardOffers)
      return this.written.text;
    this.written = undefined;
    try {
      return await this.client.readText({
        timeoutMs: this.timings.clipboardReadMs,
      });
    } catch (error) {
      if (
        error instanceof RfbTimeoutError ||
        error instanceof RfbUnsupportedError
      ) {
        return '';
      }
      throw error;
    }
  }

  private async writeClipboard(text: string) {
    const offers = this.client.clipboardOffers;
    try {
      await this.client.writeText(text, {
        timeoutMs: this.timings.clipboardWriteMs,
      });
    } catch (error) {
      if (error instanceof RfbUnsupportedError) {
        throw new VmConsoleAutomationError(
          'clipboard_failed',
          'The console does not take clipboard text.',
        );
      }
      // Most guests ask for the text only when a program pastes. The client answers then.
      if (!(error instanceof RfbTimeoutError)) throw error;
    }
    this.written = { text, offers };
  }

  async clipboard(): Promise<VmConsoleClipboard | null> {
    if (!(await this.deps.clipboardAvailable())) return null;
    return {
      // A call that aborts while it waits its turn never reaches the guest.
      read: async (signal) => {
        signal?.throwIfAborted();
        return abortable(
          this.exclusive(async () => {
            signal?.throwIfAborted();
            // The guest tells of a copy some time after the keys for it.
            if (this.lastInput)
              await this.client.clipboardOfferedSince(
                this.lastInput.clipboardOffers,
                this.landingMs(this.lastInput),
              );
            return this.readClipboard();
          }),
          signal,
        );
      },
      write: async (text, signal) => {
        signal?.throwIfAborted();
        await abortable(
          this.exclusive(async () => {
            signal?.throwIfAborted();
            await this.writeClipboard(text);
          }),
          signal,
        );
      },
    };
  }
}

export const validPacing = (value: number) =>
  Number.isFinite(value) && value >= 0 && value <= 1_000;

const leaseEnded = () =>
  new VmConsoleAutomationError('lease_ended', 'The lease ended.');

/** One automation's hold on the connection. */
export class AutomationLease implements VmConsoleLease {
  readonly ended: Promise<VmConsoleEndReason>;
  readonly viewerInput: 'allow' | 'block';
  private readonly keyPacingMs: number;
  private settleEnded!: (reason: VmConsoleEndReason) => void;
  private readonly over = new AbortController();

  constructor(
    private readonly connection: AutomationConnection,
    options: { viewerInput: 'allow' | 'block'; keyPacingMs: number },
  ) {
    this.viewerInput = options.viewerInput;
    if (!validPacing(options.keyPacingMs)) {
      throw new VmConsoleAutomationError(
        'invalid_argument',
        'The key pacing must be from 0 to 1000 milliseconds.',
      );
    }
    this.keyPacingMs = options.keyPacingMs;
    this.ended = new Promise((resolve) => {
      this.settleEnded = resolve;
    });
  }

  get runId(): number {
    return this.connection.runId;
  }

  get resolution(): VmConsoleResolution {
    return this.connection.resolution;
  }

  get mode(): 'native' | 'scaled' {
    return this.connection.mode;
  }

  /** Marks the lease over and settles `ended`. */
  settle(reason: VmConsoleEndReason) {
    this.over.abort(leaseEnded());
    this.settleEnded(reason);
  }

  screenshot(signal?: AbortSignal) {
    return this.run(signal, (either) =>
      abortable(this.connection.screenshot(), either),
    );
  }

  keys(sequence: readonly VmConsoleKeyEvent[], signal?: AbortSignal) {
    return this.run(signal, (either) =>
      this.connection.keys(sequence, this.keyPacingMs, either),
    );
  }

  typeText(text: string, signal?: AbortSignal) {
    return this.run(signal, (either) =>
      this.connection.typeText(text, this.keyPacingMs, either),
    );
  }

  pointer(
    sequence: readonly VmConsolePointerEvent[],
    options: VmConsolePointerOptions = {},
  ) {
    return this.run(options.signal, (either) =>
      this.connection.pointer(
        sequence,
        options.pacingMs ?? this.keyPacingMs,
        either,
      ),
    );
  }

  async clipboard(signal?: AbortSignal): Promise<VmConsoleClipboard | null> {
    const clipboard = await this.run(signal, (either) =>
      abortable(this.connection.clipboard(), either),
    );
    return (
      clipboard && {
        read: (during) => this.run(during, (either) => clipboard.read(either)),
        write: (text, during) =>
          this.run(during, (either) => clipboard.write(text, either)),
      }
    );
  }

  release() {
    return this.connection.releaseLease(this);
  }

  private async run<T>(
    signal: AbortSignal | undefined,
    call: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    this.over.signal.throwIfAborted();
    signal?.throwIfAborted();
    try {
      return await call(
        signal ? AbortSignal.any([this.over.signal, signal]) : this.over.signal,
      );
    } catch (error) {
      throw this.translate(error);
    }
  }

  private translate(error: unknown): unknown {
    if (
      this.over.signal.aborted ||
      error instanceof RfbStreamClosedError ||
      // The client closes the connection when it cannot read what comes.
      error instanceof RfbProtocolError
    ) {
      return leaseEnded();
    }
    if (error instanceof RfbUnknownKeyError) {
      return new VmConsoleAutomationError(
        'unknown_key',
        `Rebroid cannot send the key ${JSON.stringify(error.code)}.`,
      );
    }
    return error;
  }
}
