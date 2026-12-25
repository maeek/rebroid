import {
  ConflictException,
  HttpException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { remoteDesktopLimits } from '@rebroid/core/contracts/remote-desktop-values';
import { errorBody } from '../../../common/errors/error-body';

export const connectionLimitReached = () =>
  new ConflictException(
    errorBody(
      'machine_connection_limit_reached',
      `A machine can have ${remoteDesktopLimits.perMachine} remote connections.`,
    ),
  );

export const connectionDuplicate = () =>
  new ConflictException(
    errorBody(
      'machine_connection_duplicate',
      'The console of the machine already offers RDP at the address its host finds.',
    ),
  );

export const connectionIdentityNotOffered = () =>
  new ConflictException(
    errorBody(
      'remote_identity_not_offered',
      'The machine has not offered this key or certificate in the last 10 minutes.',
    ),
  );

export const typedAddressUnavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'remote_desktop_unavailable',
      'This deployment has no stream relay, through which typed addresses are reached.',
    ),
  );

export const tooManyConnections = () =>
  new HttpException(
    errorBody(
      'rate_limited',
      'Too many remote connections were opened in the last 5 minutes.',
      { retryable: true },
    ),
    429,
  );
