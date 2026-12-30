import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  jobLimits,
  type JobFact,
  type JobLineLevel,
  type JobState,
} from '@rebroid/core/contracts/job-values';
import type {
  Job,
  JobDetails,
  JobLine,
  Jobs,
} from '@rebroid/core/contracts/jobs';
import { randomUUID } from 'node:crypto';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../browser-events/contracts/change-bus.port';
import { getErrorMessage } from '../common/error-message';
import { publicFailureMessage } from '../common/errors/public-failure-message';
import { RequestRejectedError } from '../common/errors/request-rejected.error';
import type {
  JobLogPort,
  JobReporter,
  JobStart,
  OpenJob,
} from './contracts/job-log.port';
import type { JobRow } from './persistence/job.entity';
import { JobsRepository } from './persistence/jobs.repository';

const dayMs = 86_400_000;
/** Browsers read again at most this often while jobs go on. */
const tellEveryMs = 1_000;

interface RunningJob extends Job {
  lines: JobLine[];
  linesLeftOut: number;
  hadTrouble: boolean;
}

const ofRow = (row: JobRow): Job => ({
  id: row.id,
  kind: row.kind,
  state: row.state,
  subject: row.subject,
  hostId: row.hostId,
  hostName: row.hostName,
  taskName: row.taskName,
  startedByUserId: row.startedByUserId,
  done: row.done,
  total: row.total,
  latest: row.latest,
  facts: JSON.parse(row.factsJson) as Job['facts'],
  error: row.error,
  startedAt: row.startedAt.toISOString(),
  endedAt: row.endedAt?.toISOString() ?? null,
});

/** Without what only the details of a job show. */
const answerOf = ({
  id,
  kind,
  state,
  subject,
  hostId,
  hostName,
  taskName,
  startedByUserId,
  done,
  total,
  latest,
  facts,
  error,
  startedAt,
  endedAt,
}: Job): Job => ({
  id,
  kind,
  state,
  subject,
  hostId,
  hostName,
  taskName,
  startedByUserId,
  done,
  total,
  latest,
  facts,
  error,
  startedAt,
  endedAt,
});

const toRow = (job: RunningJob): JobRow => ({
  id: job.id,
  kind: job.kind,
  state: job.state,
  subject: job.subject,
  hostId: job.hostId,
  hostName: job.hostName,
  taskName: job.taskName,
  startedByUserId: job.startedByUserId,
  done: job.done,
  total: job.total,
  latest: job.latest,
  error: job.error,
  factsJson: JSON.stringify(job.facts),
  linesJson: JSON.stringify(job.lines),
  linesLeftOut: job.linesLeftOut,
  startedAt: new Date(job.startedAt),
  endedAt: job.endedAt === null ? null : new Date(job.endedAt),
});

/**
 * Keeps what goes on in memory and writes a job down twice, when it starts and
 * when it ends, so that a busy job costs the database nothing.
 */
@Injectable()
export class JobLogService
  implements JobLogPort, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(JobLogService.name);
  private readonly running = new Map<string, RunningJob>();
  private readonly createdAt = new Date();
  private writes: Promise<void> = Promise.resolve();
  private telling: NodeJS.Timeout | undefined;

  constructor(
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
    private readonly jobs: JobsRepository,
  ) {}

  async onModuleInit() {
    await this.jobs.endOpen(
      'Rebroid stopped while it ran.',
      this.createdAt,
      new Date(),
    );
  }

  async onModuleDestroy() {
    clearTimeout(this.telling);
    await this.writes;
  }

  start(start: JobStart): OpenJob {
    const job: RunningJob = {
      id: randomUUID(),
      kind: start.kind,
      state: 'running',
      subject: start.subject ?? null,
      hostId: start.host?.id ?? null,
      hostName: start.host?.name ?? null,
      taskName: start.taskName ?? null,
      startedByUserId: start.startedByUserId ?? null,
      done: null,
      total: null,
      latest: null,
      facts: {},
      error: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
      lines: [],
      linesLeftOut: 0,
      hadTrouble: false,
    };
    this.running.set(job.id, job);
    const row = toRow(job);
    this.write(() => this.jobs.insert(row));
    this.tellSoon();
    return {
      id: job.id,
      line: (text, level) => this.addLine(job, text, level),
      progress: (done, total) => {
        job.done = done;
        job.total = total;
        this.tellSoon();
      },
      facts: (facts: Partial<Record<JobFact, number>>) => {
        job.facts = { ...job.facts, ...facts };
        this.tellSoon();
      },
      succeed: () => this.end(job, job.hadTrouble ? 'partly' : 'succeeded'),
      fail: (error) => this.end(job, 'failed', error),
      cancel: () => this.end(job, 'cancelled'),
    };
  }

  async run<T>(
    start: JobStart,
    work: (job: JobReporter) => Promise<T>,
  ): Promise<T> {
    const job = this.start(start);
    try {
      const result = await work(job);
      job.succeed();
      return result;
    } catch (error) {
      job.fail(publicFailureMessage(error));
      throw error;
    }
  }

  async list(before?: string): Promise<Jobs> {
    // A job that ends while the others are read is still written down.
    await this.writes;
    const ended = await this.jobs.ended(jobLimits.page + 1, before);
    return {
      running: [...this.running.values()].map(answerOf).reverse(),
      ended: ended.slice(0, jobLimits.page).map(ofRow),
      hasMore: ended.length > jobLimits.page,
    };
  }

  async read(id: string): Promise<JobDetails> {
    const running = this.running.get(id);
    if (running)
      return {
        ...answerOf(running),
        lines: [...running.lines],
        linesLeftOut: running.linesLeftOut,
      };
    await this.writes;
    const row = await this.jobs.find(id);
    if (!row)
      throw new RequestRejectedError(
        'not_found',
        'This job is no longer in the history.',
      );
    return {
      ...ofRow(row),
      lines: JSON.parse(row.linesJson) as JobLine[],
      linesLeftOut: row.linesLeftOut,
    };
  }

  private addLine(job: RunningJob, text: string, level: JobLineLevel = 'info') {
    const line = text.trim().slice(0, jobLimits.lineLength);
    if (!line || job.endedAt !== null) return;
    job.lines.push({ at: new Date().toISOString(), level, text: line });
    if (job.lines.length > jobLimits.lines) {
      job.lines.shift();
      job.linesLeftOut += 1;
    }
    job.latest = line;
    if (level === 'warning' || level === 'error') job.hadTrouble = true;
    this.tellSoon();
  }

  private end(job: RunningJob, state: JobState, error: string | null = null) {
    if (job.endedAt !== null) return;
    job.state = state;
    job.error = error;
    job.endedAt = new Date().toISOString();
    this.running.delete(job.id);
    const row = toRow(job);
    this.write(async () => {
      await this.jobs.update(row);
      await this.jobs.forget(
        new Date(Date.now() - jobLimits.historyDays * dayMs),
        jobLimits.history,
      );
    });
    // After the write, so that a browser that reads at once finds its end.
    void this.writes.then(() => this.tell());
  }

  /** In order, so that a job is never written after its end. */
  private write(work: () => Promise<void>) {
    this.writes = this.writes.then(work).catch((error: unknown) => {
      this.logger.warn(
        `Could not write down a job: ${getErrorMessage(error, 'unknown error')}`,
      );
    });
  }

  private tellSoon() {
    this.telling ??= setTimeout(() => this.tell(), tellEveryMs).unref();
  }

  private tell() {
    clearTimeout(this.telling);
    this.telling = undefined;
    this.changes.publish('jobs', { ownerUserId: null });
  }
}
