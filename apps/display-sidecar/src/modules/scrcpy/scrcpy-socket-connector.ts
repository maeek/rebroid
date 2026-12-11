import { Injectable, Logger } from "@nestjs/common";
import { Socket } from "node:net";
import { DirectAdbConnection } from "./direct-adb-connection";
import {
  SCRCPY_LOCALHOST as LOCALHOST,
  SCRCPY_LOG_CONTEXT,
  SCRCPY_SOCKET_CONNECT_TIMEOUT_MS as SOCKET_CONNECT_TIMEOUT_MS,
} from "./scrcpy-attempt-host";
import { createReverseSocketAcceptor } from "./scrcpy-reverse-socket-acceptor";
import type { ForwardedVideoSocket, ScrcpySocket } from "./scrcpy.types";

const SCRCPY_CONNECT_RETRY_DELAY_MS = 100;

/**
 * Acquires scrcpy sockets over each tunnel: forwarded TCP ports, the direct
 * ADB transport, and reverse-tunnel acceptors. Retry timing is protected.
 */
@Injectable()
export class ScrcpySocketConnector {
  private readonly logger = new Logger(SCRCPY_LOG_CONTEXT);

  createReverseSocketAcceptor() {
    return createReverseSocketAcceptor();
  }

  /**
   * Retries a forwarded TCP connection until it opens. With `handshake`, it
   * waits for scrcpy's dummy byte, which proves Android accepted the socket.
   */
  connectToForwardedSocket(
    port: number,
    {
      timeoutMs = SOCKET_CONNECT_TIMEOUT_MS,
      handshake = false,
      shouldAbort = () => null,
    }: {
      timeoutMs?: number;
      handshake?: boolean;
      shouldAbort?: () => Error | null;
    } = {},
  ) {
    const startedAt = Date.now();
    const timedOut = () =>
      new Error(
        `Timed out connecting to scrcpy socket on ${LOCALHOST}:${port}`,
      );

    return new Promise<ForwardedVideoSocket>((resolve, reject) => {
      const tryConnect = () => {
        const abortError = shouldAbort();
        if (abortError) return reject(abortError);

        const socket = new Socket();
        let settled = false;
        const fail = (error: Error) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          if (Date.now() - startedAt >= timeoutMs) reject(error);
          else setTimeout(tryConnect, SCRCPY_CONNECT_RETRY_DELAY_MS);
        };

        socket.once(handshake ? "data" : "connect", (chunk?: Buffer) => {
          if (settled) return;
          settled = true;
          // The parser takes over after auxiliary sockets and tunnel cleanup.
          if (handshake) socket.pause();
          socket.setTimeout(0);
          resolve({
            socket,
            initialPayload: chunk?.subarray(1) ?? Buffer.alloc(0),
          });
        });
        socket.once("close", () =>
          fail(
            new Error(
              `scrcpy socket closed before ${handshake ? "handshake" : "connect"} on ${LOCALHOST}:${port}`,
            ),
          ),
        );
        socket.once("error", fail);
        socket.setTimeout(Math.min(1_000, timeoutMs), () => fail(timedOut()));
        socket.connect(port, LOCALHOST);
      };

      tryConnect();
    });
  }

  async connectToDirectAdbVideoSocket(
    connection: DirectAdbConnection,
    socketName: string,
    shouldAbort: () => Error | null = () => null,
  ): Promise<ForwardedVideoSocket> {
    const startedAt = Date.now();
    let lastError: unknown;

    while (Date.now() - startedAt < SOCKET_CONNECT_TIMEOUT_MS) {
      const abortError = shouldAbort();
      if (abortError) {
        throw abortError;
      }

      const socket = await this.connectToDirectAdbSocket(
        connection,
        socketName,
        "video",
      ).catch((error) => {
        lastError = error;
        return null;
      });
      if (!socket) {
        await this.delay(SCRCPY_CONNECT_RETRY_DELAY_MS);
        continue;
      }

      const connected = await this.readDirectDummyByte(
        socket,
        socketName,
      ).catch((error) => {
        lastError = error;
        socket.destroy();
        return null;
      });
      if (connected) {
        return connected;
      }

      await this.delay(SCRCPY_CONNECT_RETRY_DELAY_MS);
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(
          `Timed out connecting ADB local socket localabstract:${socketName}`,
        );
  }

  private readDirectDummyByte(
    socket: ScrcpySocket,
    socketName: string,
  ): Promise<ForwardedVideoSocket> {
    socket.pause();

    return new Promise((resolve, reject) => {
      const onData = (chunk: Buffer) => {
        cleanup();
        queueMicrotask(() => socket.pause());
        resolve({
          socket,
          initialPayload: chunk.subarray(1),
        });
      };
      const onClose = () => {
        cleanup();
        reject(
          new Error(
            `scrcpy direct socket closed before handshake for ${socketName}`,
          ),
        );
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(
          new Error(
            `Timed out waiting for scrcpy direct socket handshake for ${socketName}`,
          ),
        );
      }, SOCKET_CONNECT_TIMEOUT_MS);
      const cleanup = () => {
        clearTimeout(timer);
        socket.removeListener?.("data", onData);
        socket.removeListener?.("close", onClose);
        socket.removeListener?.("error", onError);
      };

      socket.once("data", onData);
      socket.once("close", onClose);
      socket.once("error", onError);
      socket.resume();
    });
  }

  connectToDirectAdbConnection(udid: string, logPrefix?: string) {
    const target = parseTcpAdbTarget(udid);
    if (!target) {
      throw new Error(
        `Direct ADB transport requires a TCP ADB target, got ${udid}`,
      );
    }

    return new DirectAdbConnection((message) => {
      if (logPrefix) {
        this.logger.debug(`[${logPrefix}] ${message}`);
      }
    }).connect(target.host, target.port);
  }

  connectToDirectAdbSocket(
    connection: DirectAdbConnection,
    socketName: string,
    label: string,
    timeoutMs = SOCKET_CONNECT_TIMEOUT_MS,
  ): Promise<ScrcpySocket> {
    return connection
      .open(`localabstract:${socketName}`, label, timeoutMs)
      .then((connected) => connected.setNoDelay(true));
  }

  delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function parseTcpAdbTarget(udid: string) {
  const index = udid.lastIndexOf(":");
  if (index <= 0) {
    return null;
  }

  const port = Number(udid.slice(index + 1));
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return null;
  }

  return {
    host: udid.slice(0, index),
    port,
  };
}
