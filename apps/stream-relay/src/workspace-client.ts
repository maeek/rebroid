import {
  request as httpRequest,
  type ClientRequest,
  type OutgoingHttpHeaders,
} from "node:http";
import { WebSocket } from "ws";
import type { Dial } from "./dial";
import { RelayError } from "./relay-error";

const WORKSPACE_PORT = 3000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
/** The origin workspaces are started with as the only allowed one. No page has it. */
const WORKSPACE_ORIGIN = "https://stream.rebroid.internal";

export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;

type WorkspaceRole = "controller" | "viewer";

interface WorkspacePost {
  address: string;
  path: string;
  headers: OutgoingHttpHeaders;
  signal: AbortSignal;
  /** Writes the body and ends the request. */
  send: (request: ClientRequest) => Promise<void>;
}

/** The Selkies server of a workspace, at an address `RelayTargets` allowed. */
export class WorkspaceClient {
  constructor(private readonly dial: Dial) {}

  /** Replaces the session tokens the workspace accepts. */
  setTokens(
    address: string,
    masterToken: string,
    tokens: Record<string, { role: WorkspaceRole }>,
    signal: AbortSignal,
  ) {
    const body = JSON.stringify(
      Object.fromEntries(
        Object.entries(tokens).map(([token, { role }]) => [
          token,
          { role, slot: null },
        ]),
      ),
    );
    return this.post({
      address,
      path: "/api/tokens",
      headers: {
        authorization: `Bearer ${masterToken}`,
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
      signal,
      send: async (request) => {
        request.end(body);
      },
    });
  }

  upload(
    address: string,
    token: string,
    path: string,
    contentLength: string | undefined,
    signal: AbortSignal,
    send: WorkspacePost["send"],
  ) {
    return this.post({
      address,
      path: "/api/upload",
      headers: {
        authorization: `Bearer ${token}`,
        "x-upload-path": path,
        ...(contentLength ? { "content-length": contentLength } : {}),
      },
      signal,
      send,
    });
  }

  /** Opens the workspace's stream. The socket is paused, so that no message is lost. */
  async openStream(
    address: string,
    token: string,
    signal: AbortSignal,
  ): Promise<WebSocket> {
    const socket = await this.dial(address, WORKSPACE_PORT, signal);
    return new Promise((resolve, reject) => {
      const stream = new WebSocket(
        `ws://${address}:${WORKSPACE_PORT}/api/websockets`,
        [
          "selkies",
          `selkies.token.${Buffer.from(token).toString("base64url")}`,
        ],
        {
          createConnection: () => socket,
          followRedirects: false,
          maxPayload: MAX_MESSAGE_BYTES,
          origin: WORKSPACE_ORIGIN,
          perMessageDeflate: false,
        },
      );
      const fail = (error: RelayError) => {
        stopWaiting();
        reject(error);
        stream.terminate();
      };
      const refused = () => fail(new RelayError("upstream_refused"));
      const timer = setTimeout(
        () => fail(new RelayError("timeout")),
        HANDSHAKE_TIMEOUT_MS,
      );
      const stopWaiting = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", refused);
      };
      signal.addEventListener("abort", refused, { once: true });
      stream.once("error", refused);
      // `terminate` reports another error; `close` follows every one.
      stream.on("error", () => undefined);
      stream.once("open", () => {
        stopWaiting();
        stream.off("error", refused);
        stream.pause();
        resolve(stream);
      });
      if (signal.aborted) refused();
    });
  }

  private async post({ address, path, headers, signal, send }: WorkspacePost) {
    const socket = await this.dial(address, WORKSPACE_PORT, signal);
    const request = httpRequest({
      createConnection: () => socket,
      host: address,
      port: WORKSPACE_PORT,
      method: "POST",
      path,
      headers,
      signal,
    });
    const answered = new Promise<number>((resolve, reject) => {
      const refused = () => reject(new RelayError("upstream_refused"));
      request.once("response", (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      request.on("error", refused);
      request.once("close", refused);
    });
    let timer: NodeJS.Timeout | undefined;
    const unanswered = send(request).then(
      () =>
        new Promise<never>((_resolve, reject) => {
          if (request.destroyed) return;
          timer = setTimeout(
            () => reject(new RelayError("timeout")),
            HANDSHAKE_TIMEOUT_MS,
          );
        }),
    );
    try {
      const status = await Promise.race([answered, unanswered]);
      if (status < 200 || status > 299)
        throw new RelayError("upstream_refused");
    } finally {
      clearTimeout(timer);
      request.destroy();
    }
  }
}
