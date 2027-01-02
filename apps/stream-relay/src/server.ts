import { timingSafeEqual } from "node:crypto";
import {
  createServer,
  STATUS_CODES,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream/promises";
import { streamRelaySecretHeader } from "@rebroid/core/access/headers";
import { workspaceInputSchema } from "@rebroid/core/contracts/workspace-input";
import { dial as dialDirectly, type Dial } from "@rebroid/core/relay/dial";
import { RelayError } from "@rebroid/core/relay/relay-error";
import {
  dialRemote,
  lookup,
  type Lookup,
} from "@rebroid/core/relay/remote-target";
import type { RelayTargets } from "@rebroid/core/relay/targets";
import {
  MAX_MESSAGE_BYTES,
  WorkspaceClient,
} from "@rebroid/core/relay/workspace-client";
import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
import type { RelayLog } from "./log";
import { relayBytes } from "./relay-bytes";
import { failureReply, InvalidRequestError, type Reply } from "./relay-error";
import { relayMessages } from "./relay-messages";
import {
  MAX_UPLOAD_BYTES,
  sendUploadBody,
  uploadTooLarge,
} from "./upload-body";
import { WaitingCaller } from "./waiting-caller";

const RDP_PORT = 3389;
const REMOTE_PATH = "/v1/remote/tcp";
/** Connections to hosts that users chose cannot take the places of the others. */
const MAX_STREAMS = { machines: 128, remote: 64 };
const MAX_HEADER_BYTES = 64 * 1024;
/** A table of tokens or one input. */
const MAX_JSON_BODY_BYTES = 64 * 1024;
/** The longest path of a file, when each of its bytes is percent-encoded. */
const MAX_UPLOAD_PATH_LENGTH = 3 * 4_096;
const MAX_FILE_PATH_LENGTH = 4_096;
/** A full upload over a slow connection fits. */
const REQUEST_TIMEOUT_MS = 15 * 60_000;

const targetAddressHeader = "x-target-address";
const sessionTokenHeader = "x-session-token";
const uploadPathHeader = "x-upload-path";

/** Printable ASCII without spaces, which a bearer header can carry. */
const tokenSchema = z.string().regex(/^[\x21-\x7e]{1,512}$/);

const tokensBodySchema = z.object({
  address: z.string(),
  masterToken: tokenSchema,
  tokens: z.record(
    tokenSchema,
    z.object({
      role: z.enum(["controller", "viewer"]),
      holdsInput: z.boolean().optional(),
    }),
  ),
});

interface StreamRelayServerOptions {
  version: string;
  getSecret: () => string;
  targets: RelayTargets;
  log: RelayLog;
  dial?: Dial;
  lookUp?: Lookup;
}

const unknownRoute = () => new InvalidRequestError(404, "Not found.");

const headerOf = (request: IncomingMessage, name: string) => {
  const value = request.headers[name];
  return typeof value === "string" ? value : "";
};

const sessionTokenOf = (request: IncomingMessage) => {
  const token = tokenSchema.safeParse(headerOf(request, sessionTokenHeader));
  if (!token.success)
    throw new InvalidRequestError(400, "Invalid session token.");
  return token.data;
};

const hasControlCharacter = (value: string) =>
  [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });

const portOf = (value: string | null) => {
  const port = /^[1-9]\d{0,4}$/.test(value ?? "") ? Number(value) : 0;
  if (port < 1 || port > 65_535)
    throw new InvalidRequestError(400, "Invalid port.");
  return port;
};

/** The path as the browser sent it: percent-encoded, so encoded control characters count too. */
const uploadPathOf = (request: IncomingMessage) => {
  const path = headerOf(request, uploadPathHeader);
  if (
    !path ||
    path.length > MAX_UPLOAD_PATH_LENGTH ||
    hasControlCharacter(path) ||
    /%(?:[01][\da-f]|7f)/i.test(path)
  )
    throw new InvalidRequestError(400, "Invalid upload path.");
  return path;
};

/** A path below the folder a workspace shares. Without one, the folder itself. */
const filePathOf = (query: string) => {
  const path = new URLSearchParams(query).get("path") ?? "";
  if (
    path.length > MAX_FILE_PATH_LENGTH ||
    hasControlCharacter(path) ||
    path.split("/").some((name) => name === "." || name === "..")
  )
    throw new InvalidRequestError(400, "Invalid file path.");
  return path;
};

async function readJsonBody<Body>(
  request: IncomingMessage,
  schema: z.ZodType<Body>,
  refusal: string,
): Promise<Body> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.byteLength;
    if (bytes > MAX_JSON_BODY_BYTES) {
      request.resume();
      throw new InvalidRequestError(413, "Request body is too large.");
    }
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InvalidRequestError(400, "Invalid JSON body.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new InvalidRequestError(400, refusal);
  return parsed.data;
}

const answer = (response: ServerResponse, { status, body }: Reply) => {
  if (body === undefined) {
    response.writeHead(status).end();
    return;
  }
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
};

