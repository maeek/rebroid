import type {
  AutomationAlwaysStep,
  AutomationDefinition,
  AutomationDefinitionStep,
} from '@rebroid/core/automation/definition';

export const isAlways = (
  step: AutomationDefinitionStep,
): step is AutomationAlwaysStep => 'type' in step && step.type === 'always';

/** The steps that a run does at its end, whatever happened before. */
export const alwaysStepOf = ({ spec }: AutomationDefinition) =>
  spec.steps.find(isAlways);

/**
 * The end of one run, which its execution goes through and a person can cut
 * short. The runner and the execution share it.
 */
export class AutomationRunEnd {
  /**
   * The run does something after a cancellation: it waits for what web still
   * does and runs the steps that always run. The cancellation is stored after
   * that, so the run keeps its machine until then.
   */
  isAwaited = false;
  private hasBegun = false;
  private readonly stopping = new AbortController();

  get isCleaningUp() {
    return this.hasBegun;
  }

  /** The signal aborts when somebody stops the run once more, which may have happened already. */
  begin() {
    this.hasBegun = true;
    return this.stopping.signal;
  }

  /** Ends the clean-up, also one that has not begun. */
  stop() {
    this.stopping.abort(new Error('The clean-up was stopped.'));
  }
}
