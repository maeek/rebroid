import type { KeyCombination } from '@rebroid/core/automation/key-combination';
import type { MachineRef } from '@rebroid/libvirt-adapter/contracts';
import { planText, type KeyboardLayoutId } from '@rebroid/rfb/keyboard';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import type {
  ClipboardPort,
  DesktopInputPort,
  MouseButton,
  PointerPort,
  ScreenPort,
  TextPort,
} from '../../workflow-targets/contracts/screen-ports';
import {
  VmConsoleAutomationError,
  type VmConsoleAutomationPort,
  type VmConsoleEndReason,
  type VmConsoleKeyEvent,
  type VmConsoleLease,
  type VmConsolePointerEvent,
} from '../contracts/vm-console-automation.port';
import { consoleEndings, consoleFailure } from './console-failure';

/** The screen that steps see, whatever the guest's is. One size for all runs, because runs on a machine share its console. */
const workflowScreen = { width: 1280, height: 800 } as const;

/** Between pointer events. A guest reads its tablet some times a second and must see each of them. */
const pointerPacingMs = 20;

const buttonBits = {
  left: 1,
  middle: 2,
  right: 4,
  wheelUp: 8,
  wheelDown: 16,
} satisfies Record<MouseButton | 'wheelUp' | 'wheelDown', number>;

/** Moves to a point and presses a button there a number of times. */
const presses = (
  { x, y }: { x: number; y: number },
  buttons: number,
  times: number,
): VmConsolePointerEvent[] => [
  { x, y, buttons: 0 },
  ...Array.from({ length: times }, () => [
    { x, y, buttons },
    { x, y, buttons: 0 },
  ]).flat(),
];

/** Holds the left button from one point to the other. */
const drag = ({
  x1,
  y1,
  x2,
  y2,
  durationMs,
}: Parameters<PointerPort['swipe']>[0]): VmConsolePointerEvent[] => {
  const moves = Math.max(2, Math.round(durationMs / pointerPacingMs));
  const between = (from: number, to: number, move: number) =>
    Math.round(from + ((to - from) * move) / moves);
  return [
    { x: x1, y: y1, buttons: 0 },
    ...Array.from({ length: moves + 1 }, (_, move) => ({
      x: between(x1, x2, move),
      y: between(y1, y2, move),
      buttons: buttonBits.left,
    })),
    { x: x2, y: y2, buttons: 0 },
  ];
};

/** The key events of a combination on a guest with this keyboard layout. */
const keyEventsOf = (
  { modifiers, key }: KeyCombination,
  times: number,
  layout: KeyboardLayoutId,
): VmConsoleKeyEvent[] => {
  const held = new Set(modifiers);
  let code: string;
  if ('code' in key) ({ code } = key);
  else {
    const { strokes, unmapped } = planText(key.character, layout);
    // A character that takes a dead key first is no key to combine with others.
    if (unmapped.length > 0 || strokes.length !== 1)
      throw new TargetOperationError(
        `The keyboard layout of the machine has no single key for "${key.character}".`,
        'unsupported',
      );
    const [stroke] = strokes;
    ({ code } = stroke);
    if (stroke.shift) held.add('ShiftLeft');
    if (stroke.altGr) held.add('AltRight');
  }
  const holding = [...held];
  return [
    ...holding.map((modifier) => ({ code: modifier, down: true })),
    ...Array.from({ length: times }, () => [
      { code, down: true },
      { code, down: false },
    ]).flat(),
    ...holding.reverse().map((modifier) => ({ code: modifier, down: false })),
  ];
};

interface RunConsoleWorld {
  ref: MachineRef;
  consoles: VmConsoleAutomationPort;
  /** Keeps viewers from typing until the returned function is called. */
  blockViewers: () => () => void;
  layoutOf: () => KeyboardLayoutId;
  isPaused: () => boolean;
}

/**
 * The console of a machine as one run uses it. It is taken at the first step
 * that needs it and kept until the run ends, and so long nobody else types on
 * it. When the run itself switches the machine, the next step takes the
 * console again. When it went away for another reason, one step says so.
 */
export class RunConsole {
  private lease?: VmConsoleLease;
  /** The run asked for something that ends the console, and it has not ended yet. */
  private endExpected = false;
  /** Why the console went away, until a step has told it. */
  private lostBecause?: VmConsoleEndReason;
  private letViewersIn?: () => void;
  private isReleased = false;

  constructor(private readonly world: RunConsoleWorld) {}

  readonly screen: ScreenPort = {
    capture: (signal) =>
      this.use('The screenshot', signal, async (lease) => {
        const { png } = await lease.screenshot(signal);
        return {
          mimeType: 'image/png',
          dataUrl: `data:image/png;base64,${png.toString('base64')}`,
          capturedAt: new Date().toISOString(),
        };
      }),
    // A restart from inside the guest keeps the run id, so this alone does not
    // tell a picture from before it.
    identity: () => {
      const { hostId, uuid } = this.world.ref;
      return [hostId, uuid, this.lease?.runId ?? 'no-console'].join('|');
    },
  };

  readonly pointer: PointerPort = {
    size: () => Promise.resolve({ ...workflowScreen }),
    tap: (x, y, signal) =>
      this.point('The tap', presses({ x, y }, buttonBits.left, 1), signal),
    swipe: (input, signal) => this.point('The swipe', drag(input), signal),
  };

