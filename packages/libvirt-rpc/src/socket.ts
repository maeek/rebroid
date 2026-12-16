import type { Socket } from "node:net";

/**
 * Waits for a socket to connect (`connect`, or `secureConnect` for TLS) and
 * then for the optional `ready` step. Destroys the socket when either fails,
 * so a failed connection attempt leaves nothing open.
 */
export async function waitForConnect<S extends Socket>(
  socket: S,
  event: "connect" | "secureConnect",
  ready?: (socket: S) => Promise<void>,
): Promise<void> {
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once(event, () => {
        socket.off("error", reject);
        resolve();
      });
      socket.once("error", reject);
    });
    await ready?.(socket);
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
