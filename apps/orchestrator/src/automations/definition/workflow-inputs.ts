import { BadRequestException } from '@nestjs/common';
import {
  sealSecret,
  openSecret,
  type SealedSecret,
} from '../../database/secret-envelope';
import type {
  AutomationDefinition,
  WorkflowValueInput,
} from '@rebroid/core/automation/definition';
import {
  isWorkflowInputKey,
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';
import type { Automation } from '../entities/automation.entity';

const validValue = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= maxWorkflowInputValueLength;

export function workflowInputDeclarations(raw: unknown): WorkflowValueInput[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > maxWorkflowInputs)
    throw new BadRequestException('Declare at most 32 workflow inputs.');
  const keys = new Set<string>();
  return raw.map((entry: unknown, index) => {
    if (
      !isRecord(entry) ||
      !isWorkflowInputKey(entry.key) ||
      keys.has(entry.key) ||
      (entry.type !== 'text' && entry.type !== 'secret') ||
      (entry.required !== undefined && typeof entry.required !== 'boolean') ||
      (entry.default !== undefined &&
        (entry.type !== 'text' || !validValue(entry.default))) ||
      Object.keys(entry).some(
        (k) => !['key', 'type', 'required', 'default'].includes(k),
      )
    )
      throw new BadRequestException(
        `Invalid or duplicate declaration at spec.inputs[${index}]. Save secret values separately.`,
      );
    keys.add(entry.key);
    return {
      key: entry.key,
      type: entry.type,
      ...(entry.required === true && { required: true }),
      ...(typeof entry.default === 'string' && { default: entry.default }),
    };
  });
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
      if (!keys.has(k) && !removingSaved)
        throw new BadRequestException(
          'Secret changes must reference a declared secret.',
        );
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
        throw new BadRequestException(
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
  if (!isRecord(value) || Object.keys(value).length > maxWorkflowInputs)
    throw new BadRequestException('Invalid trigger inputs.');
  const result: Record<string, string> = {};
  for (const [key, v] of Object.entries(value)) {
    if (
      !isWorkflowInputKey(key) ||
      !validValue(v) ||
      (definition &&
        !definition.spec.inputs?.some(
          (i) => i.type === 'text' && i.key === key,
        ))
    )
      throw new BadRequestException(
        'Saved text overrides must reference a text input.',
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
  const declared = valueInputs(definition.spec.inputs);
  if (
    supplied !== undefined &&
    (!isRecord(supplied) ||
      Object.keys(supplied).some((k) => !declared.some((i) => i.key === k)))
  )
    throw new BadRequestException(
      'Only declared workflow inputs are accepted.',
    );
  const saved = savedValues(workflow);
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const input of declared) {
    const allowDefault = !withoutDefaults?.has(input.key);
    let value = allowDefault ? input.default : undefined;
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
      throw new BadRequestException(
        `Provide a valid value for workflow input "${input.key}".`,
      );
    result[input.key] = value;
  }
  return result;
}
