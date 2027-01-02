import { lookup as lookupName } from "node:dns/promises";
import { isIP, type Socket } from "node:net";
import { isRemoteDesktopHost } from "../contracts/remote-desktop-values";
import type { Dial } from "./dial";
import { TargetError } from "./target-error";
import { isOneOf, type RelayTargets } from "./targets";

const LOOKUP_TIMEOUT_MS = 3_000;
/** With the lookup, less than the orchestrator waits for the relay's answer. */
const DIAL_DEADLINE_MS = 12_000;
const MAX_ANSWERS = 8;
const MAX_DIALLED = 3;

/** The addresses of a name. */
export type Lookup = (name: string) => Promise<string[]>;

/** The host's own lookup, so that names in its hosts file work. */
export const lookup: Lookup = async (name) =>
  (await lookupName(name, { all: true })).map(({ address }) => address);

/** What a host stands for: itself when it is an address. A name without an answer in time has none. */
export const addressesOf = async (
  host: string,
  lookUp: Lookup,
): Promise<string[]> => {
  if (isIP(host)) return [host];
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<string[]>((resolve) => {
    timer = setTimeout(() => resolve([]), LOOKUP_TIMEOUT_MS);
  });
  try {
    const found = lookUp(host).catch(() => []);
    return (await Promise.race([found, late])).slice(0, MAX_ANSWERS);
  } finally {
    clearTimeout(timer);
  }
};

export interface RemoteTarget {
  host: string;
  port: number;
  /** The one port that may also be opened on this server itself, or null for none. */
  serverPort: number | null;
}

interface RemoteDialOptions {
  targets: RelayTargets;
  lookUp: Lookup;
  dial: Dial;
  /** Other addresses that Rebroid's own server has, as an agent on another host knows it. */
  rebroidAddresses?: readonly string[];
}

/**
 * Connects to a host that a user chose. The addresses are checked and then
 * dialled themselves, so a name that changes its answer gains nothing. It fails
 * with `target_refused` when no address is allowed and with
 * `target_unreachable` when none connected. The problem beside it says why,
 * and names no address.
 */
export const dialRemote = async (
  { host, port, serverPort }: RemoteTarget,
  signal: AbortSignal,
  { targets, lookUp, dial, rebroidAddresses = [] }: RemoteDialOptions,
): Promise<{ address: string; socket: Socket }> => {
  if (!isRemoteDesktopHost(host)) throw new TargetError("target_refused");
  let failure = new TargetError("target_refused", "name_unknown");
  const isServerAllowed = port === serverPort;
  const allowed: string[] = [];
  for (const address of await addressesOf(host, lookUp)) {
    const problem = isOneOf(address, rebroidAddresses)
      ? "own_address"
      : targets.refusalOf(address, { isServerAllowed });
    if (problem) failure = new TargetError("target_refused", problem);
    else allowed.push(address);
  }
  const within = AbortSignal.any([
    signal,
    AbortSignal.timeout(DIAL_DEADLINE_MS),
  ]);
  for (const address of allowed.slice(0, MAX_DIALLED)) {
    if (within.aborted) {
      failure = new TargetError("target_unreachable", "timed_out");
      break;
    }
    try {
      const isServer = isServerAllowed && targets.isServer(address);
      return {
        address,
        socket: await dial(address, port, within, isServer),
      };
    } catch (error) {
      if (!(error instanceof TargetError)) throw error;
      // Dialling can still find out that an address is the host's own.
      failure =
        error.code === "target_refused"
          ? error
          : new TargetError("target_unreachable", error.problem);
    }
  }
  throw failure;
};
