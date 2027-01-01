import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
} from '@rebroid/core/automation/definition';
import { isWorkflowMachineType } from '@rebroid/core/automation/machine-types';
import { isRecord } from '../../common/object-record';

const machine = { key: 'machine', type: 'android', required: true };

/**
 * A saved definition's JSON for tests: the envelope every save writes, with the
 * given fields on top, an empty step list unless the test gives steps, and
 * Android as its machine unless the test declares one or wants none.
 */
export const storedDefinitionJson = (
  fields: object = {},
  { withoutMachine = false } = {},
) => {
  const { spec: given, ...rest } = fields as Record<string, unknown>;
  const spec = isRecord(given) ? given : {};
  const inputs = Array.isArray(spec.inputs) ? spec.inputs.filter(isRecord) : [];
  const declaresMachine = inputs.some(({ type }) =>
    isWorkflowMachineType(type),
  );
  return JSON.stringify({
    apiVersion: AUTOMATION_API_VERSION,
    kind: AUTOMATION_KIND,
    metadata: { name: 'Test workflow' },
    ...rest,
    spec: {
      steps: [],
      ...spec,
      inputs: declaresMachine || withoutMachine ? inputs : [machine, ...inputs],
    },
  });
};
