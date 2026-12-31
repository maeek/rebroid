import { connect, type Socket } from "node:net";
import type { RemoteDesktopProblem } from "@rebroid/core/contracts/remote-desktop-values";
import { RelayError } from "./relay-error";

const CONNECT_TIMEOUT_MS = 5_000;
const KEEP_ALIVE_MS = 30_000;

/** What the system says about a connection that failed. */
const problems: Readonly<Record<string, RemoteDesktopProblem>> = {
  ECONNREFUSED: "connection_refused",
  EHOSTUNREACH: "no_route",
  EHOSTDOWN: "no_route",
  ENETUNREACH: "no_route",
  ENETDOWN: "no_route",
  ETIMEDOUT: "timed_out",
};

/**
 * Opens a connection to an address `RelayTargets` allowed. One that turns out
 * to be this host's is refused, unless `isServer` says that it was allowed as
 * that.
 */
export type Dial = (
  address: string,
  port: number,
  signal: AbortSignal,
  isServer?: boolean,
) => Promise<Socket>;

export const dial: Dial = (address, port, signal, isServer = false) =>
  new Promise((resolve, reject) => {
    const socket = connect({
      host: address,
      port,
      noDelay: true,
      keepAlive: true,
      keepAliveInitialDelay: KEEP_ALIVE_MS,
    });
    const fail = (error: RelayError) => {
      stopWaiting();
      socket.destroy();
      reject(error);
    };
    const aborted = () => fail(new RelayError("target_unreachable"));
    const timer = setTimeout(
      () => fail(new RelayError("timeout", "timed_out")),
      CONNECT_TIMEOUT_MS,
    );
    const stopWaiting = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
    };
    // Stays after the connection is open, so that a late error is never unhandled.
    socket.on("error", ({ code = "" }: NodeJS.ErrnoException) =>
      fail(new RelayError("target_unreachable", problems[code])),
    );
    socket.once("connect", () => {
      // The interface list leaves out bridges without a carrier. A connection
      // to such an address of the host comes from that same address.
      if (!isServer && socket.localAddress === socket.remoteAddress) {
        fail(new RelayError("target_refused", "own_address"));
        return;
      }
      stopWaiting();
      resolve(socket);
    });
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
