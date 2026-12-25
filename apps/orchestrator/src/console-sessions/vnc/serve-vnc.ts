import type { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from '../console-close-reasons';
import { signInLimits, type SignInExchange } from '../sign-in-exchange';
import { runConsolePipe, type ConsolePipeOptions } from './console-pipe';
import { consolePolicyOf } from './console-session-policy';
import { signInToVnc } from './vnc-sign-in';

export interface ServeVncOptions
  extends
    Omit<ConsolePipeOptions, 'upstream' | 'policy' | 'onPolicyChange'>,
    // Without them the viewer may do everything.
    Partial<Pick<ConsolePipeOptions, 'policy' | 'onPolicyChange'>> {
  /** Made with the upgraded socket. */
  exchange: SignInExchange;
  /** Opens the connection, or fails with a `ConsoleFailure` when it knows why. */
  open: (signal: AbortSignal) => Promise<Duplex>;
}

const fullAccess = consolePolicyOf({ control: true, clipboard: true });

/**
 * Signs in to a VNC server for a browser and serves its screen until the
 * session ends. It has deadlines of its own, so a monitor's setup limit must be
 * over. Resolves with why it ended, never rejects, and leaves closing the
 * socket to the caller.
 */
export const serveVnc = async ({
  exchange,
  open,
  onEstablished,
  policy = () => fullAccess,
  onPolicyChange = () => () => undefined,
  ...pipe
}: ServeVncOptions): Promise<ConsoleCloseReason> => {
  const setup = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let upstream: Duplex | undefined;
  try {
    upstream = await open(exchange.signal);
    await signInToVnc(upstream, exchange);
    exchange.ready(false);
    // A server can take the sign-in and then say nothing.
    timer = setTimeout(
      () => setup.abort('upstream_failed' satisfies ConsoleCloseReason),
      signInLimits.connectingMs,
    );
    return await runConsolePipe({
      ...pipe,
      upstream,
      policy,
      onPolicyChange,
      signal: AbortSignal.any([pipe.signal, setup.signal]),
      onEstablished: () => {
        clearTimeout(timer);
        onEstablished();
      },
    });
  } catch (error) {
    upstream?.destroy();
    return exchange.reasonOf(error);
  } finally {
    clearTimeout(timer);
    exchange.dispose();
  }
};
