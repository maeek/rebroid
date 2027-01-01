import { BadRequestException } from '@nestjs/common';
import type { AutomationCommandOutputMetadata } from '@rebroid/core/automation/definition';
import {
  machineTypeTargets,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import {
  managedKindTargets,
  type ManagedKind,
  type ManagementAction,
  type ManagementField,
} from '@rebroid/core/automation/management/action';
import {
  managedRefSchemaOf,
  readManagedRef,
} from '@rebroid/core/automation/management/ref';
import { runTargetOutput } from '@rebroid/core/automation/metadata';
import { isResourceInput } from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';
import { checkValueRef, type ValueScope } from '../condition/value-refs';
import {
  boundValue,
  checkText,
  isBound,
  readBinding,
  refName,
  writtenBinding,
  type FieldBinding,
  type ReadValue,
} from './field-bindings';
import { workflowInputReference } from './workflow-inputs';

type Fields = ManagementAction['fields'];
type ResourceField = Extract<ManagementField, { type: 'resource' }>;

/**
 * Checks the input of a management step as far as its fields are known here: which there are, what they hold and what
 * they may take from elsewhere. Web checks the values themselves when the workflow is saved and when the step runs.
 */
export const normalizeManagementInput = (
  fields: Fields,
  input: Record<string, unknown>,
  scope: ValueScope,
  path: string,
): Record<string, unknown> => {
  const unknown = Object.keys(input).find((key) => !Object.hasOwn(fields, key));
  if (unknown !== undefined)
    throw new BadRequestException(
      `${path}.${unknown} is not a field of this step.`,
    );
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, field]) => {
      const value = input[key];
      if (value !== undefined)
        return [[key, normalizeField(field, value, scope, `${path}.${key}`)]];
      if (field.required && !scope.mayBeIncomplete)
        throw new BadRequestException(`${path}.${key} is required.`);
      return [];
    }),
  );
};

const normalizeField = (
  field: ManagementField,
  value: unknown,
  scope: ValueScope,
  path: string,
): unknown => {
  if (value === null && field.nullable) return null;
  if (field.type === 'resource')
    return normalizeResource(field, value, scope, path);
  const binding = readBinding(value, path);
  if (binding || field.secret) {
    checkBinding(field, binding, scope, path);
    return binding && writtenBinding(binding);
  }
  // Steps that are stored already can hold the text that the address of the operation takes.
  if (field.type === 'boolean' && (value === 'true' || value === 'false'))
    return value === 'true';
  switch (field.type) {
    case 'object':
      if (!isRecord(value))
        throw new BadRequestException(`${path} must be an object.`);
      return normalizeManagementInput(field.fields, value, scope, path);
    case 'list':
      if (!Array.isArray(value))
        throw new BadRequestException(`${path} must be a list.`);
      break;
    case 'record':
      if (!isRecord(value))
        throw new BadRequestException(`${path} must be an object.`);
      break;
    case 'union':
      break;
    default:
      if (typeof value !== field.type)
        throw new BadRequestException(`${path} must be a ${field.type}.`);
  }
  assertWritten(value, path);
  return value;
};

const checkBinding = (
  field: Exclude<ManagementField, ResourceField>,
  binding: FieldBinding | undefined,
  scope: ValueScope,
  path: string,
) => {
  if (field.secret) {
    const isSecret =
      binding &&
      'input' in binding &&
      scope.inputs.some(
        ({ key, type }) => key === binding.input && type === 'secret',
      );
    if (!isSecret)
      throw new BadRequestException(
        `${path} only takes a secret input of the workflow, because everybody who reads the workflow would see a value here.`,
      );
    return;
  }
  if (!binding) return;
  if ('text' in binding) {
    if (field.type !== 'string')
      throw new BadRequestException(
        `${path} does not accept a text with values in it.`,
      );
    checkText(binding.text, scope, `${path}.$text`);
    return;
  }
  const type = boundMetadata(binding, scope, path)?.type;
  const isValue =
    field.type === 'string' ||
    field.type === 'number' ||
    field.type === 'boolean';
  if (!isValue)
    throw new BadRequestException(
      `${path} does not accept a value from elsewhere.`,
    );
  if (type !== field.type)
    throw new BadRequestException(
      `${path} needs a ${field.type}. "${bindingName(binding)}" is ${type ?? 'unknown'}.`,
    );
};

type ReferenceBinding = Exclude<FieldBinding, { text: string }>;

/** What is known about the value that a field takes from elsewhere. Refuses one that does not exist at this place. */
export const boundMetadata = (
  binding: ReferenceBinding,
  scope: ValueScope,
  path: string,
) =>
  'ref' in binding
    ? checkValueRef(binding.ref, scope, `${path}.$ref`)
    : checkValueRef(
        { source: 'input', key: binding.input },
        scope,
        `${path}.$input`,
      );

const bindingName = (binding: ReferenceBinding) =>
  'ref' in binding ? refName(binding.ref) : binding.input;

