import type { Duplex, Readable, Writable } from "node:stream";
import type { ConnectOptions, LibvirtClient } from "./client";

/**
 * Runs one stream procedure on a connection of its own and closes that
 * connection once the stream closes: after the finish, an error or
 * `destroy()`. If the call fails, the connection is closed before the error
 * is rethrown.
 *
 * libvirt has no per-stream flow control, so a download pauses its whole
 * connection while the reader is behind. A dedicated connection keeps that
 * from stalling events, keepalives and other calls.
 *
 * `open` receives `options` with `keepalive: false` unless they set
 * `keepalive`. Without the keepalive opt-in the daemon never pings the
 * connection, so it does not drop a download whose reader pauses for long.
 * TLS and SSH transports still probe their peer (TCP and SSH keepalive), so
 * a vanished host ends the stream; a Unix socket needs no probe.
 *
 * ```ts
 * const { stream } = await openDedicatedStream(
 *   (options) => connectUnix(socketPath, options),
 *   { uri },
 *   (client) => client.storageVolDownload({ vol, offset: 0n, length: 0n, flags: 0 }),
 * );
 * await pipeline(stream, createWriteStream(path));
 * ```
 */
export async function openDedicatedStream<
  T extends { readonly stream: Readable | Writable | Duplex },
>(
  open: (options: ConnectOptions) => Promise<LibvirtClient>,
  options: ConnectOptions,
  start: (client: LibvirtClient) => Promise<T>,
): Promise<T> {
  const client = await open({
    ...options,
    keepalive: options.keepalive ?? false,
  });
  let result: T;
  try {
    result = await start(client);
  } catch (error) {
    await client.close();
    throw error;
  }
  result.stream.once("close", () => void client.close());
  return result;
}
