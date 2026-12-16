import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type IceHostFamilyLookup = (
  host: string,
  family: 4 | 6,
) => Promise<string[]>;

const lookupTimeoutMs = 3_000;
// After one family answers, how long the other may still add addresses.
const secondFamilyGraceMs = 250;
const cacheTtlMs = 60_000;
const cacheLimit = 16;

const lookupFamily: IceHostFamilyLookup = async (host, family) =>
  (await lookup(host, { family, all: true })).map(({ address }) => address);

const within = <T>(promise: Promise<T>, ms: number, fallback: () => T) => {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

type CacheEntry = { addresses: Promise<string[]>; expiresAt: number };

/**
 * Resolves the host advertised in WebRTC candidates before an offer attaches a
 * source. Each address family is looked up on its own, so a resolver that never
 * answers one record type cannot hold up the other, and answers are reused
 * briefly so a slow resolver costs one lookup rather than one per offer.
 */
export class DisplayWebrtcIceHostResolver {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly lookupHost: IceHostFamilyLookup = lookupFamily,
    private readonly now: () => number = Date.now,
  ) {}

  resolve(host: string): Promise<string[]> {
    if (isIP(host)) return Promise.resolve([host]);
    const cached = this.cache.get(host);
    if (cached && cached.expiresAt > this.now()) return cached.addresses;

    const entry: CacheEntry = {
      addresses: this.lookup(host),
      expiresAt: Number.POSITIVE_INFINITY,
    };
    this.cache.delete(host);
    this.cache.set(host, entry);
    if (this.cache.size > cacheLimit) {
      this.cache.delete(this.cache.keys().next().value!);
    }
    entry.addresses.then(
      () => {
        entry.expiresAt = this.now() + cacheTtlMs;
      },
      () => {
        if (this.cache.get(host) === entry) this.cache.delete(host);
      },
    );
    return entry.addresses;
  }

  private async lookup(host: string): Promise<string[]> {
    const families = ([4, 6] as const).map((family) =>
      within(
        this.lookupHost(host, family).catch(() => [] as string[]),
        lookupTimeoutMs,
        () => [],
      ),
    );
    try {
      await Promise.any(
        families.map(async (addresses) => {
          if ((await addresses).length === 0) throw new Error("no addresses");
        }),
      );
    } catch {
      throw new Error("The WebRTC ICE host did not resolve.");
    }
    const answers = await Promise.all(
      families.map((addresses) =>
        within(addresses, secondFamilyGraceMs, () => []),
      ),
    );
    return answers.flat();
  }
}
