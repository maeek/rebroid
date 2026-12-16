import type { Duplex, Readable, Writable } from "node:stream";
import type { LibvirtClient } from "./client";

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
 * ```ts
 * const { stream } = await openDedicatedStream(
 *   () => connectUnix(socketPath, { uri }),
 *   (client) => client.storageVolDownload({ vol, offset: 0n, length: 0n, flags: 0 }),
 * );
 * await pipeline(stream, createWriteStream(path));
 * ```
 */
export async function openDedicatedStream<
  T extends { readonly stream: Readable | Writable | Duplex },
>(
  open: () => Promise<LibvirtClient>,
  start: (client: LibvirtClient) => Promise<T>,
): Promise<T> {
  const client = await open();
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
