import type { WebSocket } from "ws";
import type { Duplex, Readable } from "node:stream";
import type { z } from "zod";

export interface AgentHello {
  protocol: number;
  /** REBROID_VERSION, `/^[0-9A-Za-z.+-]{1,64}$/`. */
  version: string;
  /** A uuid, new per process. A secret between the two ends: it is never logged. */
  instance: string;
  /** The names of what it serves. Agents from before there were several send none. */
  services?: string[];
}

/**
 * The reply to `agent.describe`. Agents up to v1.0.0 do not know the question.
 * It is not part of the hello, which older orchestrators refuse above 1 KiB.
 */
export interface AgentDescription {
  /** The revision of each operation the agent serves, by its full wire name. */
  operations: Record<string, number>;
}

export type WireError = {
  type: string;
  message: string;
  [field: string]: string | null;
};

/** A failure of the link itself. The adapter maps it to its own errors. */
export class AgentLinkError extends Error {
  override name = "AgentLinkError";

  constructor(
    readonly kind:
      | "not-connected"
      | "lost"
      | "timeout"
      | "unsupported"
      | "rejected"
      | "unusable",
  ) {
    super(`The agent link failed: ${kind}.`);
  }
}

/** Reply 422: the operation ran on the agent and failed. */
export class OperationFailedError extends Error {
  override name = "OperationFailedError";

  constructor(readonly wire: WireError) {
    super(wire.message);
  }
}

export type AgentLog = Record<
  "debug" | "info" | "warn" | "error",
  (message: string, fields?: Record<string, unknown>) => void
>;

// ---- what an agent serves ----

export type ServedOperation = {
  /** 1 when left out. See `OperationSpec`. */
  revision?: number;
} & (
  | {
      kind: "read" | "change";
      input: z.ZodType<unknown[]>;
      run(args: unknown[], signal: AbortSignal): Promise<unknown>;
    }
  | {
      kind: "duplex";
      input: z.ZodType<unknown[]>;
      open(args: unknown[], signal: AbortSignal): Promise<Duplex>;
    }
  | {
      kind: "upload";
      input: z.ZodType<unknown[]>;
      receive(
        args: unknown[],
        body: Readable,
        signal: AbortSignal,
      ): Promise<unknown>;
    }
  | {
      kind: "feed";
      feed(send: (frame: object) => void, signal: AbortSignal): void;
    }
);

export interface AgentService {
  /** Lets the orchestrator ask what an agent serves. `/^[a-z][a-z-]{0,31}$/`. */
  readonly name: string;
  /** The key is the full wire name, such as `libvirt.machineLifecycle.start`. */
  operations: Readonly<Record<string, ServedOperation>>;
  encodeError(error: unknown, operation: string): WireError;
}

// ---- agent side ----

export interface AgentIdentity {
  certificate: string;
  ca: string;
  privateKey: string;
  address: string;
  tokenHash: string;
}

// ---- orchestrator side ----

export type AgentStatus =
  | { status: "not-enrolled" }
  /** Enrolled; the first 35 s after `accept`. */
  | { status: "connecting" }
  | { status: "disconnected" }
  | { status: "incompatible" }
  | { status: "link-unavailable" }
  | {
      status: "connected";
      session: AgentSession;
      duplicate: { at: Date; address: string } | null;
    };

/** Why a new agent does not get its host: it cannot serve it yet, or it is the agent of another machine. */
export type NewAgentProblem = "not-ready" | "other-host";
export interface NewAgentRefusal {
  reason: NewAgentProblem | "incompatible";
  at: Date;
  address: string;
}
/** Asked before a new agent takes its host over. Until then the host stays as it is. */
export type NewAgentCheck = (
  session: AgentSession,
) => Promise<NewAgentProblem | null>;

/** The open WebSocket of an agent. */
export type AgentWebSocket = WebSocket;

export interface AgentAccess {
  /**
   * Lets this host's agent in until the returned function is called. The
   * listener gets the current status at once, and `connected` again, with the
   * same session, when a duplicate was refused.
   */
  accept(
    hostId: string,
    listener: (status: AgentStatus) => void,
    checkNewAgent?: NewAgentCheck,
  ): () => void;
}

export interface AgentSession {
  readonly version: string;
  readonly address: string;
  /** The names of the agent's services. */
  readonly services: readonly string[];
  /** The revision of each operation it serves. Null for an agent that cannot say. */
  readonly operations: ReadonlyMap<string, number> | null;
  /** Resolves with the raw result and the clock offset `Date.now() - rebroid-now`. */
  call(
    name: string,
    args: readonly unknown[],
    options: { deadlineMs: number; signal?: AbortSignal },
  ): Promise<{ result: unknown; offsetMs: number }>;
  openDuplex(
    name: string,
    args: readonly unknown[],
    options: { deadlineMs: number; signal?: AbortSignal },
  ): Promise<Duplex>;
  upload(
    name: string,
    args: readonly unknown[],
    body: Readable,
    options: { signal?: AbortSignal },
  ): Promise<void>;
  watch(
    name: string,
    handlers: { frame(frame: unknown): void; closed(): void },
  ): () => void;
}

export interface AgentLink extends AgentAccess {
  /** Takes over a WebSocket opened at `AGENT_PATH`. `address` is where it comes from. */
  receive(webSocket: AgentWebSocket, address: string): void;
  /** Reads the host's record again and closes sessions it no longer allows: after a new token or a removal. */
  refresh(hostId: string): void;
  close(): Promise<void>;
}

/** The stored agent identities. The orchestrator implements it over `host_agents`. */
export interface AgentDirectory {
  /** `enrolmentKeyHash` is null once its time is over. */
  find(hostId: string): Promise<{
    keyHash: string | null;
    enrolmentKeyHash: string | null;
  } | null>;
  /** Atomic. Records `keyHash` as the key that used the token. Null when the token cannot be used by this key. */
  claimToken(
    secretHash: string,
    keyHash: string,
  ): Promise<{ hostId: string } | null>;
  /** Makes the enrolment key the host's key and clears the token. False when it is no longer the enrolment key. */
  promote(hostId: string, keyHash: string): Promise<boolean>;
}

export interface AgentLinkObserver {
  call(
    hostId: string,
    operation: string,
    outcome: string,
    seconds: number,
  ): void;
  refused(reason: string): void;
  /** An agent with a valid claim did not get its host. The claim stays open. */
  newAgentRefused?(hostId: string, refusal: NewAgentRefusal): void;
}
