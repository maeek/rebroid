import { lookup as lookupName } from "node:dns/promises";
import { isIP, type Socket } from "node:net";
import { isRemoteDesktopHost } from "@rebroid/core/contracts/remote-desktop-values";
import type { Dial } from "./dial";
import { RelayError } from "./relay-error";
import type { RelayTargets } from "./targets";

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
const addressesOf = async (host: string, lookUp: Lookup): Promise<string[]> => {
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

interface RemoteDialOptions {
  targets: RelayTargets;
  lookUp: Lookup;
  dial: Dial;
}

/**
 * Connects to a host that a user chose. The addresses are checked and then
 * dialled themselves, so a name that changes its answer gains nothing. It fails
 * with `target_refused` when no address is allowed and with
 * `target_unreachable` when none connected, and never says more.
 */
export const dialRemote = async (
  host: string,
  port: number,
  signal: AbortSignal,
  { targets, lookUp, dial }: RemoteDialOptions,
): Promise<{ address: string; socket: Socket }> => {
  if (!isRemoteDesktopHost(host)) throw new RelayError("target_refused");
  const allowed = (await addressesOf(host, lookUp)).filter((address) =>
    targets.allowsRemote(address),
  );
  const within = AbortSignal.any([
    signal,
    AbortSignal.timeout(DIAL_DEADLINE_MS),
  ]);
  let failure = new RelayError("target_refused");
  for (const address of allowed.slice(0, MAX_DIALLED)) {
    if (within.aborted) break;
    try {
      return { address, socket: await dial(address, port, within) };
    } catch (error) {
      if (!(error instanceof RelayError)) throw error;
      // Dialling can still find out that an address is the host's own.
      if (error.code !== "target_refused")
        failure = new RelayError("target_unreachable");
    }
  }
  throw failure;
};
