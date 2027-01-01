import { BadRequestException } from '@nestjs/common';
import {
  managedKindTargets,
  type ManagedRef,
  type ManagementAction,
} from '@rebroid/core/automation/management/action';
import { isRecord } from '../../common/object-record';
import type { ValueScope } from '../condition/value-refs';
import { normalizeWrittenMachine } from './automation-blocks';
import {
  boundValue,
  readBinding,
  writtenBinding,
  type ReadValue,
} from './field-bindings';
import {
  boundMetadata,
  normalizeManagementInput,
  resolveManagementInput,
} from './management-input';

/** Every value for an input of the other workflow is text, under whichever key that workflow has for it. */
const fieldsFor = (inputs: unknown): ManagementAction['fields'] => ({
  workflow: { type: 'resource', kind: 'workflow', required: true },
  inputs: {
    type: 'object',
    fields: Object.fromEntries(
      Object.keys(isRecord(inputs) ? inputs : {}).map((key) => [
        key,
        { type: 'string' },
      ]),
    ),
  },
});

/** Checks the input of a step that runs another workflow. Whether that workflow fits is only known when it starts. */
export const normalizeWorkflowRunInput = (
  { machine, ...input }: Record<string, unknown>,
  scope: ValueScope,
  path: string,
) => ({
  ...normalizeManagementInput(fieldsFor(input.inputs), input, scope, path),
  ...(machine !== undefined && {
    machine: normalizeMachine(machine, scope, `${path}.machine`),
  }),
});

const normalizeMachine = (value: unknown, scope: ValueScope, path: string) => {
  const binding = readBinding(value, path);
  if (!binding) return normalizeWrittenMachine(value, path);
  const output =
    'text' in binding ? undefined : boundMetadata(binding, scope, path);
  const namesMachine =
    output?.type === 'unknown' ||
    (output?.type === 'resource' &&
      output.kind !== undefined &&
      managedKindTargets[output.kind] !== undefined);
  if (!namesMachine)
    throw new BadRequestException(
      `${path} must name a machine, or take it from an output or input that does.`,
    );
  return writtenBinding(binding);
};

interface WorkflowRunInput {
  workflow: ManagedRef;
  /** What names the machine. Its kind is only known from the workflow. */
  machine?: unknown;
  inputs: Record<string, string>;
}

/** The input with the values of this run. */
export const resolveWorkflowRunInput = (
  { machine, ...input }: Record<string, unknown>,
  read: ReadValue,
): WorkflowRunInput => {
  const { workflow, inputs } = resolveManagementInput(
    fieldsFor(input.inputs),
    input,
    read,
  );
  const binding = readBinding(machine, 'machine');
  const named = binding ? boundValue(binding, read, 'machine') : machine;
  // Only an input that picks an object holds it as text. Any other text could come from outside the workflow.
  const isText =
    typeof named === 'string' && !(binding !== undefined && 'input' in binding);
  if (isText)
    throw new BadRequestException(
      'Input "machine" got a text, which does not name a machine.',
    );
  return {
    workflow: workflow as ManagedRef,
    ...(named !== undefined && { machine: named }),
    inputs: (inputs ?? {}) as Record<string, string>,
  };
};
