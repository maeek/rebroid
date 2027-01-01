import sharp from 'sharp';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AutomationRunDetailsService } from './automation-run-details.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

const open = (cancel: () => Promise<unknown>, isCleaningUp = false) => {
  const stored = { id: 'run', status: 'running', completedAt: null };
  const details = new AutomationRunDetailsService(
    {
      findByOwnerAndId: async () => stored,
      listChildren: async () => [],
    } as never,
    { cancel, isCleaningUp: () => isCleaningUp } as never,
    {} as never,
    { run: (run: unknown) => run } as never,
    {} as never,
  );
  return { details, stored };
};

describe('canceling a run', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('answers before web gives up while the run waits for its machine', async () => {
    let fail = (_error: Error) => undefined as void;
    const { details } = open(
      () => new Promise((_, reject) => (fail = reject as never)),
    );
    const answer = details.cancelRun('owner', 'run');
    await vi.advanceTimersByTimeAsync(20_000);
    await expect(answer).resolves.toMatchObject({ status: 'running' });
    // Nobody waits for it any more, so it must not end the process.
    fail(new Error('database is locked'));
    await vi.advanceTimersByTimeAsync(0);
  });

  it('answers soon while the run does its last steps, so that somebody can stop those too', async () => {
    const { details } = open(() => new Promise(() => undefined), true);
    const answer = details.cancelRun('owner', 'run');
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(answer).resolves.toMatchObject({ cleaningUp: true });
  });
});

describe('the picture of a run', () => {
  const read = (stepResults: unknown[], maxSide?: number) =>
    new AutomationRunDetailsService(
      { findByOwnerAndId: async () => ({ stepResults }) } as never,
      {} as never,
      {} as never,
      { run: (run: unknown) => run } as never,
      {} as never,
    ).getRunPicture('owner', 'run', maxSide);

  it('is none when the history did not keep it', async () => {
    await expect(
      read([
        { stepId: 'big', output: { dataUrl: '[image omitted; too large]' } },
      ]),
    ).resolves.toEqual({ picture: null });
  });

  it('is no larger than asked on its longer side, and never made larger', async () => {
    const png = await sharp({
      create: { width: 600, height: 1_300, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
    const heightAt = async (maxSide?: number) => {
      const { picture } = await read(
        [{ stepId: 'look', output: { dataUrl } }],
        maxSide,
      );
      return (await sharp(Buffer.from(picture!.data, 'base64')).metadata())
        .height;
    };
    expect(await heightAt()).toBe(1_280);
    expect(await heightAt(960)).toBe(960);
    expect(await heightAt(9_999)).toBe(1_300);
  });
});

it('names the run that started a run, and those that it started', async () => {
  const run = (id: string, fields: object) => ({
    id,
    status: 'success',
    targetKind: 'none',
    completedAt: new Date(),
    ...fields,
  });
  const details = new AutomationRunDetailsService(
    {
      findByOwnerAndId: async () =>
        run('middle', { parentRunId: 'top', parentStepId: 'all' }),
      findMetadataByOwnerAndId: async () =>
        run('top', { automationId: 'nightly' }),
      listChildren: async () => [
        {
          run: run('inner', { parentRunId: 'middle', parentStepId: 'call' }),
          automationName: 'Update',
        },
      ],
    } as never,
    { isCleaningUp: () => false } as never,
    {} as never,
    new AutomationsDtoMapper({} as never),
    {} as never,
  );
  await expect(details.getRun('owner', 'middle')).resolves.toMatchObject({
    parent: { runId: 'top', stepId: 'all', automationId: 'nightly' },
    children: [
      {
        id: 'inner',
        stepId: 'call',
        status: 'success',
        automationName: 'Update',
      },
    ],
  });
});
