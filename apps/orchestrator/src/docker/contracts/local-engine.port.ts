import type { FeatureSupport } from '../../feature-flags/contracts/feature-support-probe';

export const LOCAL_ENGINE = Symbol('LOCAL_ENGINE');

/**
 * Whether Rebroid's own server has a container engine. Docker can be used
 * without one, through an agent, so this is not what the Docker feature says.
 */
export interface LocalEnginePort {
  /** False once it is known that there is none. An engine that is silent is still there. */
  isInstalled(): boolean;
  /** Looks again. Several that ask at once share the answer. */
  support(): Promise<FeatureSupport>;
  /** The same for a feature that runs on this engine and on no other. */
  requirement(): Promise<FeatureSupport>;
  /** Called after `isInstalled` changed. */
  subscribe(listener: () => void): () => void;
}
