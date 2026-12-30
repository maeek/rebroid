import type { JobReporter } from '../../job-log/contracts/job-log.port';
import type { RegistryCheck, SettledQuestion } from './image-registry.service';
import { questionStateOf } from './image-update-state';

const failureOf = (problem: string | null | undefined) => {
  switch (problem) {
    case 'not-found':
      return 'the registry does not have it, or needs a sign-in';
    case 'timeout':
      return 'the registry did not answer in time';
    case 'unavailable':
    case 'connection-lost':
      return 'the container engine is out of reach';
    default:
      return 'the registry refused or could not be reached';
  }
};

export const reportCheck = (
  job: JobReporter,
  { checked, failed, available }: RegistryCheck & { available: number },
) => job.facts({ checked, available, failed });

/** Tells a job once about each name that a registry was asked about, also when a check goes on with the rest. */
export const reportSettled = (job: JobReporter) => {
  const told = new Set<string>();
  return ({
    question,
    record,
    outcome,
    done,
    total,
  }: SettledQuestion): void => {
    const { reference } = question;
    job.progress(done, total);
    if (outcome === 'notReached' || told.has(reference)) return;
    told.add(reference);
    if (outcome === 'failed') {
      job.line(
        `${reference}: could not be checked, ${failureOf(record?.problem)}`,
        'warning',
      );
      return;
    }
    const isNewer = questionStateOf(question, record).update === 'available';
    job.line(
      `${reference}: ${isNewer ? 'update available' : 'up to date'}`,
      isNewer ? 'success' : 'info',
    );
  };
};
