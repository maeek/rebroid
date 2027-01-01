import { BadRequestException } from '@nestjs/common';
import type {
  AutomationCommandOutputMetadata,
  AutomationConditionExpression,
  AutomationValueRef,
  WorkflowInputDeclaration,
} from '@rebroid/core/automation/definition';
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types';
import {
  isMachineContextKey,
  isRunContextKey,
  runContextOutput,
  runEndOutputs,
} from '@rebroid/core/automation/metadata';
import {
  isMachineInput,
  isResourceInput,
} from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';

export type AvailableStepOutputs = ReadonlyMap<
  string,
  readonly AutomationCommandOutputMetadata[]
>;

/** The values that a step can read at its place in the workflow. */
export interface ValueScope {
  outputs: AvailableStepOutputs;
  inputs: readonly WorkflowInputDeclaration[];
  /** What the steps here run on. Null without a machine. */
  machineType: WorkflowMachineType | null;
  /** Inside the steps that always run at the end, which know how the run went. */
  atEnd?: true;
  /** A draft that a person completes: a management step can lack a field that it needs. */
  mayBeIncomplete?: true;
}

export const normalizeValueRef = (
  value: unknown,
  path: string,
): AutomationValueRef => {
  if (!isRecord(value)) {
    throw new BadRequestException(`${path} must be an object.`);
  }
  const text = (field: string) => {
    const content = value[field];
    if (typeof content !== 'string' || !content.trim()) {
      throw new BadRequestException(`${path}.${field} is required.`);
    }
    return content.trim();
  };
  switch (value.source) {
    case 'literal':
      return { source: 'literal', value: value.value };
    case 'runContext':
    case 'input':
      return { source: value.source, key: text('key') };
    case 'stepOutput':
      return {
        source: 'stepOutput',
        stepId: text('stepId'),
        outputKey: text('outputKey'),
      };
    default:
      throw new BadRequestException(`${path}.source is invalid.`);
  }
};

/**
 * Refuses a value that does not exist at this place. Otherwise says what is known about it, which is nothing for a
 * literal and for a key that only earlier releases had.
 */
export const checkValueRef = (
  ref: AutomationValueRef,
  scope: ValueScope,
  path: string,
): AutomationCommandOutputMetadata | undefined => {
  switch (ref.source) {
    case 'literal':
      return undefined;
    case 'runContext':
      return checkRunContextKey(ref.key, scope, path);
    case 'input':
      return checkInputKey(ref.key, scope, path);
    case 'stepOutput':
      return checkStepOutput(ref, scope, path);
  }
};

const checkRunContextKey = (key: string, scope: ValueScope, path: string) => {
  if (!isRunContextKey(key)) {
    throw new BadRequestException(`${path}.key "${key}" is unknown.`);
  }
  if (scope.machineType === null && isMachineContextKey(key)) {
    throw new BadRequestException(
      `${path}.key "${key}" is about the machine of the run, and there is none here.`,
    );
  }
  if (!scope.atEnd && runEndOutputs.some((output) => output.key === key)) {
    throw new BadRequestException(
      `${path}.key "${key}" is only known in the steps that always run at the end.`,
    );
  }
  return runContextOutput(key);
};

const checkInputKey = (
  key: string,
  { inputs }: ValueScope,
  path: string,
): AutomationCommandOutputMetadata => {
  const input = inputs.find((declared) => declared.key === key);
  if (!input) {
    throw new BadRequestException(
      `${path}.key "${key}" is not an input of this workflow.`,
    );
  }
  if (isMachineInput(input)) {
    throw new BadRequestException(
      `${path}.key "${key}" is the machine of the run. Use target.name or target.id instead.`,
    );
  }
  if (input.type === 'secret') {
    throw new BadRequestException(
      `${path}.key "${key}" is a secret, so its value cannot be used here.`,
    );
  }
  const known = { key, label: key, description: 'Input of the workflow.' };
  return isResourceInput(input)
    ? { ...known, type: 'resource', kind: input.kind }
    : { ...known, type: 'string' };
};

const checkStepOutput = (
  { stepId, outputKey }: Extract<AutomationValueRef, { source: 'stepOutput' }>,
  scope: ValueScope,
  path: string,
) => {
  const outputs = scope.outputs.get(stepId);
  if (!outputs) {
    throw new BadRequestException(
      `${path}.stepId "${stepId}" must reference an earlier step.`,
    );
  }
  const output = outputs.find(({ key }) => key === outputKey);
  if (!output) {
    throw new BadRequestException(
      `${path}.outputKey "${outputKey}" is not available on step "${stepId}".`,
    );
  }
  return output;
};

export const checkExpressionRefs = (
  { groups }: AutomationConditionExpression,
  scope: ValueScope,
  path: string,
) => {
  for (const [groupIndex, { conditions }] of groups.entries()) {
    for (const [index, { value, compare }] of conditions.entries()) {
      const rule = `${path}.groups[${groupIndex}].conditions[${index}]`;
      checkValueRef(value, scope, `${rule}.value`);
      if (compare) checkValueRef(compare, scope, `${rule}.compare`);
    }
  }
};

/** Reads `items.0.name` inside a value. */
export const valueAtPath = (value: unknown, path: string) =>
  path.split('.').reduce<unknown>((current, segment) => {
    if (Array.isArray(current) && /^\d+$/.test(segment)) {
      return current[Number(segment)];
    }
    if (
      typeof current === 'object' &&
      current !== null &&
      Object.hasOwn(current, segment)
    ) {
      return (current as Record<string, unknown>)[segment];
    }
    return undefined;
  }, value);
