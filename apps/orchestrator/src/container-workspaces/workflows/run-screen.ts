import type { KeyCombination } from '@rebroid/core/automation/key-combination';
import {
  type WorkspaceInput,
  workspaceInputTextLength,
} from '@rebroid/core/contracts/workspace-input';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  StreamRelayError,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import type {
  DesktopInputPort,
  PointerPort,
  ScreenPicture,
  ScreenPort,
  TextPort,
} from '../../workflow-targets/contracts/screen-ports';
import type { ScreenHold } from '../streams/workspace-screen-holds';
import type { LiveWorkspace } from '../streams/workspace-stream-targets';
import { pngSizeOf } from '../streams/png-size';

/** Between the points of a drag. Each is a request of its own. */
const dragPacingMs = 50;
const releaseTimeoutMs = 5_000;
const never = new AbortController().signal;

/** Keys that show a switcher or a menu for as long as they are held. */
const switchingModifiers = ['AltLeft', 'MetaLeft'];

interface RunScreenWorld {
  relay: Pick<
    StreamRelayPort,
    'screenshotOfWorkspace' | 'sendInputToWorkspace'
  >;
  /** The workspace as it runs now, or null. Fails when the account no longer has it. */
  findLive: () => Promise<LiveWorkspace | null>;
  /** Keeps people from using the screen of this run of the workspace. */
  hold: (live: LiveWorkspace, signal: AbortSignal) => Promise<ScreenHold>;
}

/** The text in parts of at most the length of one input, with no character cut in two. */
const partsOf = (text: string) => {
  const parts: string[] = [];
  let part = '';
  for (const character of text.replaceAll('\r\n', '\n')) {
    if (part.length + character.length > workspaceInputTextLength) {
      parts.push(part);
      part = '';
    }
    part += character;
  }
  if (part) parts.push(part);
  return parts;
};

const pictureFailures: Partial<Record<StreamRelayError['code'], string>> = {
  not_found: 'the container shows no screen yet.',
  not_installed: 'the stream relay is not installed.',
  unavailable: 'the stream relay does not answer.',
  busy: 'the stream relay is busy.',
  timeout: 'the container did not answer in time.',
};

/** Why an input certainly did not happen. Everything else is unknown. */
const inputRefusals: Partial<Record<StreamRelayError['code'], string>> = {
  not_installed: 'the stream relay is not installed.',
  busy: 'the container is busy with other input.',
  target_refused: 'the container could not be reached.',
  target_unreachable: 'the container could not be reached.',
};

const tooOld = (subject: string, options?: ErrorOptions) =>
  new TargetOperationError(
    `${subject} failed: the container takes no input from workflows. Stop it and start it again.`,
    'unsupported',
    options,
  );

const inputFailure = (subject: string, error: unknown) => {
  if (!(error instanceof StreamRelayError)) return error;
  if (error.code === 'not_found') return tooOld(subject, { cause: error });
  const refusal = inputRefusals[error.code];
  return refusal
    ? new TargetOperationError(`${subject} failed: ${refusal}`, 'failed', {
        cause: error,
      })
    : new TargetOperationError(
        `${subject} was not confirmed by the container. It may have been done.`,
        'uncertain',
        { cause: error },
      );
};

/**
 * The screen of a container workspace as one run uses it. It is taken at the
 * first step that needs it, and from then on people can only watch. A workspace
 * that the run itself started again is taken again.
 */
export class RunScreen {
  private held?: { containerId: string; hold: ScreenHold };
  /** The run of the workspace that the last step saw. */
  private seen = 'no-screen';
  private isReleased = false;

  constructor(private readonly world: RunScreenWorld) {}

  readonly screen: ScreenPort = {
    capture: async (signal) => {
      const png = await this.picture('The screenshot', signal);
      return {
        mimeType: 'image/png',
        dataUrl: `data:image/png;base64,${png.toString('base64')}`,
        capturedAt: new Date().toISOString(),
      } satisfies ScreenPicture;
    },
    identity: () => this.seen,
  };

  readonly pointer: PointerPort = {
    // A program in the container can change it at any time.
    size: async (signal) => {
      const size = pngSizeOf(
        await this.picture('Reading the size of the screen', signal),
      );
      if (size) return size;
      throw new TargetOperationError(
        'Reading the size of the screen failed: the container sent no picture.',
        'failed',
      );
    },
    tap: (x, y, signal) =>
      this.input('The tap', signal, [
        { kind: 'click', x, y, button: 'left', clicks: 1 },
      ]),
    swipe: (input, signal) => this.drag(input, signal),
  };

  readonly text: TextPort = {
    type: (text, signal) =>
      this.input(
        'Typing the text',
        signal,
        partsOf(text).map((part) => ({ kind: 'type', text: part })),
      ),
  };