const normalizeResource = (
  { kind, many }: ResourceField,
  value: unknown,
  scope: ValueScope,
  path: string,
) => {
  if (!many) return normalizeRef(kind, value, scope, path);
  if (Array.isArray(value))
    return value.map((entry, index) =>
      normalizeRef(kind, entry, scope, `${path}[${index}]`),
    );
  const binding = readBinding(value, path);
  if (!binding || !('ref' in binding))
    throw new BadRequestException(`${path} must be a list.`);
  const output = boundMetadata(binding, scope, path);
  if (output?.type !== 'array' || output.kind !== kind)
    throw new BadRequestException(
      `${path} needs a list of the kind "${kind}". "${bindingName(binding)}" is none.`,
    );
  return writtenBinding(binding);
};

/** Objects are only named by a ref. Text never names one, so that no value from outside chooses what a step changes. */
const normalizeRef = (
  kind: ManagedKind,
  value: unknown,
  scope: ValueScope,
  path: string,
) => {
  const binding = readBinding(value, path);
  if (!binding) {
    const ref = managedRefSchemaOf(kind).safeParse(value);
    if (ref.success) return ref.data;
    throw new BadRequestException(
      `${path} must name an object of the kind "${kind}".`,
    );
  }
  if ('text' in binding)
    throw new BadRequestException(
      `${path} names an object and does not accept text.`,
    );
  const output = boundMetadata(binding, scope, path);
  if (!namesKind(kind, output, scope.machineType))
    throw new BadRequestException(
      `${path} needs an object of the kind "${kind}". "${bindingName(binding)}" is ${output?.kind ?? output?.type ?? 'unknown'}.`,
    );
  return writtenBinding(binding);
};

const namesKind = (
  kind: ManagedKind,
  output: AutomationCommandOutputMetadata | undefined,
  machineType: WorkflowMachineType | null,
) => {
  if (!output) return false;
  if (output === runTargetOutput)
    return (
      machineType !== null &&
      managedKindTargets[kind] === machineTypeTargets[machineType]
    );
  // An entry of a list that is written in the workflow. It is read when the step runs.
  if (output.type === 'unknown') return true;
  return output.type === 'resource' && output.kind === kind;
};

/** Refuses references in a part of a step that nothing looks into when it runs. */
export const assertWritten = (value: unknown, path: string) => {
  if (isBound(value))
    throw new BadRequestException(
      `${path} does not accept a value from elsewhere.`,
    );
  if (typeof value !== 'object' || value === null) return;
  for (const [key, entry] of Object.entries(value))
    assertWritten(entry, `${path}.${key}`);
};

/** Refuses an object that somebody picks at the start, for a step that can lose data: a wrong pick would delete it. */
export const assertNotPicked = (
  value: unknown,
  scope: ValueScope,
  path: string,
) => {
  const picked = workflowInputReference(value);
  if (scope.inputs.some((i) => i.key === picked && isResourceInput(i)))
    throw new BadRequestException(
      `${path} can lose data, so the input "${picked}" cannot pick its object. Name the object here or take it from an earlier step.`,
    );
  if (typeof value !== 'object' || value === null) return;
  for (const [key, entry] of Object.entries(value))
    assertNotPicked(entry, scope, `${path}.${key}`);
};

/** The input of a management step with the values of this run. Objects lose their label, which is only for people. */
export const resolveManagementInput = (
  fields: Fields,
  input: Record<string, unknown>,
  read: ReadValue,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(input).flatMap(([key, value]) => {
      const resolved = resolveField(fields[key], value, read, key);
      return resolved === undefined ? [] : [[key, resolved]];
    }),
  );

const resolveField = (
  field: ManagementField | undefined,
  value: unknown,
  read: ReadValue,
  path: string,
): unknown => {
  // The step may have been saved by a release that knew the field.
  if (!field)
    throw new BadRequestException(`"${path}" is not a field of this step.`);
  if (value === null) return null;
  if (field.type === 'resource' && !field.many)
    return resolveRef(field.kind, value, read, path);
  const binding = readBinding(value, path);
  const now = binding ? boundValue(binding, read, path) : value;
  if (field.type === 'resource' && Array.isArray(now))
    return now.flatMap(
      (entry, index) =>
        resolveRef(field.kind, entry, read, `${path}[${index}]`) ?? [],
    );
  return field.type === 'object' && isRecord(now)
    ? resolveManagementInput(field.fields, now, read)
    : now;
};

const resolveRef = (
  kind: ManagedKind,
  value: unknown,
  read: ReadValue,
  path: string,
) => {
  const binding = readBinding(value, path);
  const now = binding ? boundValue(binding, read, path) : value;
  // Only an input that picks an object holds it as text. Any other text could come from outside the workflow.
  const isPicked = binding !== undefined && 'input' in binding;
  if (isPicked && now === undefined) return undefined;
  const ref =
    typeof now === 'string' && !isPicked ? null : readManagedRef(kind, now);
  if (ref) return ref;
  throw new BadRequestException(
    `Input "${path}" got a value that does not name an object of the kind "${kind}".`,
  );
};
