import { type TestContext } from "vitest";
import { once } from "node:events";
import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { type WebSocket, WebSocketServer } from "ws";

interface SeenRequest {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingHttpHeaders;
  body: string;
}

interface SelkiesOptions {
  /** Answers a finished request; 200 by default. */
  respond?: (response: ServerResponse) => void;
  /** Answers a WebSocket handshake with a refusal instead of accepting it. */
  refuseStream?: string;
}

/** Stands in for the server of a container workspace and records what reaches it. */
export const startSelkies = async (
  t: TestContext,
  { respond, refuseStream }: SelkiesOptions = {},
) => {
  const requests: SeenRequest[] = [];
  const sockets = new WebSocketServer({ noServer: true });
  const server = createServer((request, response) => {
    const seen: SeenRequest = {
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: "",
    };
    requests.push(seen);
    request.on("data", (chunk: Buffer) => (seen.body += chunk.toString()));
    request.on("end", () => {
      server.emit("seen");
      if (respond) respond(response);
      else response.end("{}");
    });
  });
  server.on("upgrade", (request, socket, head) => {
    requests.push({
      method: request.method,
      url: request.url,
      headers: request.headers,
      body: "",
    });
    server.emit("seen");
    if (refuseStream) {
      socket.end(refuseStream);
      return;
    }
    sockets.handleUpgrade(request, socket, head, (stream) => {
      sockets.emit("connection", stream);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.onTestFinished(() => {
    server.close();
    server.closeAllConnections();
    for (const stream of sockets.clients) stream.terminate();
  });
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    /** Resolves when the next request has arrived completely. */
    nextRequest: () => once(server, "seen"),
    /** Resolves with the next stream the server accepts. */
    nextStream: async () => {
      const [stream] = (await once(sockets, "connection")) as [WebSocket];
      return stream;
    },
  };
};
