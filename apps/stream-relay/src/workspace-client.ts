import {
  request as httpRequest,
  type ClientRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
} from "node:http";
import { WebSocket } from "ws";
import type { Dial } from "./dial";
import { RelayError, type RelayErrorCode } from "./relay-error";

const WORKSPACE_PORT = 3000;
const HANDSHAKE_TIMEOUT_MS = 10_000;
/** How long an answer that has begun may stand still. */
const STALLED_AFTER_MS = 2 * 60_000;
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

/** The path below `/api/files/`, one segment at a time, so that a name cannot add to the address. */
const fileUrl = (path: string) =>
  `/api/files/${path.split("/").map(encodeURIComponent).join("/")}`;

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

  /** A PNG of the workspace's screen. */
  screenshot(address: string, token: string, signal: AbortSignal) {
    return this.get(address, token, "/api/screenshot", signal);
  }

  /** The entries of a folder below the one the workspace shares, as JSON. */
  files(address: string, token: string, path: string, signal: AbortSignal) {
    const query = new URLSearchParams({ path });
    return this.get(
      address,
      token,
      `/api/file-manager/browse?${query}`,
      signal,
    );
  }

  file(address: string, token: string, path: string, signal: AbortSignal) {
    return this.get(address, token, fileUrl(path), signal);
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

  /** Resolves once the workspace answered 200, with the body still to read. */
  private async get(
    address: string,
    token: string,
    path: string,
    signal: AbortSignal,
  ): Promise<IncomingMessage> {
    const socket = await this.dial(address, WORKSPACE_PORT, signal);
    return new Promise((resolve, reject) => {
      const request = httpRequest({
        createConnection: () => socket,
        host: address,
        port: WORKSPACE_PORT,
        path,
        headers: { authorization: `Bearer ${token}` },
        signal,
      });
      const fail = (code: RelayErrorCode) => {
        clearTimeout(timer);
        reject(new RelayError(code));
        request.destroy();
      };
      const timer = setTimeout(() => fail("timeout"), HANDSHAKE_TIMEOUT_MS);
      // Also follows an end of the signal.
      request.on("error", () => fail("upstream_refused"));
      request.once("response", (response) => {
        if (response.statusCode === 200) {
          clearTimeout(timer);
          request.setTimeout(STALLED_AFTER_MS, () => request.destroy());
          resolve(response);
          return;
        }
        // A folder asked for as a file is moved to its listing.
        const missing =
          response.statusCode === 404 || response.statusCode === 301;
        fail(missing ? "not_found" : "upstream_refused");
      });
      request.end();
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
