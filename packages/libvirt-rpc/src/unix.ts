import { createConnection } from "node:net";
import { connect, type ConnectOptions, type LibvirtClient } from "./client";

/**
 * Connects to a libvirt daemon's Unix socket, such as
 * `/run/libvirt/libvirt-sock`, `/run/libvirt/libvirt-sock-ro` or a modular
 * daemon's `virtqemud-sock`. A missing socket or denied permission rejects
 * with Node's system error (`ENOENT`, `EACCES`).
 */
export async function connectUnix(
  path: string,
  options: ConnectOptions,
): Promise<LibvirtClient> {
  const socket = createConnection({ path });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve();
    });
    socket.once("error", reject);
  });
  return connect(socket, options);
}
