import {
  connect as tlsConnect,
  type ConnectionOptions,
  type TLSSocket,
} from "node:tls";
import { connect, type ConnectOptions, type LibvirtClient } from "./client";
import { ConnectionClosedError, ProtocolError } from "./errors";

/** libvirt's default TLS port (`qemu+tls://`). */
const DEFAULT_TLS_PORT = 16514;

/**
 * Node's TLS options for the daemon connection: usually `ca` (the libvirt CA
 * certificate), `cert` and `key` (the client certificate). Host and port are
 * separate arguments.
 */
export type TlsOptions = Omit<
  ConnectionOptions,
  "host" | "port" | "path" | "socket"
>;

/**
 * Connects to a libvirt daemon's TLS listener (`listen_tls`, port 16514) with
 * a client certificate. The daemon's certificate is verified against `ca` and
 * `host` as usual; a TLS failure rejects with Node's error. A daemon that
 * refuses the client certificate closes the connection, which rejects with
 * `ConnectionClosedError`.
 */
export async function connectTls(
  host: string,
  port: number | undefined,
  tlsOptions: TlsOptions,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  const socket = tlsConnect({
    servername: host,
    ...tlsOptions,
    host,
    port: port ?? DEFAULT_TLS_PORT,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("secureConnect", () => {
        socket.off("error", reject);
        resolve();
      });
      socket.once("error", reject);
    });
    await awaitCertificateAccepted(socket);
  } catch (error) {
    socket.destroy();
    throw error;
  }
  return connect(socket, options);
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