const refuseUpgrade = (socket: Duplex, { status, body }: Reply) => {
  const payload = JSON.stringify(body);
  socket.once("finish", () => socket.destroy());
  socket.end(
    [
      `HTTP/1.1 ${status} ${STATUS_CODES[status]}`,
      "Connection: close",
      "Content-Type: application/json",
      `Content-Length: ${Buffer.byteLength(payload)}`,
      "",
      payload,
    ].join("\r\n"),
  );
};

export const createStreamRelayServer = ({
  version,
  getSecret,
  targets,
  log,
  dial = dialDirectly,
  lookUp = lookup,
}: StreamRelayServerOptions) => {
  const workspaces = new WorkspaceClient(dial, (...of) => new WebSocket(...of));
  const callers = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false,
  });
  const streams = { machines: 0, remote: 0 };

  /** Takes one of the stream places of a share. The returned function frees it. */
  const takePlace = (share: keyof typeof MAX_STREAMS) => {
    if (streams[share] >= MAX_STREAMS[share]) throw new RelayError("busy");
    streams[share] += 1;
    let taken = true;
    return () => {
      if (taken) streams[share] -= 1;
      taken = false;
    };
  };

  const authorize = (request: IncomingMessage) => {
    const provided = Buffer.from(headerOf(request, streamRelaySecretHeader));
    const expected = Buffer.from(getSecret());
    if (
      expected.length === 0 ||
      expected.length !== provided.length ||
      !timingSafeEqual(expected, provided)
    )
      throw new InvalidRequestError(401, "Unauthorized.");
  };

  const failure = (error: unknown): Reply => {
    const reply = failureReply(error);
    if (reply) {
      log.debug("Refused a request.", {
        status: reply.status,
        reason: error instanceof Error ? error.message : undefined,
      });
      return reply;
    }
    log.error("A request failed.", { err: error });
    return { status: 500, body: { message: "The request failed." } };
  };

  const setWorkspaceTokens = async (
    request: IncomingMessage,
    signal: AbortSignal,
  ) => {
    const { address, masterToken, tokens } = await readJsonBody(
      request,
      tokensBodySchema,
      "Invalid tokens.",
    );
    const workspace = targets.workspace(address);
    await workspaces.setTokens(workspace, masterToken, tokens, signal);
  };

  const uploadToWorkspace = async (
    request: IncomingMessage,
    signal: AbortSignal,
  ) => {
    const address = targets.workspace(headerOf(request, targetAddressHeader));
    const token = sessionTokenOf(request);
    const path = uploadPathOf(request);
    const contentLength = request.headers["content-length"];
    if (Number(contentLength ?? 0) > MAX_UPLOAD_BYTES) throw uploadTooLarge();
    const freePlace = takePlace("machines");
    try {
      await workspaces.upload(
        address,
        token,
        path,
        contentLength,
        signal,
        (workspace) => sendUploadBody(request, workspace),
      );
    } finally {
      freePlace();
    }
  };

  const sendInputToWorkspace = async (
    request: IncomingMessage,
    signal: AbortSignal,
  ) => {
    const address = targets.workspace(headerOf(request, targetAddressHeader));
    const token = sessionTokenOf(request);
    const input = await readJsonBody(
      request,
      workspaceInputSchema,
      "Invalid input.",
    );
    const freePlace = takePlace("machines");
    try {
      await workspaces.input(address, token, input, signal);
    } finally {
      freePlace();
    }
  };

  /** What a workspace shows of itself: its screen, a folder or a file. Null when the route is none of these. */
  const readerOf = (path: string, query: string) => {
    if (path === "/v1/workspaces/screenshot")
      return (...of: [string, string, AbortSignal]) =>
        workspaces.screenshot(...of);
    if (path !== "/v1/workspaces/files" && path !== "/v1/workspaces/file")
      return null;
    const file = filePathOf(query);
    return (address: string, token: string, signal: AbortSignal) =>
      path === "/v1/workspaces/files"
        ? workspaces.files(address, token, file, signal)
        : workspaces.file(address, token, file, signal);
  };

  /** Copies what the workspace answers, whatever type it says it has. */
  const readFromWorkspace = async (
    read: NonNullable<ReturnType<typeof readerOf>>,
    request: IncomingMessage,
    response: ServerResponse,
    signal: AbortSignal,
  ) => {
    const address = targets.workspace(headerOf(request, targetAddressHeader));
    const token = sessionTokenOf(request);
    const freePlace = takePlace("machines");
    try {
      const body = await read(address, token, signal);
      const length = body.headers["content-length"];
      response.writeHead(200, {
        "content-type": "application/octet-stream",
        ...(length && { "content-length": length }),
      });
      try {
        await pipeline(body, response);
      } catch {
        // One end broke off, which closed the other. The answer has begun, so nothing can say so.
      }
    } finally {
      freePlace();
    }
  };

  /** Null when the response is already written. */
  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
    signal: AbortSignal,
  ): Promise<Reply | null> => {
    const route = `${request.method} ${request.url}`;
    if (route === "GET /v1/health")
      return { status: 200, body: { ok: true, version } };
    authorize(request);
    const [path, query = ""] = (request.url ?? "").split("?", 2);
    const read = request.method === "GET" ? readerOf(path, query) : null;
    if (read) {
      await readFromWorkspace(read, request, response, signal);
      return null;
    }
    if (route === "PUT /v1/workspaces/tokens")
      await setWorkspaceTokens(request, signal);
    else if (route === "POST /v1/workspaces/upload")
      await uploadToWorkspace(request, signal);
    else if (route === "POST /v1/workspaces/input")
      await sendInputToWorkspace(request, signal);
    else throw unknownRoute();
    return { status: 204 };
  };

  /** Answers the upgrade and copies bytes until either end closes. */
  const joinTcp = (
    caller: WaitingCaller,
    target: Socket,
    kind: "guest" | "remote host",
    address: string,
    freePlace: () => void,
  ) => {
    const early = caller.release();
    caller.socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: rebroid-tcp\r\n\r\n",
    );
    if (early.length > 0) target.write(early);
    log.debug(`Opened a connection to a ${kind}.`, { address });
    relayBytes(caller.socket, target, () => {
      freePlace();
      log.debug(`Closed a connection to a ${kind}.`, { address });
    });
  };

  const openGuestRdp = async (
    query: string,
    caller: WaitingCaller,
    freePlace: () => void,
  ) => {
    const address = targets.guest(
      new URLSearchParams(query).get("address") ?? "",
    );
    const guest = await dial(address, RDP_PORT, caller.signal);
    joinTcp(caller, guest, "guest", address, freePlace);
  };

  const openRemote = async (
    query: string,
    caller: WaitingCaller,
    freePlace: () => void,
  ) => {
    const parameters = new URLSearchParams(query);
    const serverPort = parameters.get("serverPort");
    const { address, socket } = await dialRemote(
      {
        host: parameters.get("host") ?? "",
        port: portOf(parameters.get("port")),
        serverPort: serverPort === null ? null : portOf(serverPort),
      },
      caller.signal,
      { targets, lookUp, dial },
    );
    joinTcp(caller, socket, "remote host", address, freePlace);
  };

  const acceptWebSocket = (request: IncomingMessage, caller: WaitingCaller) =>
    new Promise<WebSocket>((resolve, reject) => {
      const early = caller.release();
      // `handleUpgrade` answers an invalid handshake itself and closes the socket.
      caller.socket.once("close", () =>
        reject(new InvalidRequestError(400, "Invalid WebSocket handshake.")),
      );
      callers.handleUpgrade(request, caller.socket, early, resolve);
    });

  const openWorkspaceStream = async (
    request: IncomingMessage,
    caller: WaitingCaller,
    freePlace: () => void,
  ) => {
    const address = targets.workspace(headerOf(request, targetAddressHeader));
    const token = sessionTokenOf(request);
    const workspace = await workspaces.openStream(
      address,
      token,
      caller.signal,
    );
    let accepted: WebSocket;
    try {
      accepted = await acceptWebSocket(request, caller);
    } catch (error) {
      workspace.terminate();
      throw error;
    }
    log.debug("Opened a stream to a workspace.", { address });
    relayMessages(accepted, workspace, () => {
      freePlace();
      log.debug("Closed a stream to a workspace.", { address });
    });
  };

  const handleUpgrade = async (
    request: IncomingMessage,
    caller: WaitingCaller,
  ) => {
    authorize(request);
    const [path, query = ""] = (request.url ?? "").split("?", 2);
    const protocol = request.headers.upgrade?.toLowerCase();
    const route = `${request.method} ${path} ${protocol}`;
    const freePlace = takePlace(path === REMOTE_PATH ? "remote" : "machines");
    try {
      if (route === "GET /v1/guests/rdp rebroid-tcp")
        await openGuestRdp(query, caller, freePlace);
      else if (route === `GET ${REMOTE_PATH} rebroid-tcp`)
        await openRemote(query, caller, freePlace);
      else if (route === "GET /v1/workspaces/stream websocket")
        await openWorkspaceStream(request, caller, freePlace);
      else throw unknownRoute();
    } catch (error) {
      freePlace();
      throw error;
    }
  };

  const server = createServer(
    { maxHeaderSize: MAX_HEADER_BYTES },
    (request, response) => {
      const left = new AbortController();
      response.once("close", () => left.abort());
      handleRequest(request, response, left.signal)
        .catch((error: unknown) => {
          // The caller left before its request was complete.
          if (request.destroyed && !request.complete) return null;
          return failure(error);
        })
        .then((reply) => {
          if (response.writableFinished) return;
          if (reply && !left.signal.aborted) answer(response, reply);
          else response.destroy();
        })
        .catch((error: unknown) => {
          log.error("Could not answer a request.", { err: error });
          response.destroy();
        });
    },
  );
  server.on("upgrade", (request, socket, head) => {
    const caller = new WaitingCaller(socket, head);
    handleUpgrade(request, caller).catch((error: unknown) => {
      if (caller.signal.aborted || socket.destroyed) socket.destroy();
      else refuseUpgrade(socket, failure(error));
    });
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  return server;
};
