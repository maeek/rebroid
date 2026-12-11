import type { AutomationCommandOutcome } from '@rebroid/core/automation/command-registry';

export class AutomationCommandFailure extends Error {
  constructor(
    message: string,
    readonly outcome: Exclude<AutomationCommandOutcome, 'succeeded'>,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
