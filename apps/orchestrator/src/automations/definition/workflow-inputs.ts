import { BadRequestException } from '@nestjs/common';
import {
  sealSecret,
  openSecret,
  type SealedSecret,
} from '../../database/secret-envelope';
import type {
  AutomationDefinition,
  WorkflowInputDeclaration,
  WorkflowMachineInput,
  WorkflowResourceInput,
} from '@rebroid/core/automation/definition';
import {
  isWorkflowMachineType,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { managedKinds } from '@rebroid/core/automation/management/action';
import { readManagedRef } from '@rebroid/core/automation/management/ref';
import {
  isMachineInput,
  isResourceInput,
  isWorkflowInputKey,
  machineInputs,
  machineKeyIssue,
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
} from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';
import type { Automation } from '../entities/automation.entity';

const tooManyInputs = () =>
  new BadRequestException('Declare at most 32 workflow inputs.');

const invalidDeclaration = (index: number) =>
  new BadRequestException(
    `Invalid or duplicate declaration at spec.inputs[${index}]. Save secret values separately.`,
  );

const validValue = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= maxWorkflowInputValueLength;

const machineInputDeclaration = (
  key: string,
  type: WorkflowMachineType,
  entry: Record<string, unknown>,
): WorkflowMachineInput => {
  if (entry.default !== undefined || (entry.required ?? true) !== true)
    throw new BadRequestException(
      `The machine input "${key}" is always required and has no default.`,
    );
  return { key, type, required: true };
};

const resourceInputDeclaration = (
  key: string,
  { kind: wanted, required, ...others }: Record<string, unknown>,
): WorkflowResourceInput => {
  const kind = managedKinds.find((known) => known === wanted);
  if (
    !kind ||
    others.default !== undefined ||
    (required !== undefined && typeof required !== 'boolean')
  )
    throw new BadRequestException(
      `The input "${key}" picks an object. It needs one of the kinds ${managedKinds.join(', ')} and has no default.`,
    );
  return { key, type: 'resource', kind, ...(required && { required }) };
};

/** A value for an input is missing, is not declared or does not fit. */
export class WorkflowInputsError extends BadRequestException {}

/** Checks declared inputs and gives them back with the machine first. */
export function workflowInputDeclarations(
  raw: unknown,
): WorkflowInputDeclaration[] {
  const entries: unknown = raw === undefined ? [] : raw;
  if (!Array.isArray(entries) || entries.length > maxWorkflowInputs + 1)
    throw tooManyInputs();
  const keys = new Set<string>();
  const declared = entries.map(
    (entry: unknown, index): WorkflowInputDeclaration => {
      if (
        !isRecord(entry) ||
        !isWorkflowInputKey(entry.key) ||
        keys.has(entry.key) ||
        Object.keys(entry).some(
          (k) =>
            !['key', 'type', 'required', 'default'].includes(k) &&
            !(k === 'kind' && entry.type === 'resource'),
        )
      )
        throw invalidDeclaration(index);
      keys.add(entry.key);
      if (isWorkflowMachineType(entry.type))
        return machineInputDeclaration(entry.key, entry.type, entry);
      if (entry.type === 'resource')
        return resourceInputDeclaration(entry.key, entry);
      if (
        (entry.type !== 'text' && entry.type !== 'secret') ||
        (entry.required !== undefined && typeof entry.required !== 'boolean') ||
        (entry.default !== undefined &&
          (entry.type !== 'text' || !validValue(entry.default)))
      )
        throw invalidDeclaration(index);
      return {
        key: entry.key,
        type: entry.type,
        ...(entry.required === true && { required: true }),
        ...(typeof entry.default === 'string' && { default: entry.default }),
      };
    },
  );
  const others = declared.filter((input) => !isMachineInput(input));
  if (others.length > maxWorkflowInputs) throw tooManyInputs();
  const machines = machineInputs(declared);
  const another = machines.at(1);
  if (another)
    throw new BadRequestException(
      `A workflow runs on one machine. Remove the input "${another.key}".`,
    );
  return [...machines, ...others];
}

/** The machine of a run is chosen apart from its values, so it is refused by name here. */
export function refuseMachineKeys(
  definition: AutomationDefinition,
  values: unknown,
) {
  if (!isRecord(values)) return;
  const issue = machineKeyIssue(definition.spec.inputs, values);
  if (issue) throw new WorkflowInputsError(issue);
}

export function workflowInputReference(value: unknown): string | undefined {
  if (!isRecord(value) || !Object.hasOwn(value, '$input')) return;
  if (Object.keys(value).length !== 1 || !isWorkflowInputKey(value.$input))
    throw new BadRequestException('Invalid workflow input reference.');
  return value.$input;
}

type Binding = Pick<Automation, 'ownerUserId' | 'id' | 'inputSecretsJson'>;
const inputContext = (binding: Binding, key: string) => [
  'workflow-input-v1',
  binding.ownerUserId,
  binding.id,
  key,
];
function savedValues(workflow: Binding): Record<string, SealedSecret> {
  return JSON.parse(workflow.inputSecretsJson ?? '{}') as Record<
    string,
    SealedSecret
  >;
}

export function patchWorkflowSecrets(
  workflow: Binding,
  definition: AutomationDefinition,
  changes: unknown,
  removal: 'prune-undeclared' | 'explicit' = 'prune-undeclared',
) {
  const keys = new Set(
    definition.spec.inputs
      ?.filter((i) => i.type === 'secret')
      .map((i) => i.key),
  );
  const values = Object.fromEntries(
    Object.entries(savedValues(workflow)).filter(
      ([k]) => removal === 'explicit' || keys.has(k),
    ),
  );
  if (changes !== undefined) {
    if (!isRecord(changes) || Object.keys(changes).length > maxWorkflowInputs)
      throw new BadRequestException('Invalid workflow secret changes.');
    for (const [k, v] of Object.entries(changes)) {
      const removingSaved =
        removal === 'explicit' && v === null && Object.hasOwn(values, k);
      if (!keys.has(k) && !removingSaved) {
        refuseMachineKeys(definition, { [k]: v });
        throw new BadRequestException(
          'Secret changes must reference a declared secret.',
        );
      }
      if (v === null) delete values[k];
      else if (validValue(v) && v.length)
        values[k] = sealSecret(inputContext(workflow, k), v);
      else
        throw new BadRequestException(
          'A replacement secret must be a nonempty string of at most 4096 characters.',
        );
    }
  }
  return JSON.stringify(values);
}

export function readBoundWorkflowSecrets(
  binding: Binding,
  definition: AutomationDefinition,
) {
  const values = savedValues(binding);
  return Object.fromEntries(
    Object.entries(values).map(([key, sealed]) => {
      if (
        !definition.spec.inputs?.some(
          (input) => input.key === key && input.type === 'secret',
        )
      )
        throw new WorkflowInputsError(
          'The trigger binds an unavailable secret input.',
        );
      return [key, openSecret(inputContext(binding, key), sealed)];
    }),
  );
}

export function textInputOverrides(
  value: unknown,
  definition?: AutomationDefinition,
) {
  if (definition) refuseMachineKeys(definition, value);
  if (!isRecord(value) || Object.keys(value).length > maxWorkflowInputs)
    throw new BadRequestException('Invalid trigger inputs.');
  const result: Record<string, string> = {};
  for (const [key, v] of Object.entries(value)) {
    if (
      !isWorkflowInputKey(key) ||
      !validValue(v) ||
      (definition &&
        !definition.spec.inputs?.some(
          (i) =>
            i.key === key &&
            (i.type === 'text' ||
              (isResourceInput(i) && readManagedRef(i.kind, v) !== null)),
        ))
    )
      throw new BadRequestException(
        'Saved values must be for a text input, or name an object for an input that picks one.',
      );
    result[key] = v;
  }
  return result;
}

export function resolveWorkflowInputs(
  workflow: Binding,
  definition: AutomationDefinition,
  supplied?: Record<string, string>,
  withoutDefaults?: ReadonlySet<string>,
) {
  refuseMachineKeys(definition, supplied);
  const declared = (definition.spec.inputs ?? []).filter(
    (input) => !isMachineInput(input),
  );
  if (
    supplied !== undefined &&
    (!isRecord(supplied) ||
      Object.keys(supplied).some((k) => !declared.some((i) => i.key === k)))
  )
    throw new WorkflowInputsError(
      'Only declared workflow inputs are accepted.',
    );
  const saved = savedValues(workflow);
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const input of declared) {
    const allowDefault = !withoutDefaults?.has(input.key);
    let value =
      allowDefault && !isResourceInput(input) ? input.default : undefined;
    if (supplied && Object.hasOwn(supplied, input.key))
      value = supplied[input.key];
    else if (
      allowDefault &&
      input.type === 'secret' &&
      Object.hasOwn(saved, input.key)
    )
      value = openSecret(inputContext(workflow, input.key), saved[input.key]);
    if (value === undefined && !input.required) continue;
    if (!validValue(value) || (input.required && !value.length))
      throw new WorkflowInputsError(
        `Provide a valid value for workflow input "${input.key}".`,
      );
    if (isResourceInput(input) && !readManagedRef(input.kind, value))
      throw new WorkflowInputsError(
        `The workflow input "${input.key}" takes an object of the kind "${input.kind}", written as JSON.`,
      );
    result[input.key] = value;
  }
  return result;
}
