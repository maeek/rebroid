import tls, { type TLSSocket } from "node:tls";
import { ORCHESTRATOR_NAME } from "./identity";

const CONNECT_TIMEOUT_MS = 10_000;

const CLOCK_ERRORS = new Set(["CERT_NOT_YET_VALID", "CERT_HAS_EXPIRED"]);

/** What to log for a connection that failed. */
export const connectionProblem = (error: unknown): string => {
  if (!(error instanceof Error)) return "unknown";
  const code = "code" in error ? String(error.code) : "";
  return CLOCK_ERRORS.has(code)
    ? `${code}: this host's clock looks wrong`
    : error.message;
};

/**
 * Opens TLS to `address` (`host:port`). The certificate is checked against
 * `ORCHESTRATOR_NAME`, whatever the address is.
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
    const { hostname, port } = new URL(`tcp://${address}`);
    const socket = tls.connect({
      ...credentials,
      host: hostname.replace(/^\[|\]$/g, ""),
      port: Number(port),
      servername: ORCHESTRATOR_NAME,
      ALPNProtocols: [protocol],
      minVersion: "TLSv1.3",
    });
    const settle = (error?: Error) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      socket.off("close", onClose);
      if (error) {
        socket.destroy();
        reject(error);
      } else resolve(socket);
    };
    const onAbort = () => settle(new Error("The connection was cancelled."));
    const onClose = () => settle(new Error("The connection was closed."));
    const timer = setTimeout(
      () => settle(new Error("The connection timed out.")),
      CONNECT_TIMEOUT_MS,
    );
    signal.addEventListener("abort", onAbort, { once: true });
    // Stays for the socket's life: later errors also emit `close`.
    socket.on("error", settle);
    socket.once("close", onClose);
    socket.once("secureConnect", () => settle());
  });
