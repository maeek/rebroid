import {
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
import { abortable } from './abortable';
import type { MachineRef } from '../../../libvirt/contracts/libvirt-host';
import {
  VmConsoleAutomationError,
  type VmConsoleClipboard,
  type VmConsoleEndReason,
  type VmConsoleKeyEvent,
  type VmConsoleLease,
  type VmConsoleResolution,
  type VmConsoleTypeTextOptions,
} from '../../contracts/vm-console-automation.port';
import type { ConsoleAutomationTimings } from './console-automation-timings';
import { mapPoint, resample } from './console-resample';
import { defaultPasteChord, planTyping } from './console-type-text';

/** What a connection asks of the world around it. */
export interface AutomationConnectionDeps {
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

  /** The last lease was released and the previous size is being restored. */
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

  /** Ends the connection: every lease's `ended` settles with `reason`. */
  finish(reason: VmConsoleEndReason) {
    if (this.reason) return;
    this.reason = reason;
    for (const lease of [...this.leases]) lease.settle(reason);
    this.leases.clear();
    void this.client.close();
    this.deps.onFinished();
    this.resolveDone();
  }

  /** Takes a lease out. The last one puts the previous size back, best effort, and closes. */
  async releaseLease(lease: AutomationLease) {
    if (!this.leases.delete(lease)) return;
    lease.settle('released');
    if (this.leases.size > 0) {
      this.deps.onLeasesChanged();
      return;
    }
    this.closingDown = true;
    try {
      if (this.previousSize && !this.reason) {
        await this.client
          .setDesktopSize(this.previousSize.width, this.previousSize.height, {
            timeoutMs: this.timings.restoreMs,
          })
          .catch(() => undefined);
      }
    } finally {
      this.finish('released');
    }
  }

  // ---- what leases do ----

  async screenshot() {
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

  pointer(event: { x: number; y: number; buttons: number }) {
    const { width, height } = this.resolution;
    const inside = (value: number, size: number) =>
      Number.isInteger(value) && value >= 0 && value < size;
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
    const target =
      this.mode === 'native'
        ? event
        : mapPoint(event, this.resolution, {
            width: this.client.width,
            height: this.client.height,
          });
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

  async typeText(
    text: string,
    pacingMs: number,
    options: VmConsoleTypeTextOptions,
  ) {
    const { signal } = options;
    const chord = options.pasteChord ?? defaultPasteChord;
    requireKnownKeys(chord);
    const plan = planTyping(text, this.deps.layoutOf());
    if (plan.pasted.length > 0 && !(await this.deps.clipboardAvailable())) {
      throw new VmConsoleAutomationError(
        'text_untypable',
        `The keyboard layout has no key for ${plan.pasted.length} character(s) and the clipboard is unavailable.`,
        plan.pasted,
      );
    }
    await this.exclusive(async () => {
      let previous: string | null | undefined;
      try {
        for (const step of plan.steps) {
          signal?.throwIfAborted();
          if (step.kind === 'keys') {
            await this.sendKeys(step.events, pacingMs, signal);
            continue;
          }
          if (previous === undefined) {
            previous = await this.readClipboard(this.timings.clipboardReadMs);
          }
          await this.writeClipboard(step.text);
          await this.pasteAndWait(chord, pacingMs, signal);
        }
      } finally {
        if (typeof previous === 'string' && !this.reason) {
          await this.writeClipboard(previous).catch(() => undefined);
        }
      }
    });
  }

  /**
   * Sends the paste chord and waits for the guest to draw the paste: the
   * guest fetches the clipboard and pastes some time after the chord, so keys
   * sent at once could land before it. The screen settles first, so an update
   * for earlier keys does not count as the paste.
   */
  private async pasteAndWait(
    chord: readonly VmConsoleKeyEvent[],
    pacingMs: number,
    signal?: AbortSignal,
  ) {
    await abortable(
      this.client.settled({
        quietMs: this.timings.settleQuietMs,
        timeoutMs: this.timings.settleTimeoutMs,
      }),
      signal,
    );
    const before = this.client.updateCount;
    await this.sendKeys(chord, pacingMs, signal);
    await abortable(
      this.client.updatedSince(before, {
        timeoutMs: this.timings.pasteLandMs,
      }),
      signal,
    );
    await abortable(
      this.client.settled({
        quietMs: this.timings.pasteSettleMs,
        timeoutMs: this.timings.settleTimeoutMs,
      }),
      signal,
    );
  }

  /** The guest clipboard, or null when it gave none in time (QEMU does not answer for an empty one). */
  private async readClipboard(timeoutMs: number): Promise<string | null> {
    try {
      return await this.client.readText({ timeoutMs });
    } catch (error) {
      if (
        error instanceof RfbTimeoutError ||
        error instanceof RfbUnsupportedError
      ) {
        return null;
      }
      throw error;
    }
  }

  private async writeClipboard(text: string) {
    try {
      await this.client.writeText(text, {
        timeoutMs: this.timings.clipboardWriteMs,
      });
    } catch (error) {
      if (
        error instanceof RfbTimeoutError ||
        error instanceof RfbUnsupportedError
      ) {
        throw new VmConsoleAutomationError(
          'clipboard_failed',
          'The guest did not take the clipboard text.',
        );
      }
      throw error;
    }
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
            return (
              (await this.readClipboard(this.timings.clipboardReadMs)) ?? ''
            );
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

/** One automation's hold on the connection. */
export class AutomationLease implements VmConsoleLease {
  readonly ended: Promise<VmConsoleEndReason>;
  readonly viewerInput: 'allow' | 'block';
  private readonly keyPacingMs: number;
  private settleEnded!: (reason: VmConsoleEndReason) => void;
  private over = false;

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

  get resolution(): VmConsoleResolution {
    return this.connection.resolution;
  }

  get mode(): 'native' | 'scaled' {
    return this.connection.mode;
  }

  /** Marks the lease over and settles `ended`. */
  settle(reason: VmConsoleEndReason) {
    this.over = true;
    this.settleEnded(reason);
  }

  screenshot(signal?: AbortSignal) {
    return this.run(signal, () =>
      abortable(this.connection.screenshot(), signal),
    );
  }

  keys(sequence: readonly VmConsoleKeyEvent[], signal?: AbortSignal) {
    return this.run(signal, () =>
      this.connection.keys(sequence, this.keyPacingMs, signal),
    );
  }

  typeText(text: string, options: VmConsoleTypeTextOptions = {}) {
    return this.run(options.signal, () =>
      this.connection.typeText(text, this.keyPacingMs, options),
    );
  }

  pointer(
    event: { x: number; y: number; buttons: number },
    signal?: AbortSignal,
  ) {
    // Sending is immediate, so `run`'s check before it is all an abort can stop.
    return this.run(signal, () =>
      Promise.resolve(this.connection.pointer(event)),
    );
  }

  clipboard() {
    return this.run(undefined, () => this.connection.clipboard());
  }

  release() {
    return this.connection.releaseLease(this);
  }

  private async run<T>(
    signal: AbortSignal | undefined,
    call: () => Promise<T>,
  ): Promise<T> {
    this.assertActive();
    signal?.throwIfAborted();
    try {
      return await call();
    } catch (error) {
      throw this.translate(error);
    }
  }

  private assertActive() {
    if (this.over) {
      throw new VmConsoleAutomationError('lease_ended', 'The lease ended.');
    }
  }

  private translate(error: unknown): unknown {
    if (this.over || error instanceof RfbStreamClosedError) {
      return new VmConsoleAutomationError('lease_ended', 'The lease ended.');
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
