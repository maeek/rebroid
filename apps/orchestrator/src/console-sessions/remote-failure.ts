import type { RemoteDesktopProblem } from '@rebroid/core/contracts/remote-desktop-values';
import type { ConsoleCloseReason } from './console-close-reasons';
import { ConsoleFailure } from './console-failure';

/** What the stream relay says when it does not connect to a computer. */
interface RelayRefusal {
  code: string;
  problem?: RemoteDesktopProblem;
}

export const reasonOfProblem = (
  problem: RemoteDesktopProblem,
): ConsoleCloseReason => `remote_${problem}`;

/** The reason that a session ends with when the relay does not connect, or null when nothing is known about the computer. */
export const remoteFailureOf = ({
  code,
  problem,
}: RelayRefusal): ConsoleFailure | null => {
  if (code === 'busy') return new ConsoleFailure('limit');
  if (problem) return new ConsoleFailure(reasonOfProblem(problem));
  return code === 'target_refused'
    ? new ConsoleFailure('remote_target_not_allowed')
    : null;
};
