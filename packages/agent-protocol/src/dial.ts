import tls, { type TLSSocket } from "node:tls";
import { WebSocket } from "ws";
import { carrierOf, closeTogether, WEB_SOCKET_OPTIONS } from "./carrier";
import { ORCHESTRATOR_NAME } from "./identity";
import { AGENT_PATH } from "./limits";

const CONNECT_TIMEOUT_MS = 10_000;

const CLOCK_ERRORS = new Set(["CERT_NOT_YET_VALID", "CERT_HAS_EXPIRED"]);

/** What to log for a connection that failed. */
export const connectionProblem = (error: unknown): string => {
  if (!(error instanceof Error)) return "unknown";
  const code = "code" in error ? String(error.code) : "";
  return CLOCK_ERRORS.has(code)
    ? `${code}: this host's clock looks wrong`
    : // A connection tried on several addresses fails with a list and no text.
      error.message || code || error.name;
};

/**
 * Opens a WebSocket to Rebroid at `address`, its origin, and an agent's TLS
 * inside it. Reverse proxies on the way end the outer TLS and pass the inner
 * one on, so who answers is only checked there, against `ORCHESTRATOR_NAME`.
 */
export const dial = (
  address: string,
  options: Pick<
    tls.ConnectionOptions,
    "ca" | "cert" | "key" | "rejectUnauthorized"
  > & { protocol: string },
  signal: AbortSignal,
): Promise<TLSSocket> =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const { protocol, ...credentials } = options;
    const webSocket = new WebSocket(new URL(AGENT_PATH, address), {
      // Often a certificate Rebroid made itself. Nothing relies on it.
      rejectUnauthorized: false,
      ...WEB_SOCKET_OPTIONS,
    });
    let socket: TLSSocket | undefined;
    const settle = (error?: Error) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      socket?.off("close", onClose);
      if (error) {
        socket?.destroy();
        webSocket.terminate();
        reject(error);
      } else if (socket) resolve(socket);
    };
    const onAbort = () => settle(new Error("The connection was cancelled."));
    const onClose = () => settle(new Error("The connection was closed."));
    const timer = setTimeout(
      () => settle(new Error("The connection timed out.")),
      CONNECT_TIMEOUT_MS,
    );
    signal.addEventListener("abort", onAbort, { once: true });
    webSocket.on("error", settle);
    webSocket.once("unexpected-response", (_request, response) =>
      settle(
        new Error(
          `The address answered with HTTP status ${response.statusCode} instead of a WebSocket.`,
        ),
      ),
    );
    webSocket.once("open", () => {
      const carrier = carrierOf(webSocket);
      socket = tls.connect({
        ...credentials,
        socket: carrier,
        servername: ORCHESTRATOR_NAME,
        ALPNProtocols: [protocol],
        minVersion: "TLSv1.3",
      });
      closeTogether(socket, carrier);
      // Stays for the socket's life: later errors also emit `close`.
      socket.on("error", settle);
      socket.once("close", onClose);
      socket.once("secureConnect", () => settle());
    });
  });
