import { type TestContext } from "vitest";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { type IncomingMessage, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { type NetworkInterfaceInfo, tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { streamRelaySecretHeader } from "@rebroid/core/access/headers";
import { WebSocket } from "ws";
import type { Dial } from "../dial";
import type { Lookup } from "../remote-target";
import { createStreamRelayServer } from "../server";
import { RelayTargets } from "../targets";

const SECRET = "test-relay-secret";
export const GUEST = "192.168.122.50";
export const WORKSPACE = "10.213.4.18";

/** The interfaces of a host, from the addresses with their prefix. */
export const interfacesOf = (
  named: Record<string, string[]>,
): NodeJS.Dict<NetworkInterfaceInfo[]> =>
  Object.fromEntries(
    Object.entries(named).map(([name, cidrs]) => [
      name,
      cidrs.map(
        (cidr) =>
          ({ address: cidr.split("/")[0], cidr }) as NetworkInterfaceInfo,
      ),
    ]),
  );

/** Connects to this port of the machine the tests run on, whatever the target. */
export const dialLocally =
  (port: number): Dial =>
  async () => {
    const socket = connect(port, "127.0.0.1");
    await once(socket, "connect");
    return socket;
  };

interface RelayOptions {
  dial?: Dial;
  lookUp?: Lookup;
  getSecret?: () => string;
}

interface CallOptions {
  headers?: Record<string, string>;
  body?: string | Readable;
}

/** The relay on a temporary socket. It reaches only what `dial` connects to. */
export const startRelay = async (
  t: TestContext,
  {
    dial,
    lookUp = () => Promise.reject(new Error("No name in this test.")),
    getSecret = () => SECRET,
  }: RelayOptions = {},
) => {
  const directory = await mkdtemp(join(tmpdir(), "relay-"));
  const socketPath = join(directory, "relay.sock");
  const dialled: string[] = [];
  const logged: { level: string; line: string }[] = [];
  const logAt = (level: string) => (msg: string, fields?: object) => {
    logged.push({ level, line: `${msg} ${JSON.stringify(fields)}` });
  };
  const server = createStreamRelayServer({
    version: "1.2.3",
    getSecret,
    targets: new RelayTargets([{ network: "10.213.0.0", prefix: 16 }], () =>
      interfacesOf({
        virbr0: ["192.168.122.1/24"],
        docker0: ["172.17.0.1/16"],
      }),
    ),
    lookUp,
    log: {
      debug: logAt("debug"),
      info: logAt("info"),
      error: logAt("error"),
    },
    dial: (address, port, signal, isServer) => {
      dialled.push(`${address}:${port}`);
      if (!dial) throw new Error("Nothing to reach in this test.");
      return dial(address, port, signal, isServer);
    },
  });
  server.listen(socketPath);
  await once(server, "listening");
  t.onTestFinished(async () => {
    server.close();
    server.closeAllConnections();
    await rm(directory, { recursive: true, force: true });
  });

  const authorized = (headers: Record<string, string> = {}) => ({
    [streamRelaySecretHeader]: SECRET,
    ...headers,
  });

  const replyOf = async (response: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of response) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    return {
      status: response.statusCode,
      body: text ? (JSON.parse(text) as unknown) : null,
    };
  };

  /** Asks for raw bytes: the socket after the upgrade, or the refusal. */
  const openTcp = async (path: string, headers?: Record<string, string>) => {
    const request = httpRequest({
      socketPath,
      path,
      headers: authorized({
        connection: "Upgrade",
        upgrade: "rebroid-tcp",
        ...headers,
      }),
    });
    request.end();
    const answer = await new Promise<{
      response: IncomingMessage;
      socket?: ReturnType<typeof connect>;
    }>((resolve, reject) => {
      request.once("error", reject);
      request.once("response", (response) => resolve({ response }));
      request.once("upgrade", (response, socket, head) => {
        if (head.length > 0) socket.unshift(head);
        resolve({ response, socket: socket as ReturnType<typeof connect> });
      });
    });
    if (!answer.socket) return { refusal: await replyOf(answer.response) };
    const { socket } = answer;
    t.onTestFinished(() => void socket.destroy());
    return { socket };
  };

  return {
    dialled,
    logged,

    async call(
      method: string,
      path: string,
      { headers, body }: CallOptions = {},
    ) {
      const request = httpRequest({
        socketPath,
        method,
        path,
        headers: authorized(headers),
      });
      const answered = once(request, "response");
      // A body the relay stopped reading can still fail after the answer.
      request.on("error", () => undefined);
      if (body === undefined || typeof body === "string") request.end(body);
      else body.pipe(request);
      const [response] = (await answered) as [IncomingMessage];
      return replyOf(response);
    },

    openRdp: (address: string, headers?: Record<string, string>) =>
      openTcp(`/v1/guests/rdp?address=${encodeURIComponent(address)}`, headers),

    openRemote: (
      host: string,
      port: number | string,
      headers?: Record<string, string>,
    ) =>
      openTcp(
        `/v1/remote/tcp?host=${encodeURIComponent(host)}&port=${port}`,
        headers,
      ),

    /** As `openRemote`, where `serverPort` may also be opened on the server itself. */
    openRemoteOrServer: (
      host: string,
      port: number,
      serverPort: number | string,
    ) =>
      openTcp(
        `/v1/remote/tcp?host=${encodeURIComponent(host)}&port=${port}&serverPort=${serverPort}`,
      ),

    /** A WebSocket that is still connecting. */
    stream(headers: Record<string, string>) {
      const socket = new WebSocket(
        `ws+unix:${socketPath}:/v1/workspaces/stream`,
        { headers: authorized(headers), perMessageDeflate: false },
      );
      // Keeps an unexpected end from failing the test; what a test awaits still rejects.
      socket.on("error", () => undefined);
      t.onTestFinished(() => socket.terminate());
      return socket;
    },
  };
};

/** The refusal of a WebSocket the relay did not accept. */
export const refusalOf = async (socket: WebSocket) => {
  const [, response] = (await once(socket, "unexpected-response")) as [
    unknown,
    IncomingMessage,
  ];
  const chunks: Buffer[] = [];
  for await (const chunk of response) chunks.push(chunk as Buffer);
  return {
    status: response.statusCode,
    body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
  };
};
