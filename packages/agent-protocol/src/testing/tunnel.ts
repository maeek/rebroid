import { once } from "node:events";
import net, { type AddressInfo } from "node:net";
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

/** A reverse proxy that ends TLS with a certificate of its own. */
export const startProxy = async (
  certificate: { certificate: string; privateKey: string },
  target: { port: number; tls: boolean },
) => {
  const proxy = tls.createServer(
    { cert: certificate.certificate, key: certificate.privateKey },
    (near) => {
      const far = target.tls
        ? tls.connect({ port: target.port, rejectUnauthorized: false })
        : net.connect(target.port, "127.0.0.1");
      near.on("error", () => far.destroy());
      far.on("error", () => near.destroy());
      near.pipe(far).pipe(near);
    },
  );
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  return {
    port: (proxy.address() as AddressInfo).port,
    tls: true,
    close: () => void proxy.close(),
  };
};
