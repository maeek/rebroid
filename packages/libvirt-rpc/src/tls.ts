import { isIP } from "node:net";
import {
  connect as tlsConnect,
  type ConnectionOptions,
  type TLSSocket,
} from "node:tls";
import { type ConnectOptions, handshake, type LibvirtClient } from "./client";
import { ConnectionClosedError, ProtocolError } from "./errors";
import { checkAddress, waitForConnect, withAttempt } from "./socket";

/** libvirt's default TLS port (`qemu+tls://`). */
const DEFAULT_TLS_PORT = 16514;
/** Idle milliseconds before TCP probes the peer of a TLS connection. */
const TCP_KEEPALIVE_DELAY = 30_000;

/**
 * The daemon to connect to plus Node's TLS options: usually `ca` (the libvirt
 * CA certificate), `cert` and `key` (the client certificate). `servername`
 * defaults to `host` when that is a name; for an IP address it is left unset
 * and the certificate must list the address as a subject alternative name.
 */
export type TlsTarget = Omit<
  ConnectionOptions,
  "host" | "port" | "path" | "socket"
> & {
  /** Host name or address of the daemon. */
  host: string;
  /** Defaults to 16514. */
  port?: number;
};

/**
 * Connects to a libvirt daemon's TLS listener (`listen_tls`, port 16514) with
 * a client certificate. The daemon's certificate is verified against `ca`
 * and `host` as usual; a TLS failure rejects with Node's error. A daemon
 * that refuses the client certificate closes the connection, which rejects
 * with `ConnectionClosedError`. An empty host, a host with whitespace or a
 * port outside 1-65535 rejects with a `RangeError` before connecting.
 * `options.timeout` and `options.signal` bound the whole attempt, including
 * the TLS handshake and the libvirt handshake. TCP keepalive probes are on
 * for the connection's lifetime, so a vanished peer ends it eventually.
 */
export async function connectTls(
  target: TlsTarget,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  const { host, port: requestedPort, ...tlsOptions } = target;
  const port = checkAddress("TLS", host, requestedPort, DEFAULT_TLS_PORT);
  // Node refuses to send an IP address as the server name.
  const servername = isIP(host) === 0 ? { servername: host } : {};
  return withAttempt(
    `TLS connection to ${host}:${port}`,
    options,
    async (signal) => {
      const socket = tlsConnect({ ...servername, ...tlsOptions, host, port });
      socket.setKeepAlive(true, TCP_KEEPALIVE_DELAY);
      await waitForConnect(
        socket,
        "secureConnect",
        signal,
        awaitCertificateAccepted,
      );
      return handshake(socket, options, signal);
    },
  );
}

/**
 * After the TLS handshake the daemon checks the client certificate against
 * its allowed DNs and sends a single byte 1 if it accepts it; otherwise it
 * closes the connection (`virNetServerClient`, `virNetClientSetTLSSession`).
 */
function awaitCertificateAccepted(socket: TLSSocket): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      socket.off("readable", onReadable);
      socket.off("end", onClosed);
      socket.off("close", onClosed);
      socket.off("error", onError);
    };
    const onReadable = () => {
      const byte: Buffer | null = socket.read(1);
      if (byte === null) return;
      cleanup();
      if (byte[0] === 1) resolve();
      else {
        reject(
          new ProtocolError(
            `libvirt TLS daemon sent ${byte[0]} instead of accepting the client certificate`,
          ),
        );
      }
    };
    const onClosed = () => {
      cleanup();
      reject(
        new ConnectionClosedError(
          "socket-closed",
          "libvirt TLS daemon closed the connection instead of accepting the client certificate",
        ),
      );
    };
    const onError = (error: Error) => {
      cleanup();
      reject(
        new ConnectionClosedError(
          "socket-closed",
          `libvirt TLS connection failed before the daemon accepted the client certificate: ${error.message}`,
          { cause: error },
        ),
      );
    };
    socket.on("readable", onReadable);
    socket.once("end", onClosed);
    socket.once("close", onClosed);
    socket.once("error", onError);
  });
}
