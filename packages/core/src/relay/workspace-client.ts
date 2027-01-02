import {
  request as httpRequest,
  type ClientRequest,
  type IncomingMessage,
  type OutgoingHttpHeaders,
} from "node:http";
import { Socket } from "node:net";
import type { Duplex } from "node:stream";
import { workspaceStreamPort } from "../container-workspaces/container";
import type { WorkspaceInput } from "../contracts/workspace-input";
import { RelayError, type RelayErrorCode } from "./relay-error";
import { selkiesActionOf } from "./selkies-action";

const HANDSHAKE_TIMEOUT_MS = 10_000;
/** How long an answer that has begun may stand still. */
const STALLED_AFTER_MS = 2 * 60_000;
/** The answer to an input is a few short fields. */
const MAX_INPUT_ANSWER_BYTES = 64 * 1024;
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
  /** Reads the body of a success, and throws when it says that nothing came of it. */
  readAnswer?: (response: IncomingMessage) => Promise<void>;
  /** What a refusal means here, where it is not only a refusal. */
  refusals?: Partial<Record<number, RelayErrorCode>>;
}

/** Selkies answers 200 also when it could not do what it was asked, and then says so in `error`. */
const assertInputDone = async (response: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let bytes = 0;
  let answer: unknown;
  try {
    for await (const chunk of response as AsyncIterable<Buffer>) {
      bytes += chunk.byteLength;
      if (bytes > MAX_INPUT_ANSWER_BYTES)
        throw new RelayError("upstream_refused");
      chunks.push(chunk);
    }
    answer = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RelayError("upstream_refused");
  }
  if (typeof answer !== "object" || answer === null || "error" in answer)
    throw new RelayError("upstream_refused");
};

/** The path below `/api/files/`, one segment at a time, so that a name cannot add to the address. */
const fileUrl = (path: string) =>
  `/api/files/${path.split("/").map(encodeURIComponent).join("/")}`;

/** Connects to the Selkies server of the workspace at an address. */
type WorkspaceDial = (
  address: string,
  port: number,
  signal: AbortSignal,
) => Promise<Duplex>;

/** What this needs of a WebSocket, as the `ws` package has it. */
interface StreamSocket {
  on(event: string, listener: (...of: unknown[]) => void): unknown;
  once(event: string, listener: (...of: unknown[]) => void): unknown;
  off(event: string, listener: (...of: unknown[]) => void): unknown;
  pause(): void;
  terminate(): void;
}

/** Makes a WebSocket over a connection. Each app brings its own `ws`, which the web console has no use for. */
type OpenSocket<Socket> = (
  url: string,
  protocols: string[],
  options: {
    createConnection: () => Duplex;
    followRedirects: false;
    maxPayload: number;
    origin: string;
    perMessageDeflate: false;
  },
) => Socket;

/**
 * The Selkies server of a workspace. The stream relay reaches it at an address
 * that `RelayTargets` allowed, and the orchestrator through the agent of
 * another host.
 */
export class WorkspaceClient<Stream extends StreamSocket> {
  constructor(
    private readonly dial: WorkspaceDial,
    private readonly openSocket: OpenSocket<Stream>,
  ) {}

  /**
   * Replaces the session tokens the workspace accepts. While one of them holds
   * the input, no other stream can use the mouse and keyboard.
   */
  setTokens(
    address: string,
    masterToken: string,
    tokens: Record<string, { role: WorkspaceRole; holdsInput?: boolean }>,
    signal: AbortSignal,
  ) {
    const body = JSON.stringify(
      Object.fromEntries(
        Object.entries(tokens).map(([token, { role, holdsInput }]) => [
          token,
          { role, slot: null, ...(holdsInput && { mk_control: true }) },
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

  /**
   * Does one input on the workspace's screen and resolves when it is done. It
   * fails with `not_found` in a workspace that takes no input with this token.
   */
  async input(
    address: string,
    token: string,
    input: WorkspaceInput,
    signal: AbortSignal,
  ) {
    const body = JSON.stringify(selkiesActionOf(input));
    await this.post({
      address,
      path: "/api/computer-use",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
      signal,
      send: async (request) => {
        request.end(body);
      },
      readAnswer: assertInputDone,
      refusals: { 401: "not_found", 404: "not_found", 503: "busy" },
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
  ): Promise<Stream> {
    const socket = await this.dial(address, workspaceStreamPort, signal);
    return new Promise((resolve, reject) => {
      const stream = this.openSocket(
        `ws://${address}:${workspaceStreamPort}/api/websockets`,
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
    const socket = await this.dial(address, workspaceStreamPort, signal);
    return new Promise((resolve, reject) => {
      const request = httpRequest({
        createConnection: () => socket,
        host: address,
        port: workspaceStreamPort,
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
          // The link to an agent, which is no socket, ends by itself when it breaks.
          if (socket instanceof Socket)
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

  private async post({
    address,
    path,
    headers,
    signal,
    send,
    readAnswer,
    refusals = {},
  }: WorkspacePost) {
    const socket = await this.dial(address, workspaceStreamPort, signal);
    const request = httpRequest({
      createConnection: () => socket,
      host: address,
      port: workspaceStreamPort,
      method: "POST",
      path,
      headers,
      signal,
    });
    const answered = new Promise<number>((resolve, reject) => {
      const refused = () => reject(new RelayError("upstream_refused"));
      request.once("response", (response) => {
        const status = response.statusCode ?? 0;
        if (readAnswer && status === 200) {
          readAnswer(response).then(() => resolve(status), reject);
          return;
        }
        response.resume();
        resolve(status);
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
        throw new RelayError(refusals[status] ?? "upstream_refused");
    } finally {
      clearTimeout(timer);
      request.destroy();
    }
  }
}
