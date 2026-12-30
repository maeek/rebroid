import type { JobLogPort, JobStart, OpenJob } from '../contracts/job-log.port';

interface RecordedJob extends JobStart {
  lines: string[];
  facts: Record<string, number>;
  end: string | null;
}

/** A job log for tests, which remembers what it was told. */
export const jobLogRecorder = () => {
  const jobs: RecordedJob[] = [];
  const start = (from: JobStart): OpenJob => {
    const job: RecordedJob = { ...from, lines: [], facts: {}, end: null };
    jobs.push(job);
    const end = (how: string) => () => {
      job.end ??= how;
    };
    return {
      id: String(jobs.length),
      line: (text, level = 'info') => job.lines.push(`${level}: ${text}`),
      progress: () => undefined,
      facts: (facts) => {
        job.facts = { ...job.facts, ...facts };
      },
      succeed: end('succeeded'),
      cancel: end('cancelled'),
      fail: (error) => end(`failed: ${error}`)(),
    };
  };
  const log: JobLogPort = {
    start,
    run: async (from, work) => {
      const job = start(from);
      try {
        const result = await work(job);
        job.succeed();
        return result;
      } catch (error) {
        job.fail(error instanceof Error ? error.message : 'unknown');
        throw error;
      }
    },
  };
  return { log, jobs };
};
