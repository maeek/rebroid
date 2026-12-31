import { once } from "node:events";
import type { Duplex } from "node:stream";
import tls from "node:tls";
import { WebSocket } from "ws";
import { carrierOf } from "../carrier";
import { AGENT_PATH } from "../limits";
import { serveLink } from "./serve-link";

/** An agent's WebSocket with nothing on it yet. */
export const openTunnel = async (port: number): Promise<Duplex> => {
  const webSocket = new WebSocket(`ws://127.0.0.1:${port}${AGENT_PATH}`);
  await once(webSocket, "open");
  return carrierOf(webSocket);
};

/** A WebSocket that sends nothing, and reads so that it notices its end. */
export const openIdleTunnel = async (port: number): Promise<Duplex> =>
  (await openTunnel(port)).resume();

/** Puts a TLS server where agents look for Rebroid's. */
export const serveTls = (server: tls.Server) =>
  serveLink({
    receive: (webSocket) => {
      server.emit("connection", carrierOf(webSocket));
    },
  });
