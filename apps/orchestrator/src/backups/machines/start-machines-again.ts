import { HttpException, type Logger } from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';

/**
 * Starts again what `after` stopped, each within the limits of its owner, and
 * returns those it could not start, with why.
 */
export async function startMachinesAgain<
  Machine extends { id: string; name: string },
>(
  stopped: ReadonlyArray<Machine>,
  start: (machine: Machine) => Promise<void>,
  after: 'a backup' | 'an abandoned restore',
  logger: Pick<Logger, 'warn'>,
): Promise<Array<{ machine: Machine; message: string }>> {
  const notRestarted: Array<{ machine: Machine; message: string }> = [];
  for (const machine of stopped) {
    try {
      await start(machine);
    } catch (error) {
      logger.warn(
        `Could not start ${machine.id} again after ${after}: ${getErrorMessage(error)}`,
      );
      notRestarted.push({
        machine,
        // Only refusals meant for people; raw runtime failures stay in the log.
        message:
          error instanceof HttpException
            ? getErrorMessage(error)
            : 'It could not be started. Check the orchestrator log for details.',
      });
    }
  }
  return notRestarted;
}
