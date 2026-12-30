import type { Duplex, Readable } from "node:stream";
import type { AgentConnection, Limits } from "./agent-connection";
import type { Channel } from "./connection";
import {
  AgentLinkError,
  type AgentSession,
  OperationFailedError,
} from "./types";

/** How long a console or an upload waits for its connection, which the agent opens after `calls`. */
const CHANNEL_WAIT_MS = 5_000;

/** What an agent serves that names no services: it is from before there were others. */
const DEFAULT_SERVICES = ["libvirt"];

const outcomeOf = (error: unknown): string => {
  if (error instanceof AgentLinkError) return error.kind;
  return error instanceof OperationFailedError ? "failed" : "aborted";
};

/** The connections of one agent process, from its accepted `calls` connection to that one's end. */
export class HostSession implements AgentSession {
  readonly #connections = new Map<Channel, AgentConnection>();
  readonly #waiting = new Set<() => void>();
  readonly version: string;
  readonly address: string;
  readonly services: readonly string[];
  readonly operations: ReadonlyMap<string, number> | null;
  readonly keyHash: string;
  readonly instance: string;

  constructor(
    agent: {
      keyHash: string;
      instance: string;
      version: string;
      address: string;
      services?: string[];
      operations: ReadonlyMap<string, number> | null;
    },
    readonly calls: AgentConnection,
    private readonly observe: (
      operation: string,
      outcome: string,
      seconds: number,
    ) => void,
  ) {
    this.version = agent.version;
    this.address = agent.address;
    this.services = agent.services ?? DEFAULT_SERVICES;
    this.operations = agent.operations;
    this.keyHash = agent.keyHash;
    this.instance = agent.instance;
    this.attach("calls", calls);
    calls.session.once("close", () => {
      for (const { session } of this.connections) session.destroy();
      for (const check of this.#waiting) check();
    });
  }

  get connections(): AgentConnection[] {
    return [...this.#connections.values()];
  }

  /** Uses `connection` for `channel` instead of an older one. */
  attach(channel: Channel, connection: AgentConnection): void {
    this.#connections.get(channel)?.session.destroy();
    this.#connections.set(channel, connection);
    for (const check of this.#waiting) check();
  }

  call(
    name: string,
    args: readonly unknown[],
    limits: { deadlineMs: number; signal?: AbortSignal },
  ): Promise<{ result: unknown; offsetMs: number }> {
    return this.#observed(name, () => this.calls.call(name, args, limits));
  }

  openDuplex(
    name: string,
    args: readonly unknown[],
    limits: { deadlineMs: number; signal?: AbortSignal },
  ): Promise<Duplex> {
    return this.#observed(name, async () => {
      const streams = await this.#channel("streams", limits);
      return streams.openDuplex(name, args, limits);
    });
  }

  async upload(
    name: string,
    args: readonly unknown[],
    body: Readable,
    limits: { signal?: AbortSignal },
  ): Promise<void> {
    try {
      await this.#observed(name, async () => {
        const uploads = await this.#channel("uploads", limits);
        await uploads.upload(name, args, body, limits);
      });
    } finally {
      body.destroy();
    }
  }

  watch(
    name: string,
    handlers: { frame(frame: unknown): void; closed(): void },
  ): () => void {
    return this.calls.watch(name, handlers);
  }

  async #observed<Result>(
    name: string,
    run: () => Promise<Result>,
  ): Promise<Result> {
    const startedAt = performance.now();
    let outcome = "ok";
    try {
      return await run();
    } catch (error) {
      outcome = outcomeOf(error);
      throw error;
    } finally {
      this.observe(name, outcome, (performance.now() - startedAt) / 1_000);
    }
  }

  /** The open connection for `channel`, for which it waits a limited time. */
  async #channel(
    channel: Channel,
    { signal }: Limits,
  ): Promise<AgentConnection> {
    const open = () => {
      const connection = this.#connections.get(channel);
      return connection?.isOpen ? connection : null;
    };
    if (!open() && this.calls.isOpen && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        const settle = () => {
          clearTimeout(timer);
          this.#waiting.delete(check);
          signal?.removeEventListener("abort", settle);
          resolve();
        };
        const check = () => {
          if (open() || !this.calls.isOpen) settle();
        };
        const timer = setTimeout(settle, CHANNEL_WAIT_MS);
        this.#waiting.add(check);
        signal?.addEventListener("abort", settle, { once: true });
      });
    }
    signal?.throwIfAborted();
    const connection = open();
    if (!connection) throw new AgentLinkError("not-connected");
    return connection;
  }
}
