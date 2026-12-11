import { createServer, type Server, type Socket } from "node:net";
import {
  SCRCPY_LOCALHOST,
  SCRCPY_SOCKET_CONNECT_TIMEOUT_MS,
} from "./scrcpy-attempt-host";

export interface ReverseSocketAcceptor {
  port: number;
  acceptSocket: (timeoutMs?: number) => Promise<Socket>;
  stopAccepting: () => void;
  close: () => Promise<void>;
}

interface AcceptWaiter {
  resolve: (socket: Socket) => void;
  reject: (error: Error) => void;
}

/** Pairs device connections to a reverse tunnel with the attempt's accept calls, in order. */
class ReverseSocketListener {
  private readonly accepted: Socket[] = [];
  private readonly waiters: AcceptWaiter[] = [];
  private drained: Promise<void> | undefined;

  constructor(private readonly server: Server) {}

  handleConnection(socket: Socket) {
    // A device dropping before the attempt attaches its handlers would emit an unhandled
    // 'error'. The socket still closes, and the attempt sees that.
    socket.on("error", () => undefined);
    const waiter = this.waiters.shift();
    if (waiter) {
      waiter.resolve(socket);
      return;
    }
    this.accepted.push(socket);
  }

  rejectWaiters(error: Error) {
    while (this.waiters.length) {
      this.waiters.shift()!.reject(error);
    }
  }

  stopAccepting() {
    if (this.drained) return;
    this.rejectWaiters(new Error("scrcpy reverse socket acceptor closed"));
    for (const socket of this.accepted.splice(0)) {
      socket.destroy();
    }
    // Handed-off sockets belong to the attempt. Start closing the listener
    // without waiting for those sockets during startup.
    this.drained = new Promise<void>((resolve) =>
      this.server.close(() => resolve()),
    );
  }

  acceptSocket(port: number, timeoutMs: number) {
    return new Promise<Socket>((acceptResolve, acceptReject) => {
      if (this.drained) {
        acceptReject(new Error("scrcpy reverse socket acceptor closed"));
        return;
      }
      const socket = this.accepted.shift();
      if (socket) {
        acceptResolve(socket);
        return;
      }

      const waiter: AcceptWaiter = {
        resolve: (socket: Socket) => {
          clearTimeout(timer);
          acceptResolve(socket);
        },
        reject: (error: Error) => {
          clearTimeout(timer);
          acceptReject(error);
        },
      };
      this.waiters.push(waiter);
      const timer = setTimeout(() => {
        const index = this.waiters.indexOf(waiter);
        if (index >= 0) {
          this.waiters.splice(index, 1);
          acceptReject(
            new Error(
              `Timed out waiting for scrcpy reverse socket on ${SCRCPY_LOCALHOST}:${port}`,
            ),
          );
        }
      }, timeoutMs);
    });
  }

  async close() {
    this.stopAccepting();
    await this.drained;
  }
}

function listeningPort(server: Server) {
  const address = server.address();
  return typeof address === "object" && address ? address.port : null;
}

/** Listens on a local TCP port that `adb reverse` forwards scrcpy's sockets to. */
export function createReverseSocketAcceptor() {
  return new Promise<ReverseSocketAcceptor>((resolve, reject) => {
    const server: Server = createServer();
    const listener = new ReverseSocketListener(server);

    server.on("connection", (socket) => listener.handleConnection(socket));
    server.on("error", (error) => {
      listener.rejectWaiters(error);
      reject(error);
    });
    server.listen(0, SCRCPY_LOCALHOST, () => {
      const port = listeningPort(server);
      if (!port) {
        reject(new Error("Could not allocate a reverse tunnel TCP port."));
        return;
      }

      resolve({
        port,
        acceptSocket: (timeoutMs = SCRCPY_SOCKET_CONNECT_TIMEOUT_MS) =>
          listener.acceptSocket(port, timeoutMs),
        stopAccepting: () => listener.stopAccepting(),
        close: () => listener.close(),
      });
    });
  });
}