  readonly desktopInput: DesktopInputPort = {
    click: ({ x, y, button, clicks }, signal) =>
      this.input(
        'The click',
        signal,
        button === 'left'
          ? [{ kind: 'click', x, y, button, clicks }]
          : Array.from({ length: clicks }, () => ({
              kind: 'click',
              x,
              y,
              button,
              clicks: 1,
            })),
      ),
    scroll: (input, signal) =>
      this.input('Scrolling', signal, [{ kind: 'scroll', ...input }]),
    press: (combination, times, signal) =>
      this.press(combination, times, signal),
  };

  /** Lets people use the screen again, at the end of the run. */
  async release() {
    this.isReleased = true;
    await this.drop();
  }

  private async drop() {
    const { held } = this;
    this.held = undefined;
    await held?.hold.release();
  }

  private async press(
    { modifiers, key }: KeyCombination,
    times: number,
    signal?: AbortSignal,
  ) {
    // The workspace lets go of every key after each press, so two of Alt+Tab
    // would lead back to the first window.
    if (
      times > 1 &&
      modifiers.some((modifier) => switchingModifiers.includes(modifier))
    )
      throw new TargetOperationError(
        'A container cannot hold Alt or Win while another key is pressed several times.',
        'unsupported',
      );
    await this.input(
      'Pressing the keys',
      signal,
      Array.from({ length: times }, () => ({ kind: 'press', modifiers, key })),
    );
  }

  private async drag(
    { x1, y1, x2, y2, durationMs }: Parameters<PointerPort['swipe']>[0],
    signal = never,
  ) {
    const subject = 'The swipe';
    const live = await this.take(subject, signal);
    const send = (input: WorkspaceInput, during = signal) =>
      this.send(subject, live, input, during);
    const steps = Math.max(2, Math.round(durationMs / dragPacingMs));
    const between = (from: number, to: number, step: number) =>
      Math.round(from + ((to - from) * step) / steps);
    await send({ kind: 'move', x: x1, y: y1 });
    try {
      await send({ kind: 'hold' });
      for (let step = 1; step <= steps; step += 1) {
        await sleep(dragPacingMs, undefined, { signal });
        await send({
          kind: 'move',
          x: between(x1, x2, step),
          y: between(y1, y2, step),
        });
      }
    } catch (error) {
      // Whatever went wrong, the button must not stay down.
      await send(
        { kind: 'release' },
        AbortSignal.timeout(releaseTimeoutMs),
      ).catch(() => undefined);
      throw error;
    }
    await send({ kind: 'release' });
  }

  private async picture(subject: string, signal = never) {
    const { target } = await this.take(subject, signal);
    try {
      return await this.world.relay.screenshotOfWorkspace(target, signal);
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof StreamRelayError)) throw error;
      throw new TargetOperationError(
        `${subject} failed: ${pictureFailures[error.code] ?? 'the container did not show its screen.'}`,
        'failed',
        { cause: error },
      );
    }
  }

  /** Does the inputs one after the other. Once one was done, a later failure leaves a part of the step. */
  private async input(
    subject: string,
    signal: AbortSignal = never,
    inputs: WorkspaceInput[],
  ) {
    const live = await this.take(subject, signal);
    let done = 0;
    for (const input of inputs) {
      try {
        await this.send(subject, live, input, signal);
      } catch (error) {
        if (done === 0 || !(error instanceof TargetOperationError)) throw error;
        throw new TargetOperationError(
          `${error.message} Part of it was done before.`,
          'uncertain',
          { cause: error },
        );
      }
      done += 1;
    }
  }

  private async send(
    subject: string,
    { target, inputToken }: LiveWorkspace,
    input: WorkspaceInput,
    signal: AbortSignal,
  ) {
    if (!inputToken) throw tooOld(subject);
    try {
      await this.world.relay.sendInputToWorkspace(
        target.address,
        inputToken,
        input,
        signal,
      );
    } catch (error) {
      signal.throwIfAborted();
      throw inputFailure(subject, error);
    }
  }

  /** The workspace as it runs now, held for this run. */
  private async take(
    subject: string,
    signal: AbortSignal,
  ): Promise<LiveWorkspace> {
    signal.throwIfAborted();
    const live = await this.world.findLive();
    signal.throwIfAborted();
    if (!live)
      throw new TargetOperationError(
        `${subject} failed: the container is not running.`,
        'failed',
      );
    const { containerId, startedAt } = live.run;
    this.seen = `${containerId}|${startedAt}`;
    if (this.held?.containerId === containerId && !this.held.hold.isOver())
      return live;
    await this.drop();
    const hold = await this.world.hold(live, signal).catch((error: unknown) => {
      signal.throwIfAborted();
      if (!(error instanceof StreamRelayError)) throw error;
      throw new TargetOperationError(
        `${subject} failed: ${inputRefusals[error.code] ?? 'the container did not answer.'}`,
        'failed',
        { cause: error },
      );
    });
    if (this.isReleased) {
      await hold.release();
      throw new TargetOperationError(
        `${subject} failed: the run is over.`,
        'failed',
      );
    }
    this.held = { containerId, hold };
    return live;
  }
}
