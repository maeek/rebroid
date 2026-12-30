import type { JobFact, JobLineLevel } from '@rebroid/core/contracts/job-values';

export const JOB_LOG = Symbol('JOB_LOG');

export interface JobStart {
  /** The type of a maintenance action, or one of `jobKinds`. */
  kind: string;
  subject?: string;
  host?: { id: string; name: string };
  /** The maintenance task that started it. */
  taskName?: string;
  /** The account that started it, when a person did. */
  startedByUserId?: string;
}

/**
 * What the work says while it goes on. The words are Rebroid's own: an
 * administrator reads them, so nothing that an engine or a registry said goes
 * in as it is.
 */
export interface JobReporter {
  /** A warning or an error makes a job that ends well end as `partly`. */
  line(text: string, level?: JobLineLevel): void;
  progress(done: number, total: number | null): void;
  facts(facts: Partial<Record<JobFact, number>>): void;
}

export interface OpenJob extends JobReporter {
  readonly id: string;
  /** Only the first end counts. */
  succeed(): void;
  fail(error: string): void;
  cancel(): void;
}

/**
 * What administrators see of the work that goes on without a page. It never
 * throws and never holds up the work that it is told about.
 */
export interface JobLogPort {
  start(job: JobStart): OpenJob;
  /** Ends the job with the work. A failure is told in its public words and thrown on. */
  run<T>(job: JobStart, work: (job: JobReporter) => Promise<T>): Promise<T>;
}
