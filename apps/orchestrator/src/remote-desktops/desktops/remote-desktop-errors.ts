import {
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type RemoteDesktopHostState,
  remoteDesktopLimits,
} from '@rebroid/core/contracts/remote-desktop-values';
import { errorBody } from '../../common/errors/error-body';

/** The same answer for one that belongs to somebody else. */
export const remoteDesktopNotFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The remote desktop does not exist.'),
  );

export const remoteDesktopLimitReached = () =>
  new ConflictException(
    errorBody(
      'remote_desktop_limit_reached',
      `An account can save ${remoteDesktopLimits.perAccount} remote desktops.`,
    ),
  );

export const remoteIdentityNotOffered = () =>
  new ConflictException(
    errorBody(
      'remote_identity_not_offered',
      'The computer has not offered this key or certificate in the last 10 minutes.',
    ),
  );

export const remoteDesktopUnavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'remote_desktop_unavailable',
      'This deployment has no stream relay, through which remote desktops are reached.',
    ),
  );

const hostProblems: Readonly<
  Record<Exclude<RemoteDesktopHostState, 'not-allowed' | 'ready'>, string>
> = {
  away: 'The agent that this remote desktop connects through is not connected.',
  off: 'Remote desktops cannot connect through this agent.',
  outdated:
    'The agent that this remote desktop connects through is too old. Update it.',
};

/** Another host is never tried: the same address is another computer there. */
export const remoteDesktopHostUnavailable = (
  state: keyof typeof hostProblems,
) =>
  new ServiceUnavailableException(
    errorBody('remote_desktop_agent_unavailable', hostProblems[state]),
  );

export const tooManyAttempts = () =>
  new HttpException(
    errorBody(
      'rate_limited',
      'Too many connections to remote desktops were opened or failed in the last 5 minutes.',
      { retryable: true },
    ),
    429,
  );
