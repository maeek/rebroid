import type { FeatureFlagKey } from '../feature-flags/feature-flag.registry';
import {
  FeatureDisabledException,
  type FeatureFlagsService,
} from '../feature-flags/feature-flags.service';
import type {
  PreparedTarget,
  PrepareTarget,
  TargetAdapters,
  TargetAuthorization,
  TargetPreparationPhase,
} from './contracts/workflow-targets.port';

/** Authorizes the run on its machine again. */
export type AuthorizeRun = (
  signal?: AbortSignal,
  command?: string,
) => ReturnType<TargetAuthorization['authorize']>;

/** What a kind says about one of its machines, for a run to hold it. */
export interface HostedTarget extends Pick<
  PreparedTarget,
  'conditionValues' | 'authorizesEveryStep' | 'release'
> {
  /** What the run reports while the machine is checked. */
  phase: TargetPreparationPhase;
  /**
   * Throws unless the run may still use the machine: its feature is on and its
   * account still has it. Checked before the run is authorized and after it,
   * before each operation, and after the last step.
   */
  assertHeld: () => void | Promise<void>;
  /** Makes the ports on the machine. Called once the run is authorized, so it may ask the machine first. */
  open: (authorize: AuthorizeRun) => TargetAdapters | Promise<TargetAdapters>;
}

/**
 * Holds a machine that Rebroid does not start for a run: a virtual machine, a
 * container workspace or a Docker container. It has no profile, and the run
 * loses it as soon as its account does.
 */
export const holdHostedTarget = async (
  {
    authorization,
    signal,
    onPhase,
  }: Pick<PrepareTarget, 'authorization' | 'signal' | 'onPhase'>,
  { phase, assertHeld, open, ...target }: HostedTarget,
): Promise<PreparedTarget> => {
  const check = async (during?: AbortSignal) => {
    during?.throwIfAborted();
    await assertHeld();
    during?.throwIfAborted();
  };
  const authorize: AuthorizeRun = (during, command) =>
    authorization.authorize(
      { operation: 'attach', ...(command && { command }) },
      during,
    );

  await check(signal);
  await onPhase?.(phase);
  const { canUseInternet, defaultAiCapabilities } = await authorize(signal);
  await authorization.assertWebhookGrant();
  await check(signal);
  const adapters = await open(authorize);
  signal.throwIfAborted();
  return {
    ...target,
    grant: { canUseInternet, defaultAiCapabilities },
    binding: { targetProfileMode: null, targetProfileName: null },
    adapters: () => adapters,
    reauthorize: async (during, command) => {
      await authorize(during, command);
    },
    // A run that only waits would else keep a machine its account has lost.
    holdsDuring: () => true,
    use: async (_grant, during, operation) => {
      await check(during);
      return operation(adapters);
    },
    confirm: async (during) => {
      await authorize(during);
      await check(during);
    },
  };
};

/** Refuses in the words of the kind, because a run ends with them. A missing backend says the same as a feature turned off. */
export const assertTargetFeatureOn = (
  features: Pick<FeatureFlagsService, 'isEnabled'>,
  {
    feature,
    featureOffMessage,
  }: { feature: FeatureFlagKey; featureOffMessage: string },
) => {
  if (!features.isEnabled(feature))
    throw new FeatureDisabledException(feature, featureOffMessage);
};
