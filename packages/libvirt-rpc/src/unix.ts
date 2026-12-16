import { createConnection } from "node:net";
import { type ConnectOptions, handshake, type LibvirtClient } from "./client";
import { waitForConnect, withAttempt } from "./socket";

/**
 * Connects to a libvirt daemon's Unix socket, such as
 * `/run/libvirt/libvirt-sock`, `/run/libvirt/libvirt-sock-ro` or a modular
 * daemon's `virtqemud-sock`. A missing socket or denied permission rejects
 * with Node's system error (`ENOENT`, `EACCES`). `options.timeout` and
 * `options.signal` bound the whole attempt, including the handshake.
 */
export function connectUnix(
  path: string,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  return withAttempt(`connection to ${path}`, options, async (signal) => {
    const socket = createConnection({ path });
    await waitForConnect(socket, "connect", signal);
    return handshake(socket, options, signal);
  });
}