  readonly text: TextPort = {
    type: (text, signal) =>
      this.input('Typing the text', signal, (lease) =>
        lease.typeText(text, signal),
      ),
  };

  readonly desktopInput: DesktopInputPort = {
    click: ({ button, clicks, ...point }, signal) =>
      this.point(
        'The click',
        presses(point, buttonBits[button], clicks),
        signal,
      ),
    scroll: ({ direction, notches, ...point }, signal) =>
      this.point(
        'Scrolling',
        presses(
          point,
          direction === 'up' ? buttonBits.wheelUp : buttonBits.wheelDown,
          notches,
        ),
        signal,
      ),
    press: async (combination, times, signal) => {
      const events = keyEventsOf(combination, times, this.world.layoutOf());
      await this.input('Pressing the keys', signal, (lease) =>
        lease.keys(events, signal),
      );
    },
  };

  readonly clipboard: ClipboardPort = {
    read: (signal) =>
      this.use('Reading the clipboard', signal, async (lease) => {
        const clipboard = await lease.clipboard(signal);
        if (!clipboard) return { text: '', supported: false };
        return { text: await clipboard.read(signal), supported: true };
      }),
    write: (text, signal) =>
      this.input('Writing the clipboard', signal, async (lease) => {
        const clipboard = await lease.clipboard(signal);
        await clipboard?.write(text, signal);
        return { supported: clipboard !== null };
      }),
  };

  /**
   * The run asks for a change that ends the console now or later, and says
   * then how it went: `refused` by the host, or `over` when the machine was
   * switched, so the console from before shows a run that is over. A step that
   * did not wait for the change may have a new console by then and keeps it.
   */
  expectEnd(): { refused: () => void; over: () => Promise<void> } {
    const before = this.endExpected;
    const { lease } = this;
    this.endExpected = true;
    return {
      refused: () => {
        this.endExpected = before;
      },
      over: async () => {
        if (this.lease && this.lease !== lease) this.endExpected = false;
        else await this.drop();
      },
    };
  }

  private async drop() {
    const { lease } = this;
    this.lease = undefined;
    this.lostBecause = undefined;
    this.endExpected = false;
    await lease?.release();
  }

  /** Gives the console back at the end of the run. */
  async release() {
    this.isReleased = true;
    try {
      await this.drop();
    } finally {
      this.letViewersIn?.();
    }
  }

  private point(
    subject: string,
    events: VmConsolePointerEvent[],
    signal?: AbortSignal,
  ) {
    return this.input(subject, signal, (lease) =>
      lease.pointer(events, { pacingMs: pointerPacingMs, signal }),
    );
  }

  /** Work that changes the guest: when the console goes away during it, part of it may have arrived. */
  private async input<T>(
    subject: string,
    signal: AbortSignal | undefined,
    work: (lease: VmConsoleLease) => Promise<T>,
  ) {
    // QEMU takes input for a paused machine and throws it away.
    if (this.world.isPaused())
      throw new TargetOperationError(
        `${subject} failed: the virtual machine is paused.`,
        'failed',
      );
    return this.use(subject, signal, work, 'uncertain');
  }

  private async use<T>(
    subject: string,
    signal: AbortSignal | undefined,
    work: (lease: VmConsoleLease) => Promise<T>,
    outcomeWhenLost: 'failed' | 'uncertain' = 'failed',
  ): Promise<T> {
    signal?.throwIfAborted();
    const lease = await this.take(subject, signal);
    try {
      return await work(lease);
    } catch (error) {
      signal?.throwIfAborted();
      if (
        !(error instanceof VmConsoleAutomationError) ||
        error.code !== 'lease_ended'
      )
        throw consoleFailure(subject, error);
      const reason = await lease.ended;
      // This step tells it, so the next one does not have to.
      if (this.lease === undefined) this.lostBecause = undefined;
      const part =
        outcomeWhenLost === 'uncertain'
          ? ' Part of it may have been done.'
          : '';
      throw new TargetOperationError(
        `${subject} failed: ${consoleEndings[reason]}${part}`,
        outcomeWhenLost,
        { cause: error },
      );
    }
  }

  private async take(
    subject: string,
    signal?: AbortSignal,
  ): Promise<VmConsoleLease> {
    if (this.lostBecause) {
      const reason = consoleEndings[this.lostBecause];
      this.lostBecause = undefined;
      throw new TargetOperationError(
        `${subject} failed: ${reason} The workflow did not do this.`,
        'failed',
      );
    }
    if (this.lease) return this.lease;
    let lease: VmConsoleLease;
    try {
      lease = await this.world.consoles.acquire(this.world.ref, {
        resolution: workflowScreen,
        viewerInput: 'block',
        signal,
      });
    } catch (error) {
      signal?.throwIfAborted();
      throw consoleFailure(subject, error);
    }
    if (this.isReleased) {
      await lease.release();
      throw new TargetOperationError(
        `${subject} failed: the run is over.`,
        'failed',
      );
    }
    this.letViewersIn ??= this.world.blockViewers();
    this.lease = lease;
    void lease.ended.then((reason) => {
      if (this.lease !== lease) return;
      this.lease = undefined;
      if (reason === 'revoked') {
        // The next step is authorized before it takes the console again.
        this.letViewersIn?.();
        this.letViewersIn = undefined;
      } else if (this.endExpected) this.endExpected = false;
      else this.lostBecause = reason;
    });
    return lease;
  }
}
