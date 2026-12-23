import { connect, type Socket } from "node:net";
import { RelayError } from "./relay-error";

const CONNECT_TIMEOUT_MS = 5_000;
const KEEP_ALIVE_MS = 30_000;

/** Opens a connection to an address `RelayTargets` allowed. */
export type Dial = (
  address: string,
  port: number,
  signal: AbortSignal,
) => Promise<Socket>;

export const dial: Dial = (address, port, signal) =>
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
      () => fail(new RelayError("timeout")),
      CONNECT_TIMEOUT_MS,
    );
    const stopWaiting = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", aborted);
    };
    // Stays after the connection is open, so that a late error is never unhandled.
    socket.on("error", aborted);
    socket.once("connect", () => {
      // The interface list leaves out bridges without a carrier. A connection
      // to such an address of the host comes from that same address.
      if (socket.localAddress === socket.remoteAddress) {
        fail(new RelayError("target_refused"));
        return;
      }
      stopWaiting();
      resolve(socket);
    });
    signal.addEventListener("abort", aborted, { once: true });
    if (signal.aborted) aborted();
  });
