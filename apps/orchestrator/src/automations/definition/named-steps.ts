import { machineTypeNouns } from '@rebroid/core/automation/machine-types';
import type { UnsupportedStep } from '@rebroid/core/automation/target-capabilities';

const maxNamedSteps = 5;

/** Names steps in a message: the first five, then how many more there are. */
export const namedSteps = (steps: readonly UnsupportedStep[]) => {
  const named = steps
    .slice(0, maxNamedSteps)
    .map(
      ({ id, uses, state, machineType }) =>
        `"${id}" (${uses}${machineType === undefined ? '' : ` on ${machineTypeNouns[machineType]}`}${state === undefined ? '' : ` with the state "${state}"`})`,
    )
    .join(', ');
  const others = steps.length - maxNamedSteps;
  return others > 0 ? `${named} and ${others} more` : named;
};
