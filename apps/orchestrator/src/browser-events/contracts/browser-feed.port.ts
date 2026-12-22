import type { FeatureFlagKey } from '../../feature-flags/feature-flag.registry';

/** What the web service grants one browser tab, from the account's permissions. */
export interface BrowserGrant {
  userId: string;
  /** `all` sees what every account owns (administrators), `owner` only its own. */
  scope: 'all' | 'owner';
  /** The features whose feeds the account may receive. Says nothing about a feature being on. */
  feeds: readonly FeatureFlagKey[];
}

/**
 * Changes a domain sends to browsers with their content. The stream opens it
 * for each granted tab while its feature is on.
 */
export interface BrowserFeed {
  readonly feature: FeatureFlagKey;
  /** Sends a snapshot, then every change after it. Returns what closes the feed. */
  open(grant: BrowserGrant, send: (event: object) => void): () => void;
}

/** A list the owning modules add their feeds to when they are constructed. */
export const BROWSER_FEEDS = Symbol('BROWSER_FEEDS');
