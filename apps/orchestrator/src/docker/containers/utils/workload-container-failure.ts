import { connectionNeverMade } from '../../../common/errors/connection-never-made';
import { WorkloadContainerError } from '../../contracts/docker-workload-containers.port';

/** A proxy in front of the engine says these when it lost the engine's answer. */
const lostAnswerStatuses = new Set([502, 504]);

export const dockerStatusOf = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'statusCode' in error &&
  typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;

export const engineRefusal = (error: unknown, status: number) =>
  new WorkloadContainerError(
    status === 404 ? 'not-found' : 'refused',
    { cause: error },
    status,
  );

/** What is known about a request that was sent once and failed. */
export const failureAfterSending = (error: unknown) => {
  if (connectionNeverMade(error))
    return new WorkloadContainerError('engine-away', { cause: error });
  const status = dockerStatusOf(error);
  if (status === undefined || lostAnswerStatuses.has(status))
    return new WorkloadContainerError('uncertain', { cause: error });
  return engineRefusal(error, status);
};
