import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import {
  VmConsoleAutomationError,
  type VmConsoleEndReason,
} from '../contracts/vm-console-automation.port';
import { machineOperationFailure } from './machine-operation-failure';

/** Why the console went away while a run used it. */
export const consoleEndings: Record<VmConsoleEndReason, string> = {
  released: 'the workflow gave the console back.',
  machine_stopped: 'the virtual machine was stopped or started again.',
  upstream_failed: 'the connection to the console of the machine was lost.',
  revoked:
    'the machine or the access of its owner changed, or virtual machines were turned off.',
  closed: 'Rebroid closed the console.',
};

/** More would only make the message longer. */
const maxNamedCharacters = 10;

/** What a workflow step says about a failure of the console. */
export const consoleFailure = (subject: string, error: unknown): unknown => {
  if (!(error instanceof VmConsoleAutomationError))
    return machineOperationFailure(subject, error, false);
  const failure = (
    reason: string,
    outcome: 'failed' | 'unsupported' = 'failed',
  ) =>
    new TargetOperationError(`${subject} failed: ${reason}`, outcome, {
      cause: error,
    });
  switch (error.code) {
    case 'text_untypable': {
      const named = error.characters.slice(0, maxNamedCharacters).join(' ');
      const more = error.characters.length > maxNamedCharacters ? ' …' : '';
      return failure(
        `the keyboard layout of the machine has no key for ${named}${more}. Set the clipboard and press Ctrl+V instead.`,
        'unsupported',
      );
    }
    case 'pointer_unavailable':
      return failure(
        'the guest uses no tablet pointer, so a position on its screen means nothing. It may still be starting.',
        'unsupported',
      );
    case 'automation_limit':
      return failure(
        'workflows already use as many consoles as this server allows.',
      );
    default:
      return failure(error.message);
  }
};
