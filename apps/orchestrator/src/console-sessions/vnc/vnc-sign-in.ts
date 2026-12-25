import {
  readExact,
  RfbAuthenticationError,
  RfbUnsupportedSecurityError,
  upstreamSecurityHandshake,
} from '@rebroid/rfb';
import type { Duplex } from 'node:stream';
import { ConsoleFailure } from '../console-failure';
import type { SignInExchange } from '../sign-in-exchange';

/** The password from the browser. Fails as soon as the server stops waiting for it. */
const passwordWhileOpen = async (
  stream: Duplex,
  exchange: SignInExchange,
): Promise<string> => {
  const waiting = new AbortController();
  // The server has nothing to say before it gets its answer, so this only settles when it ends or breaks the protocol.
  const ended = readExact(
    stream,
    1,
    AbortSignal.any([exchange.signal, waiting.signal]),
  ).then((): never => {
    throw new ConsoleFailure('upstream_failed');
  });
  try {
    const { password } = await Promise.race([
      exchange.askSignIn('password'),
      ended,
    ]);
    return password ?? '';
  } finally {
    waiting.abort();
  }
};

const failureOf = (error: unknown): unknown => {
  if (error instanceof RfbUnsupportedSecurityError) {
    return new ConsoleFailure('console_auth_unsupported');
  }
  if (error instanceof RfbAuthenticationError) {
    return new ConsoleFailure('sign_in_refused');
  }
  return error;
};

/**
 * Signs in to a VNC server: version, security and its result. It asks the
 * browser for the password only when the server wants one. The stream is
 * past authentication then, as `runConsolePipe` takes it.
 *
 * Fails with a `ConsoleFailure`, or with an error that `exchange.reasonOf`
 * knows the reason of. The caller destroys the stream.
 */
export const signInToVnc = async (
  stream: Duplex,
  exchange: SignInExchange,
): Promise<void> => {
  // A failed write surfaces in the next read.
  stream.on('error', () => undefined);
  const password = async () => {
    const typed = await passwordWhileOpen(stream, exchange);
    exchange.failsAs = 'sign_in_refused';
    return typed;
  };
  try {
    await upstreamSecurityHandshake(stream, {
      password,
      signal: exchange.signal,
    });
  } catch (error) {
    throw failureOf(error);
  }
  exchange.failsAs = 'upstream_failed';
};
