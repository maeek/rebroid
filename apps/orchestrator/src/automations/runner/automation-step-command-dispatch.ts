import type { TargetCapability } from '@rebroid/core/automation/target-capabilities';
import { waitForOperation } from '../../common/wait-for-operation';
import type { TargetAdapters } from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationTargetExecutor } from '../commands/automation-command.types';
import { portsFor } from '../commands/target-ports';
import type {
  AutomationExecutionState,
  AutomationStepExecutionOptions,
} from './automation-runner-execution.types';

type NeedsOf = (uses: string) => readonly TargetCapability[];

/** Commands that hold the target only while they read its screen, not while they think about it. */
export const readsScreenItself = (uses: string) =>
  uses === 'ai.run' || uses === 'vision.observe' || uses === 'vision.locate';

export function createStepCommandDispatch(
  state: AutomationExecutionState,
  options: AutomationStepExecutionOptions,
  stepUses: string,
  needsOf: NeedsOf,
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
    execute: (ports: TargetAdapters) => Promise<T>,
  ) {
    const needs = needsOf(uses);
    // A run that gave up its machine still waits and decides, without asking for it.
    const ports = needs.length
      ? portsFor(target.adapters(state), uses, needs)
      : {};
    if (
      readsScreenItself(uses) ||
      (needs.length === 0 && !target.holdsDuring?.(uses))
    )
      return execute(ports);
    const run = () =>
      runWithTarget(signal, (adapters) =>
        execute(portsFor(adapters, uses, needs)),
      );
    return target.reauthorize
      ? target.reauthorize(signal, uses).then(run)
      : run();
  }
  const withTarget: AutomationTargetExecutor = async (signal, operation) => {
    await target.reauthorize?.(signal, stepUses);
    return runWithTarget(signal, (adapters) =>
      operation(portsFor(adapters, stepUses, ['screen']).screen),
    );
  };

  return {
    dispatch,
    withTarget,
    drain: () => Promise.allSettled(pendingAiWork),
  };
}
