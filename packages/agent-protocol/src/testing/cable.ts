import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";

/** A TCP connection to `port` that a test can cut and restore. */
export const startCable = async (port: number) => {
  const sockets = new Set<Socket>();
  let isWhole = true;
  const cable = createServer((near) => {
    if (!isWhole) {
      near.destroy();
      return;
    }
    const far = connect(port, "127.0.0.1");
    for (const [socket, other] of [
      [near, far],
      [far, near],
    ]) {
      sockets.add(socket);
      socket.setNoDelay(true);
      socket.on("error", () => undefined);
      socket.on("close", () => {
        sockets.delete(socket);
        other.destroy();
      });
      socket.pipe(other);
    }
  });
  cable.listen(0, "127.0.0.1");
  await once(cable, "listening");
  const cut = () => {
    isWhole = false;
    for (const socket of sockets) socket.destroy();
  };
  return {
    address: `http://127.0.0.1:${(cable.address() as AddressInfo).port}`,
    cut,
    restore: () => {
      isWhole = true;
    },
    close: async () => {
      cut();
      await new Promise((resolve) => cable.close(resolve));
    },
  };
};
