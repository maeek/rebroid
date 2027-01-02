import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AgentLog,
  type AgentService,
  servedOperation,
} from "@rebroid/agent-protocol";
import {
  REMOTE_SERVICE,
  REMOTE_TARGET_ERROR,
  remoteServiceOperations,
  type RemoteTargetFailure,
} from "@rebroid/core/relay/agent-operations";
import { dial, type Dial } from "@rebroid/core/relay/dial";
import {
  addressesOf,
  dialRemote,
  lookup,
  type Lookup,
} from "@rebroid/core/relay/remote-target";
import { TargetError } from "@rebroid/core/relay/target-error";
import { RelayTargets } from "@rebroid/core/relay/targets";

const readNumber = (path: string) => {
  try {
    return Number(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
};

/**
 * Whether this process is in a container with a network of its own: each of
 * its interfaces is then one end of a pair whose other end is elsewhere. A
 * host has at least one that is not, such as the bridge of its containers.
 */
export const hasContainerNetwork = (
  interfaces = "/sys/class/net",
  isInContainer = () =>
    existsSync("/.dockerenv") || existsSync("/run/.containerenv"),
): boolean => {
  if (!isInContainer()) return false;
  let names: string[];
  try {
    names = readdirSync(interfaces).filter((name) => name !== "lo");
  } catch {
    return true;
  }
  return names.every((name) => {
    const index = readNumber(join(interfaces, name, "ifindex"));
    const peer = readNumber(join(interfaces, name, "iflink"));
    return index === null || peer === null || index !== peer;
  });
};

const hostOf = (origin: string): string | null => {
  try {
    // An IPv6 address is in brackets.
    return new URL(origin).hostname.replace(/^\[|\]$/g, "");
  } catch {
    return null;
  }
};

interface RemoteDesktopsOptions {
  hostId: string;
  /** The origin where the agent reaches Rebroid. */
  rebroid: string;
  log: AgentLog;
  targets?: RelayTargets;
  lookUp?: Lookup;
  dial?: Dial;
  isIsolated?: () => boolean;
}

class NotOnHostNetworkError extends Error {}

/**
 * The addresses of Rebroid's server. When a lookup gives none, the last ones
 * still count, and before any is known it fails: nothing could be told from
 * Rebroid's server then.
 */
const rebroidAddressesOf = (origin: string, lookUp: Lookup) => {
  const host = hostOf(origin);
  let known: string[] = [];
  return async (): Promise<string[]> => {
    const found = host ? await addressesOf(host, lookUp) : [];
    if (found.length > 0) known = found;
    if (known.length === 0)
      throw new Error("The addresses of Rebroid's server are not known.");
    return known;
  };
};

const failureOf = (error: unknown): RemoteTargetFailure => {
  const type = REMOTE_TARGET_ERROR;
  if (error instanceof TargetError)
    return { type, code: error.code, problem: error.problem ?? null };
  return {
    type,
    code:
      error instanceof NotOnHostNetworkError
        ? "not_on_host_network"
        : "target_unreachable",
    problem: null,
  };
};

/**
 * Connects to computers on this host's network, as the stream relay does on
 * Rebroid's own. It refuses the same addresses, and those of Rebroid's server,
 * which has rules of its own. It only carries bytes: who signs in where is up
 * to the two ends.
 */
export const remoteDesktopsService = ({
  hostId,
  rebroid,
  log,
  targets = new RelayTargets([]),
  lookUp = lookup,
  dial: connect = dial,
  isIsolated = hasContainerNetwork,
}: RemoteDesktopsOptions): AgentService => {
  const rebroidAddresses = rebroidAddressesOf(rebroid, lookUp);
  const open = async (
    _host: string,
    host: string,
    port: number,
    signal: AbortSignal,
  ) => {
    // There it cannot tell which addresses are its host's own.
    if (isIsolated()) throw new NotOnHostNetworkError();
    const { socket } = await dialRemote(
      { host, port, serverPort: null },
      signal,
      {
        targets,
        lookUp,
        dial: connect,
        rebroidAddresses: await rebroidAddresses(),
      },
    );
    return { stream: socket };
  };
  const name = "remote.connect";
  return {
    name: REMOTE_SERVICE,
    operations: {
      [name]: servedOperation(
        remoteServiceOperations[name],
        open as (...args: unknown[]) => Promise<unknown>,
        (first) => first === hostId,
      ),
    },
    encodeError: (error) => {
      const failure = failureOf(error);
      // Without the address: the log of a host is not for what people open.
      log.debug("A remote desktop was not reached", {
        code: failure.code,
        problem: failure.problem,
      });
      return { ...failure, message: "The computer was not reached." };
    },
  };
};
