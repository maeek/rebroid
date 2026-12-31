import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  remoteDesktopLimits,
  type RemoteDesktopKeyProblem,
} from '@rebroid/core/contracts/remote-desktop-values';
import { errorBody } from '../common/errors/error-body';

/** The same answer for one that belongs to somebody else. */
export const signInNotFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The saved sign-in does not exist.'),
  );

export const signInLimitReached = () =>
  new ConflictException(
    errorBody(
      'saved_sign_in_limit_reached',
      `An account can save ${remoteDesktopLimits.signIns} sign-ins.`,
    ),
  );

export const signInMissing = () =>
  new ConflictException(
    errorBody(
      'saved_sign_in_missing',
      'The account has no such saved sign-in.',
    ),
  );

export const signInKeyringUnavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'saved_sign_in_unavailable',
      'The encryption keyring is unavailable, so passwords and private keys cannot be stored.',
    ),
  );

const keyRefusals: Readonly<
  Record<RemoteDesktopKeyProblem, ReturnType<typeof errorBody>>
> = {
  passphrase: errorBody(
    'saved_sign_in_key_passphrase',
    'The passphrase does not open the private key.',
  ),
  key: errorBody(
    'saved_sign_in_key_invalid',
    'The file is no private key that Rebroid can use.',
  ),
  certificate: errorBody(
    'saved_sign_in_certificate_invalid',
    'The certificate is no OpenSSH user certificate of this private key.',
  ),
  'certificate-expired': errorBody(
    'saved_sign_in_certificate_expired',
    'The certificate has expired.',
  ),
};

export const signInKeyRefused = (problem: RemoteDesktopKeyProblem) =>
  new BadRequestException(keyRefusals[problem]);
