import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { WEB_SOCKET_OPTIONS } from "../carrier";
import { AGENT_PATH } from "../limits";
import type { AgentLink } from "../types";

/** Serves `link` on 127.0.0.1 as the orchestrator does, for tests. */
export const serveLink = async (
  link: Pick<AgentLink, "receive">,
  port = 0,
): Promise<{ port: number; address: string; close(): Promise<void> }> => {
  const server = createServer((_request, response) => {
    response.writeHead(404).end();
  });
  const webSockets = new WebSocketServer({
    server,
    path: AGENT_PATH,
    ...WEB_SOCKET_OPTIONS,
  });
  webSockets.on("connection", (webSocket, request) =>
    link.receive(webSocket, request.socket.remoteAddress ?? ""),
  );
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const bound = (server.address() as AddressInfo).port;
  return {
    port: bound,
    address: `http://127.0.0.1:${bound}`,
    close: async () => {
      for (const webSocket of webSockets.clients) webSocket.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};
