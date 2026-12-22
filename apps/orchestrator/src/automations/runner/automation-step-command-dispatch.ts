import type { AndroidWorkflowAdapters } from '../../android-apps/contracts/android-apps-automation.port';
import { ConflictException } from '@nestjs/common';
import { waitForOperation } from '../../common/wait-for-operation';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationTargetExecutor } from '../commands/automation-command.types';
import type {
  AutomationExecutionState,
  AutomationStepExecutionOptions,
} from './automation-runner-execution.types';

/** Commands that run on every target, because they use none of its ports. */
const commandsForEveryTarget = new Set([
  'android.wait',
  'debug.log',
  'flow.stop',
  'flow.fail',
]);

const worksWithoutTarget = (uses: string) =>
  uses === 'ai.run' || commandsForEveryTarget.has(uses);

export const capturesScreen = (uses: string) =>
  uses === 'vision.observe' || uses === 'vision.locate';

const androidAdapters = (adapters: TargetAdapters, uses: string) => {
  if (!adapters.android)
    throw new ConflictException(
      `Command "${uses}" requires an Android device.`,
    );
  return adapters.android;
};

/** The ports a command gets. A command that needs Android's is refused on a target without them. */
export const commandAdapters = (
  adapters: TargetAdapters,
  uses: string,
): Partial<AndroidWorkflowAdapters> =>
  commandsForEveryTarget.has(uses)
    ? { ...adapters.android }
    : androidAdapters(adapters, uses);

export function createStepCommandDispatch(
  state: AutomationExecutionState,
  options: AutomationStepExecutionOptions,
  stepUses: string,
) {
  const { target } = state;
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
