import type { DockerCleanUpWatcher } from '../../../docker/contracts/docker-platform-prune.port';
import type { JobReporter } from '../../../job-log/contracts/job-log.port';

const shortId = (id: string) => id.replace(/^sha256:/, '').slice(0, 12);

export const warningsOf = (
  job: JobReporter,
): Required<Pick<DockerCleanUpWatcher, 'warning'>> => ({
  warning: (text) => job.line(text, 'warning'),
});

/** Tells a job about each thing that a clean-up came to. */
export const cleanUpReport = (
  job: JobReporter,
  total: number | null = null,
): Required<Pick<DockerCleanUpWatcher, 'item' | 'warning'>> => {
  let removed = 0;
  let kept = 0;
  job.facts({ removed, kept });
  return {
    ...warningsOf(job),
    item: ({ kind, id, name, keptBecause }) => {
      const what = `${kind} ${name ?? shortId(id)}`;
      if (keptBecause === null) {
        removed += 1;
        job.line(`Removed ${what}`, 'success');
      } else {
        kept += 1;
        job.line(`Kept ${what}: ${keptBecause}`, 'warning');
      }
      job.facts({ removed, kept });
      if (total !== null) job.progress(removed + kept, total);
    },
  };
};

export const reportBuildCache = (job: JobReporter, bytes: number | null) => {
  if (bytes)
    job.line(
      `Freed ${(bytes / 1024 ** 2).toFixed(1)} MiB of build cache`,
      'success',
    );
};
