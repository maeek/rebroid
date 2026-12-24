import { EngineError, mayHaveRun } from '@rebroid/engine-adapter/contracts';
import { engineRejection } from '../../docker/contracts/docker-hosts.port';

const lostAnswer =
  'The host did not answer, so the change may have been made. Refresh to see the current state.';

const rejectionOf = (error: unknown) =>
  error instanceof EngineError ? engineRejection(error) : error;

/** Waits for what a remote host was asked to read. */
export const remoteRead = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error) {
    throw rejectionOf(error);
  }
};

/** Waits for a change on a remote host, which is sent once whatever comes back. */
export const remoteChange = async <T>(answer: Promise<T>): Promise<T> => {
  try {
    return await answer;
  } catch (error) {
    if (!mayHaveRun(error)) throw rejectionOf(error);
    throw engineRejection(
      new EngineError('connection-lost', lostAnswer, { cause: error }),
    );
  }
};
