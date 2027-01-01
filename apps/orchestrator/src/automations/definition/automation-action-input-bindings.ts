import { BadRequestException } from '@nestjs/common';
import {
  acceptsWorkflowInput,
  actionInputBindingType,
} from '@rebroid/core/automation/command-registry';
import {
  isMachineInput,
  isResourceInput,
} from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';
import type { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { checkValueRef, type ValueScope } from '../condition/value-refs';
import {
  boundValue,
  checkText,
  readBinding,
  writtenBinding,
  type FieldBinding,
  type ReadValue,
} from './field-bindings';

interface ActionField {
  stepId: string;
  uses: string;
  key: string;
  /** The JSON schema of the field. */
  property: unknown;
  path: string;
}

/** Checks the input of a step that runs on the machine, and the values that it gets from elsewhere. */
export const normalizeActionInputs = (
  registry: AutomationCommandRegistryService,
  step: { id: string; uses: string; with: Record<string, unknown> },
  scope: ValueScope,
  path: string,
) => {
  const { id: stepId, uses } = step;
  const entries = Object.entries(step.with);
  const bound = entries.flatMap(([key, value]) => {
    const binding = readBinding(value, `${path}.${key}`);
    return binding ? [[key, binding] as const] : [];
  });
  if (!bound.length) return registry.normalizeInput(uses, step.with);
  const { properties } = registry.inputSchemaFor(uses);
  for (const [key, binding] of bound) {
    const property = isRecord(properties) ? properties[key] : undefined;
    const fieldPath = `${path}.${key}`;
    checkBinding(
      binding,
      { stepId, uses, key, property, path: fieldPath },
      scope,
    );
  }
  const boundKeys = bound.map(([key]) => key);
  const literals = entries.filter(([key]) => !boundKeys.includes(key));
  return {
    ...registry.normalizeInput(uses, Object.fromEntries(literals), boundKeys),
    ...Object.fromEntries(
      bound.map(([key, binding]) => [key, writtenBinding(binding)]),
    ),
  };
};

const checkBinding = (
  binding: FieldBinding,
  field: ActionField,
  scope: ValueScope,
) => {
  const { uses, key, path } = field;
  const type = actionInputBindingType(uses, key, field.property);
  if ('ref' in binding) {
    const { ref } = binding;
    if (!type)
      throw new BadRequestException(`${path} does not accept a step output.`);
    const output = checkValueRef(ref, scope, `${path}.$ref`);
    if (output?.type !== type)
      throw new BadRequestException(
        `${path} needs a ${type} output. "${ref.source === 'stepOutput' ? ref.outputKey : ref.key}" is ${output?.type ?? 'unknown'}.`,
      );
    return;
  }
  const isText = type === 'string' && acceptsWorkflowInput(uses, key, 'text');
  if ('text' in binding) {
    if (!isText)
      throw new BadRequestException(
        `${path} does not accept a text with values in it.`,
      );
    checkText(binding.text, scope, `${path}.$text`);
    return;
  }
  if (!isText)
    throw new BadRequestException(`${path} does not accept a workflow input.`);
  checkInput(binding.input, field, scope);
};

const checkInput = (
  inputKey: string,
  { stepId, uses, key, path }: ActionField,
  { inputs }: ValueScope,
) => {
  const input = inputs.find((declared) => declared.key === inputKey);
  if (!input)
    throw new BadRequestException(
      `Step "${stepId}" references an undeclared workflow input.`,
    );
  if (isMachineInput(input))
    throw new BadRequestException(
      `Step "${stepId}" uses the machine input "${inputKey}" as a value. Use target.name or target.id instead.`,
    );
  if (isResourceInput(input))
    throw new BadRequestException(
      `${path} takes text, and the input "${inputKey}" picks an object.`,
    );
  if (!acceptsWorkflowInput(uses, key, input.type))
    throw new BadRequestException(
      'Secret inputs can only be used as the text of a UI text assertion.',
    );
};

/** Puts the values into the fields when the step runs. */
export const resolveActionInputBindings = (
  input: Record<string, unknown>,
  read: ReadValue,
) =>
  Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      const binding = readBinding(value, key);
      return [key, binding ? boundValue(binding, read, key) : value];
    }),
  );
