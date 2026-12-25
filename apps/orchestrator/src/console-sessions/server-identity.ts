/** How long an identity that a server offered can be trusted by its fingerprint alone. */
const offerMs = 10 * 60_000;

interface Offer {
  fingerprint: string;
  until: number;
}

/**
 * The identities that were refused, by the key of the target that offered
 * them. In memory only, one of these for each kind of target.
 */
export class OfferedIdentities {
  private readonly offers = new Map<string, Offer>();

  get(key: string): string | null {
    const offer = this.offers.get(key);
    return offer && offer.until > Date.now() ? offer.fingerprint : null;
  }

  remember(key: string, fingerprint: string) {
    const now = Date.now();
    for (const [target, { until }] of this.offers) {
      if (until <= now) this.offers.delete(target);
    }
    this.offers.set(key, { fingerprint, until: now + offerMs });
  }

  forget(key: string) {
    this.offers.delete(key);
  }
}

/** Where the trusted fingerprint of one target is stored. */
export interface IdentityStorage {
  read(): string | null | Promise<string | null>;
  /** Stores it unless one is trusted already, in one step. Returns whether it is the trusted one now. */
  pinIfNone(fingerprint: string): Promise<boolean>;
  /** Stores it instead of the one before. */
  trust(fingerprint: string): Promise<void>;
}

/**
 * Which certificate or host key one server is trusted with. The first that a
 * session uses is remembered. Another one after that opens nothing until a
 * person trusts it, whatever address it came from: a machine can claim an
 * address that is not its own, so only this tells who answered.
 */
export class ServerIdentity {
  constructor(
    private readonly offers: OfferedIdentities,
    private readonly key: string,
    private readonly storage: IdentityStorage,
  ) {}

  /** The trusted fingerprint, and another one that the server offered in the last minutes. */
  async view(): Promise<{ pinned: string | null; offered: string | null }> {
    const pinned = await this.storage.read();
    return { pinned, offered: this.offers.get(this.key) };
  }

  /** Whether a session may use the identity a server shows now. One that differs from the trusted one is remembered as offered. */
  async accepts(fingerprint: string): Promise<boolean> {
    const pinned = await this.storage.read();
    if (pinned === null) return true;
    if (pinned === fingerprint) {
      this.offers.forget(this.key);
      return true;
    }
    this.offers.remember(this.key, fingerprint);
    return false;
  }

  /**
   * Remembers the identity of a session that goes ahead, unless one is trusted
   * already. Returns whether the session's own is the trusted one: two first
   * sessions can meet different ones, and the later of them must end.
   */
  async pin(fingerprint: string): Promise<boolean> {
    if (await this.storage.pinIfNone(fingerprint)) return true;
    this.offers.remember(this.key, fingerprint);
    return false;
  }

  /** Trusts an identity that the server offered in the last minutes. False, and nothing changed, for any other. */
  async trust(fingerprint: string): Promise<boolean> {
    if (this.offers.get(this.key) !== fingerprint) return false;
    await this.storage.trust(fingerprint);
    // The server may have offered yet another one meanwhile.
    if (this.offers.get(this.key) === fingerprint) this.forgetOffer();
    return true;
  }

  /** The target is another one now, or gone. */
  forgetOffer() {
    this.offers.forget(this.key);
  }
}
