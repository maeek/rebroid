import type { AndroidWorkflowAdapters } from '../../android-apps/contracts/android-apps-automation.port';
import { ConflictException } from '@nestjs/common';
import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import { waitForOperation } from '../../common/wait-for-operation';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import type {} from '../../docker/contracts/container-commands.port';
import type { AutomationTargetExecutor } from '../commands/automation-command.types';
import type {
  AutomationExecutionState,
  AutomationStepExecutionOptions,
} from './automation-runner-execution.types';

type NeedsOf = (uses: string) => readonly TargetCapability[];

/** The port that brings a capability. Android's are one port until every command declares its needs. */
const portOf = {
  state: 'state',
  start: 'power',
  stop: 'power',
  restart: 'power',
  snapshots: 'snapshots',
  exec: 'commands',
  android: 'android',
} as const satisfies Record<TargetCapability, keyof TargetAdapters>;

export const capturesScreen = (uses: string) =>
  uses === 'vision.observe' || uses === 'vision.locate';

const androidAdapters = (adapters: TargetAdapters, uses: string) => {
  if (!adapters.android)
    throw new ConflictException(
      `Command "${uses}" requires an Android device.`,
    );
  return adapters.android;
};

/** The ports a command gets. It is refused on a target without the ones it needs. */
export const commandAdapters = (
  adapters: TargetAdapters,
  uses: string,
  needs: readonly TargetCapability[],
): Partial<AndroidWorkflowAdapters> &
  Pick<TargetAdapters, 'power' | 'state' | 'snapshots' | 'commands'> => {
  if (needs.includes('android')) return androidAdapters(adapters, uses);
  if (needs.some((need) => !adapters[portOf[need]]))
    throw new ConflictException(
      `Command "${uses}" is not available on this machine.`,
    );
  const { android, power, state, snapshots, commands } = adapters;
  return { ...android, power, state, snapshots, commands };
};

export function createStepCommandDispatch(
  state: AutomationExecutionState,
  options: AutomationStepExecutionOptions,
  stepUses: string,
  needsOf: NeedsOf,
) {
  const { target } = state;
  const worksWithoutTarget = (uses: string) =>
    uses === 'ai.run' || needsOf(uses).length === 0;
  const pendingAiWork = new Set<Promise<unknown>>();
  const runWithTarget = async <T>(
    signal: AbortSignal | undefined,
    operation: (adapters: TargetAdapters) => Promise<T>,
  ): Promise<T> => {
    signal?.throwIfAborted();
    const pending = options.admitTargetWork(() =>
      target.use(state, signal, operation),
    );
    if (stepUses !== 'ai.run' || !signal) return pending;
    pendingAiWork.add(pending);
    const forget = () => pendingAiWork.delete(pending);
    void pending.then(forget, forget);
    return waitForOperation(pending, signal);
  };
  function dispatch<T>(
    uses: string,
    signal: AbortSignal | undefined,
    execute: (adapters: TargetAdapters) => Promise<T>,
  ) {
    target.assertSupports?.(uses);
    if (
      (worksWithoutTarget(uses) && !target.holdsDuring?.(uses)) ||
      capturesScreen(uses)
    ) {
      return execute(target.adapters(state));
    }
    if (target.reauthorize) {
      return target
        .reauthorize(signal, uses)
        .then(() => runWithTarget(signal, execute));
    }
    return runWithTarget(signal, execute);
  }
  const withTarget: AutomationTargetExecutor = async (signal, operation) => {
    await target.reauthorize?.(signal, stepUses);
    return runWithTarget(signal, (adapters) =>
      operation(androidAdapters(adapters, stepUses).app),
    );
  };

  return {
    dispatch,
    withTarget,
    drain: () => Promise.allSettled(pendingAiWork),
  };
}
