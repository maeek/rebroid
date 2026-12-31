import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import sharp from 'sharp';
import { AutomationRunDetailsService } from './automation-run-details.service';

const open = (cancel: () => Promise<unknown>) => {
  const stored = { id: 'run', status: 'running' };
  const details = new AutomationRunDetailsService(
    { findByOwnerAndId: async () => stored } as never,
    { cancel } as never,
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

  it('answers with the ended run', async () => {
    const { details, stored } = open(async () => {
      stored.status = 'canceled';
      return stored;
    });
    await expect(details.cancelRun('owner', 'run')).resolves.toMatchObject({
      status: 'canceled',
    });
    expect(vi.getTimerCount()).toBe(0);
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

  it('refuses a run that is not there', async () => {
    const { details } = open(async () => {
      throw new NotFoundException();
    });
    await expect(details.cancelRun('owner', 'run')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('the picture of a run', () => {
  const dataUrl = async (width: number, height: number) => {
    const png = await sharp({
      create: { width, height, channels: 3, background: 'navy' },
    })
      .png()
      .toBuffer();
    return `data:image/png;base64,${png.toString('base64')}`;
  };
  const read = (stepResults: unknown[]) =>
    new AutomationRunDetailsService(
      { findByOwnerAndId: async () => ({ stepResults }) } as never,
      {} as never,
      {} as never,
      { run: (run: unknown) => run } as never,
      {} as never,
    ).getRunPicture('owner', 'run');

  it('is the newest one, made small', async () => {
    const { picture } = await read([
      { stepId: 'first', output: { dataUrl: await dataUrl(10, 10) } },
      { stepId: 'second', output: { dataUrl: await dataUrl(1080, 2400) } },
      { stepId: 'third', output: { summary: 'Tapped.' } },
      { stepId: 'fourth', output: null },
    ]);
    expect(picture).toMatchObject({
      stepId: 'second',
      mimeType: 'image/jpeg',
    });
    await expect(
      sharp(Buffer.from(picture!.data, 'base64')).metadata(),
    ).resolves.toMatchObject({ width: 576, height: 1280 });
  });

  it('is none when the history did not keep it', async () => {
    await expect(
      read([
        { stepId: 'big', output: { dataUrl: '[image omitted; too large]' } },
      ]),
    ).resolves.toEqual({ picture: null });
  });
});
