import { describe, it, expect, vi } from 'vitest';
import { shortenTimers } from '../../../../../test/shorten-timers';
import type { AutomationOcrResult } from '../vision/automation-ocr.port';
import { ScreenTextAutomationCommandsService } from './screen-text-automation-commands.service';

const line = {
  id: '1',
  text: 'Next step',
  confidence: 0.9,
  bounds: { left: 0.4, top: 0.4, width: 0.2, height: 0.1 },
  center: { x: 0.5, y: 0.45 },
  source: 'ocr',
} as never;
const seen: AutomationOcrResult = { status: 'available', detections: [line] };
const nothing: AutomationOcrResult = { status: 'available', detections: [] };

const open = (...results: AutomationOcrResult[]) => {
  const recognize = vi.fn(async (_picture: unknown, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    return { result: results.length > 1 ? results.shift()! : results[0] };
  });
  const screen = { capture: vi.fn(async () => ({}) as never) };
  const pointer = {
    size: vi.fn(async () => ({ width: 1001, height: 501 })),
    tap: vi.fn(async () => undefined),
  };
  const commands = new ScreenTextAutomationCommandsService({
    recognize,
  } as never).list();
  const run = (
    uses: string,
    input: Record<string, unknown>,
    abortSignal?: AbortSignal,
  ) => {
    const command = commands.find((one) => one.uses === uses)!;
    return command.execute(
      command.schema.parse(input) as never,
      { screen, pointer, abortSignal } as never,
    );
  };
  return { recognize, screen, pointer, run };
};

describe('screen text commands', () => {
  it('needs no AI model', () => {
    const commands = new ScreenTextAutomationCommandsService(
      {} as never,
    ).list();
    expect(commands.map(({ uses, needs }) => [uses, needs])).toEqual([
      ['screen.findText', ['screen']],
      ['screen.readText', ['screen']],
      ['screen.waitForText', ['screen']],
      ['screen.tapText', ['screen', 'pointer']],
    ]);
  });

  it('declares everything that reading all text answers', async () => {
    const { data } = await open(seen).run('screen.readText', {});
    const { outputs } = new ScreenTextAutomationCommandsService({} as never)
      .list()
      .find(({ uses }) => uses === 'screen.readText')!;
    expect(outputs!.map(({ key }) => key)).toEqual(Object.keys(data!));
  });

  it('says where a text is, and looks only once', async () => {
    const world = open(seen);
    await expect(
      world.run('screen.findText', { text: 'next step' }),
    ).resolves.toMatchObject({ data: { x: 0.5, y: 0.45, matches: 1 } });

    const empty = open(nothing);
    await expect(
      empty.run('screen.findText', { text: 'next step' }),
    ).resolves.toMatchObject({ outcome: 'not_found', data: { matches: 0 } });
    expect(empty.screen.capture).toHaveBeenCalledTimes(1);
  });

  it('reads every line with its place, and says when there is none', async () => {
    await expect(open(seen).run('screen.readText', {})).resolves.toMatchObject({
      data: {
        text: 'Next step',
        lineCount: 1,
        lines: [{ text: 'Next step', x: 0.5, y: 0.45 }],
      },
    });
    await expect(
      open(nothing).run('screen.readText', {}),
    ).resolves.toMatchObject({ data: { text: '', lineCount: 0 } });
  });

  it('clicks the text once it is there', async () => {
    const world = open(nothing, seen);
    await world.run('screen.tapText', { text: 'Next step', intervalMs: 500 });
    expect(world.screen.capture).toHaveBeenCalledTimes(2);
    expect(world.pointer.tap).toHaveBeenCalledTimes(1);
    expect(world.pointer.tap).toHaveBeenCalledWith(500, 225, undefined);
  });

  it('times out without a click', async () => {
    shortenTimers(1_000, 50);
    const world = open(nothing);
    await expect(
      world.run('screen.tapText', { text: 'Next', timeoutMs: 1_000 }),
    ).rejects.toMatchObject({ timedOut: true, outcome: 'not_found' });
    expect(world.pointer.tap).not.toHaveBeenCalled();
  });

  it('is not a timeout when the run is canceled', async () => {
    const world = open(nothing);
    const canceled = new AbortController();
    const pending = world.run(
      'screen.waitForText',
      { text: 'Next' },
      canceled.signal,
    );
    canceled.abort(new Error('canceled'));
    await expect(pending).rejects.toThrow('canceled');
  });

  it.each([
    ['disabled', 'unsupported'],
    ['failed', 'failed'],
  ] as const)(
    'does not keep looking when text recognition is %s',
    async (status, outcome) => {
      const world = open({ status, detections: [] });
      await expect(
        world.run('screen.waitForText', { text: 'Next' }),
      ).rejects.toMatchObject({ outcome });
      expect(world.recognize).toHaveBeenCalledTimes(1);
    },
  );
});
