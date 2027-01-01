import { BadRequestException } from '@nestjs/common';
import {
  managedKindTargets,
  type ManagedRef,
  type ManagementAction,
} from '@rebroid/core/automation/management/action';
import type { WorkflowInputDeclaration } from '@rebroid/core/automation/definition';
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
import { workflowInputReference } from './workflow-inputs';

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

/** The values that only some inputs of the other workflow take: a secret, and an object. */
const specialInputs = (inputs: unknown, scope: ValueScope, path: string) =>
  Object.fromEntries(
    Object.entries(isRecord(inputs) ? inputs : {}).flatMap(([key, value]) => {
      const binding = readBinding(value, `${path}.${key}`);
      if (!binding || 'text' in binding) return [];
      const isSecret =
        'input' in binding &&
        scope.inputs.some(
          (input) => input.key === binding.input && input.type === 'secret',
        );
      return isSecret ||
        boundMetadata(binding, scope, `${path}.${key}`)?.type === 'resource'
        ? [[key, writtenBinding(binding)]]
        : [];
    }),
  );

/** Checks the input of a step that runs another workflow. Whether that workflow fits is only known when it starts. */
export const normalizeWorkflowRunInput = (
  { machine, ...input }: Record<string, unknown>,
  scope: ValueScope,
  path: string,
) => {
  const special = specialInputs(input.inputs, scope, `${path}.inputs`);
  const given = isRecord(input.inputs)
    ? {
        ...input,
        inputs: Object.fromEntries(
          Object.entries(input.inputs).filter(
            ([key]) => !Object.hasOwn(special, key),
          ),
        ),
      }
    : input;
  const normalized = normalizeManagementInput(
    fieldsFor(given.inputs),
    given,
    scope,
    path,
  );
  return {
    ...normalized,
    ...(Object.keys(special).length > 0 && {
      inputs: { ...(normalized.inputs as object), ...special },
    }),
    ...(machine !== undefined && {
      machine: normalizeMachine(machine, scope, `${path}.machine`),
    }),
  };
};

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

/** Only a secret input keeps what it gets out of the run, so a secret never goes anywhere else. */
export const assertSecretsStaySecret = (
  given: unknown,
  secretInputs: ReadonlySet<string> | undefined,
  declared: readonly WorkflowInputDeclaration[] = [],
) => {
  const exposed = Object.entries(isRecord(given) ? given : {}).find(
    ([key, value]) =>
      secretInputs?.has(workflowInputReference(value) ?? '') &&
      declared.find((input) => input.key === key)?.type !== 'secret',
  );
  if (exposed)
    throw new BadRequestException(
      `The input "${exposed[0]}" of the other workflow is not a secret one, so it cannot take a secret.`,
    );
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
    // An object travels as text, as one that a person picked at the start does.
    inputs: Object.fromEntries(
      Object.entries((inputs ?? {}) as Record<string, unknown>).map(
        ([key, value]) => [
          key,
          isRecord(value) ? JSON.stringify(value) : String(value),
        ],
      ),
    ),
  };
};
