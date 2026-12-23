import { Duplex } from "node:stream";
import type { TLSSocket } from "node:tls";
import type { WebSocket } from "ws";
import { MAX_FRAME_BYTES } from "./limits";

const FRAME_BYTES = 64 * 1024;

/** An open WebSocket as the stream a TLS connection runs on. It ends the way a TCP socket does. */
export const carrierOf = (webSocket: WebSocket): Duplex => {
  const carrier = new Duplex({
    read: () => void webSocket.resume(),
    write: (bytes: Buffer, _encoding, done) => {
      let start = 0;
      for (; bytes.length - start > FRAME_BYTES; start += FRAME_BYTES) {
        webSocket.send(bytes.subarray(start, start + FRAME_BYTES));
      }
      webSocket.send(bytes.subarray(start), done);
    },
    final: (done) => {
      webSocket.close();
      done();
    },
    destroy: (error, done) => {
      // What was sent still goes out, as for a socket.
      if (webSocket.readyState === webSocket.OPEN) webSocket.close();
      webSocket.terminate();
      done(error);
    },
  });
  webSocket.on("message", (bytes: Buffer) => {
    if (!carrier.push(bytes)) webSocket.pause();
  });
  webSocket.on("error", () => carrier.destroy());
  webSocket.once("close", () => {
    if (carrier.destroyed) return;
    carrier.once("end", () => carrier.destroy());
    carrier.push(null);
  });
  return carrier;
};

/** Ends each with the other: Node does not for a TLS socket on such a stream. */
export const closeTogether = (socket: TLSSocket, carrier: Duplex): void => {
  socket.once("close", () => carrier.destroy());
  carrier.once("close", () => socket.destroy());
  if (carrier.destroyed) socket.destroy();
};

/** Options both ends open their WebSockets with. */
export const WEB_SOCKET_OPTIONS = {
  // What it carries is encrypted, so it does not get smaller.
  perMessageDeflate: false,
  maxPayload: MAX_FRAME_BYTES,
} as const;
