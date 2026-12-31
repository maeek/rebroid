import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { jobLimits } from '@rebroid/core/contracts/job-values';
import { AddJobs1800000043000 } from '../database/migrations/1800000043000-add-jobs';
import { SerializedSqliteDataSource } from '../database/serialized-sqlite-data-source';
import { JobLogService } from './job-log.service';
import { JobRow } from './persistence/job.entity';
import { JobsRepository } from './persistence/jobs.repository';

const day = 86_400_000;

describe('The job log', () => {
  let db: SerializedSqliteDataSource;
  const publish = vi.fn();
  const open = () =>
    new JobLogService(
      { publish },
      new JobsRepository(db.getRepository(JobRow)),
    );

  beforeEach(async () => {
    publish.mockReset();
    db = await new SerializedSqliteDataSource({
      type: 'better-sqlite3',
      database: ':memory:',
      entities: [JobRow],
      migrations: [AddJobs1800000043000],
      migrationsRun: true,
    }).initialize();
  });
  afterEach(() => db.destroy());

  it('shows a job while it goes on and keeps it with its lines', async () => {
    const log = open();
    let finish!: () => void;
    const work = log.run(
      {
        kind: 'check_image_updates',
        host: { id: 'nas', name: 'NAS' },
        startedByUserId: 'ada',
      },
      async (job) => {
        job.progress(1, 2);
        job.line('web: up to date');
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        job.facts({ checked: 2, available: 0 });
        return 'answer';
      },
    );
    const { running, ended } = await log.list();
    expect(ended).toEqual([]);
    expect(running).toEqual([
      expect.objectContaining({
        state: 'running',
        hostName: 'NAS',
        startedByUserId: 'ada',
        done: 1,
        total: 2,
        latest: 'web: up to date',
        endedAt: null,
      }),
    ]);
    expect(running[0]).not.toHaveProperty('lines');
    finish();
    await expect(work).resolves.toBe('answer');
    const after = await log.list();
    expect(after.running).toEqual([]);
    expect(after.ended).toEqual([
      expect.objectContaining({
        id: running[0].id,
        state: 'succeeded',
        facts: { checked: 2, available: 0 },
      }),
    ]);
    await expect(log.read(running[0].id)).resolves.toMatchObject({
      lines: [{ level: 'info', text: 'web: up to date' }],
      linesLeftOut: 0,
    });
    await log.onModuleDestroy();
    expect(publish).toHaveBeenCalledWith('jobs', { ownerUserId: null });
  });

  it('tells a job that had trouble from one that failed, and hides what others said', async () => {
    const log = open();
    await log.run({ kind: 'a' }, async (job) =>
      job.line('could not be checked', 'warning'),
    );
    const secret = Object.assign(new Error('token=abc'), { statusCode: 500 });
    await expect(
      log.run({ kind: 'b' }, () => Promise.reject(secret)),
    ).rejects.toBe(secret);
    const { ended } = await log.list();
    expect(new Map(ended.map(({ kind, state }) => [kind, state]))).toEqual(
      new Map([
        ['a', 'partly'],
        ['b', 'failed'],
      ]),
    );
    expect(JSON.stringify(ended)).not.toContain('token');
  });

  it('counts only the first end and keeps the last lines', async () => {
    const log = open();
    const job = log.start({ kind: 'backup' });
    for (let line = 0; line < jobLimits.lines + 3; line += 1)
      job.line(`line ${line}`);
    job.cancel();
    job.succeed();
    job.line('too late');
    const read = await log.read(job.id);
    expect(read).toMatchObject({ state: 'cancelled', linesLeftOut: 3 });
    expect(read.lines).toHaveLength(jobLimits.lines);
    expect(read.lines[0].text).toBe('line 3');
  });

  it('ends what a restart interrupted, and nothing that runs since', async () => {
    const before = open();
    const { id } = before.start({ kind: 'backup' });
    await before.list();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const after = open();
    const newer = after.start({ kind: 'image_pull' });
    await after.list();
    await after.onModuleInit();
    await expect(after.read(id)).resolves.toMatchObject({
      state: 'failed',
      error: 'Rebroid stopped while it ran.',
    });
    newer.succeed();
    await expect(after.read(newer.id)).resolves.toMatchObject({
      state: 'succeeded',
    });
  });

  it('answers page by page and forgets what is old', async () => {
    const log = open();
    const rows = db.getRepository(JobRow);
    const row = (index: number, endedAt: number) => ({
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      kind: 'a',
      state: 'succeeded' as const,
      factsJson: '{}',
      linesJson: '[]',
      linesLeftOut: 0,
      startedAt: new Date(endedAt),
      endedAt: new Date(endedAt),
    });
    const now = Date.now();
    // Several ended at the same moment.
    const count = jobLimits.page + 5;
    await rows.insert(
      Array.from({ length: count }, (_, index) =>
        row(index, now - Math.floor(index / 10) * 1_000),
      ),
    );
    await rows.insert(row(999, now - (jobLimits.historyDays + 1) * day));
    const first = await log.list();
    expect(first.ended).toHaveLength(jobLimits.page);
    expect(first.hasMore).toBe(true);
    const second = await log.list(first.ended.at(-1)?.id);
    const ids = [...first.ended, ...second.ended].map(({ id }) => id);
    expect(new Set(ids).size).toBe(count + 1);
    expect(second.hasMore).toBe(false);

    log.start({ kind: 'b' }).succeed();
    await log.list();
    expect(await rows.count()).toBe(count + 1);
    await new JobsRepository(rows).forget(new Date(0), 3);
    expect(await rows.count()).toBe(3);
    expect((await log.list()).ended[0].kind).toBe('b');
  });

  it('says that a job is gone', async () => {
    await expect(
      open().read('00000000-0000-4000-8000-000000000000'),
    ).rejects.toThrow('no longer in the history');
  });
});
