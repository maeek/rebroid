import type { Duplex, Readable } from "node:stream";
import { z } from "zod";
import {
  AgentLinkError,
  type AgentSession,
  type ServedOperation,
} from "./types";

/** One schema per argument before the signal, so its length says where the signal goes. */
type Schemas = readonly z.ZodType[];

export interface ValueOperation {
  kind: "read" | "change";
  args: Schemas;
  result: z.ZodType;
  /** The result's property that holds the time of the read, by the host's clock. */
  agentTime?: string;
  /** What a remote caller waits at most. The adapter's own deadlines are shorter. */
  deadlineMs: number;
}

/** Answers with a byte stream. */
export interface DuplexOperation {
  kind: "duplex";
  args: Schemas;
  deadlineMs: number;
}

/** Sends a byte stream, which its caller ends. */
export interface UploadOperation {
  kind: "upload";
  args: Schemas;
}

/** How an adapter's operation travels to a host agent. */
export type OperationSpec = (
  ValueOperation | DuplexOperation | UploadOperation
) & {
  /**
   * Rises when the operation takes a new optional argument, because an agent
   * refuses what it does not know. 1 when left out.
   */
  revision?: number;
};

/** An adapter's method: the arguments, an upload's body, then the signal. */
type Method = (...parameters: unknown[]) => Promise<unknown>;

/** Serves `method` on the agent. `isOwn` says whether the first argument names the agent's own host. */
export const servedOperation = (
  spec: OperationSpec,
  method: Method,
  isOwn: (first: unknown) => boolean,
): ServedOperation => {
  const input: z.ZodType<unknown[]> = z
    .tuple(spec.args as [z.ZodType, ...z.ZodType[]])
    .refine((args: unknown[]) => isOwn(args[0]));
  /** Arguments the caller left out still count, so that the signal lands in its place. */
  const positional = (args: unknown[]) => spec.args.map((_, at) => args[at]);
  const { revision } = spec;
  switch (spec.kind) {
    case "duplex":
      return {
        kind: "duplex",
        revision,
        input,
        open: async (args, signal) => {
          const opened = await method(...positional(args), signal);
          return (opened as { stream: Duplex }).stream;
        },
      };
    case "upload":
      return {
        kind: "upload",
        revision,
        input,
        receive: (args, body, signal) =>
          method(...positional(args), body, signal),
      };
    default:
      return {
        kind: spec.kind,
        revision,
        input,
        run: (args, signal) => method(...positional(args), signal),
      };
  }
};

/** Sets every `hostId` in a parsed result, whatever the agent wrote there. */
export const claimForHost = (value: unknown, hostId: string): void => {
  if (typeof value !== "object" || value === null) return;
  if ("hostId" in value) value.hostId = hostId;
  for (const part of Object.values(value)) claimForHost(part, hostId);
};

/** The method that calls operation `name` on a host's agent. */
export const calledOperation = ({
  name,
  spec,
  sessionOf,
  claim,
  errorOf,
}: {
  name: string;
  spec: OperationSpec;
  /** Throws while the host is not connected. */
  sessionOf(): AgentSession;
  /** Makes a parsed result the host's own, whatever the agent wrote there. */
  claim(value: unknown): void;
  /** The adapter's own error for a failure of the link or of the operation. */
  errorOf(error: unknown, spec: OperationSpec): unknown;
}): Method => {
  const callValue = async (
    session: AgentSession,
    { result: schema, agentTime, deadlineMs }: ValueOperation,
    args: unknown[],
    signal: AbortSignal | undefined,
  ): Promise<unknown> => {
    const options = { deadlineMs, signal };
    const { result, offsetMs } = await session.call(name, args, options);
    const parsed = schema.safeParse(result);
    if (!parsed.success) throw new AgentLinkError("unusable");
    claim(parsed.data);
    if (agentTime && parsed.data) {
      (parsed.data as Record<string, number>)[agentTime] += offsetMs;
    }
    return parsed.data;
  };

  return async (...parameters) => {
    const args = parameters.slice(0, spec.args.length);
    const rest = parameters.slice(spec.args.length);
    const signal = rest.at(spec.kind === "upload" ? 1 : 0) as
      AbortSignal | undefined;
    signal?.throwIfAborted();
    const session = sessionOf();
    try {
      switch (spec.kind) {
        case "duplex": {
          const options = { deadlineMs: spec.deadlineMs, signal };
          const stream = await session.openDuplex(name, args, options);
          return { stream, transport: "agent" };
        }
        case "upload":
          await session.upload(name, args, rest[0] as Readable, { signal });
          return undefined;
        default:
          return await callValue(session, spec, args, signal);
      }
    } catch (error) {
      signal?.throwIfAborted();
      throw errorOf(error, spec);
    }
  };
};

type Same<Left, Right> =
  (<T>() => T extends Left ? 1 : 2) extends <T>() => T extends Right ? 1 : 2
    ? true
    : false;

/**
 * Declares the schema of the contract type `T`. It compiles only when the
 * schema's output is that type exactly: a field or a value of an enum that is
 * missing on one side is an error here, not a failed call on a user's host.
 */
export const schemaOf =
  <T>() =>
  <Schema extends z.ZodType>(
    schema: Schema &
      (Same<T, z.output<Schema>> extends true
        ? unknown
        : { differs: z.output<Schema> }),
  ): z.ZodType<T> =>
    schema as unknown as z.ZodType<T>;
