import { BadRequestException } from '@nestjs/common';
import {
  visitAutomationSteps,
  type AutomationCommandOutputMetadata,
  type AutomationDefinitionStep,
  type AutomationForEach,
  type AutomationMachinesStep,
} from '@rebroid/core/automation/definition';
import {
  isWorkflowMachineType,
  machineTypeNouns,
  machineTypeTargets,
  targetNouns,
  workflowMachineTypes,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import { managedKindTargets } from '@rebroid/core/automation/management/action';
import {
  conditionOperators,
  unaryOperators,
} from '@rebroid/core/automation/metadata';
import { isSameTarget } from '@rebroid/core/automation/stored-target';
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities';
import {
  workflowTargetSchema,
  type WorkflowTargetRef,
} from '@rebroid/core/automation/targets';
import { isRecord } from '../../common/object-record';
import {
  checkValueRef,
  normalizeValueRef,
  type ValueScope,
} from '../condition/value-refs';
import {
  normalizePositiveInteger,
  normalizeWholeNumber,
} from './automation-definition-normalizer.utils';
import { assertWritten } from './management-input';

/** The most machines that one block goes through. */
export const maxBlockMachines = 50;

type ItemMetadata = Pick<AutomationCommandOutputMetadata, 'kind' | 'item'>;

/** The list of a For each, with what is known about its entries. */
export const normalizeForEach = (
  raw: unknown,
  scope: ValueScope,
  path: string,
): { forEach: AutomationForEach; entries: ItemMetadata } => {
  if (!isRecord(raw)) {
    throw new BadRequestException(`${path} must be an object.`);
  }
  const { items, entries } = normalizeItems(raw.items, scope, `${path}.items`);
  const where =
    raw.where === undefined
      ? undefined
      : normalizeWhere(raw.where, entries, `${path}.where`);
  return {
    entries,
    forEach: {
      items,
      ...(where && { where }),
      ...(raw.skip !== undefined && {
        skip: normalizeWholeNumber(raw.skip, `${path}.skip`),
      }),
      ...(raw.limit !== undefined && {
        limit: normalizePositiveInteger(raw.limit, `${path}.limit`),
      }),
    },
  };
};

const normalizeItems = (raw: unknown, scope: ValueScope, path: string) => {
  if (Array.isArray(raw)) {
    if (raw.length === 0) {
      throw new BadRequestException(`${path} must not be empty.`);
    }
    assertWritten(raw, path);
    return { items: raw as unknown[], entries: { item: plainTypeOf(raw) } };
  }
  const items = normalizeValueRef(raw, path);
  const output = checkValueRef(items, scope, path);
  if (output?.type !== 'array') {
    throw new BadRequestException(
      `${path} must be a list, or an output that is one.`,
    );
  }
  return { items, entries: output };
};

/** What the entries of a written list are, when all are the same plain type. */
const plainTypeOf = (entries: readonly unknown[]) =>
  (['string', 'number', 'boolean'] as const).find((type) =>
    entries.every((entry) => typeof entry === type),
  );

const normalizeWhere = (
  raw: unknown,
  { item }: ItemMetadata,
  path: string,
): NonNullable<AutomationForEach['where']> => {
  if (!Array.isArray(raw)) {
    throw new BadRequestException(`${path} must be a list.`);
  }
  const fields =
    typeof item === 'string' ? ['item'] : item?.map(({ key }) => key);
  return raw.map((rule: unknown, index) => {
    const rulePath = `${path}[${index}]`;
    const given = isRecord(rule) ? rule : {};
    const operator = conditionOperators.find((o) => o === given.operator);
    if (!operator) {
      throw new BadRequestException(`${rulePath}.operator is invalid.`);
    }
    const key = typeof given.key === 'string' ? given.key.trim() : '';
    if (!key || (fields && !fields.includes(key))) {
      throw new BadRequestException(
        `${rulePath}.key must name ${fields ? `one of ${fields.join(', ')}` : 'a field of an entry'}.`,
      );
    }
    if (unaryOperators.has(operator)) return { key, operator };
    if (given.value === undefined) {
      throw new BadRequestException(`${rulePath}.value is required.`);
    }
    assertWritten(given.value, `${rulePath}.value`);
    return { key, operator, value: given.value };
  });
};

/** A block on machines without its steps. */
export const normalizeMachinesBlock = (
  raw: Record<string, unknown>,
  scope: ValueScope,
  path: string,
): Omit<AutomationMachinesStep, 'id' | 'type' | 'name' | 'steps'> => {
  const { machineType, startIfNeeded } = raw;
  if (!isWorkflowMachineType(machineType)) {
    throw new BadRequestException(
      `${path}.machineType must be one of ${workflowMachineTypes.join(', ')}.`,
    );
  }
  if (startIfNeeded !== undefined && typeof startIfNeeded !== 'boolean') {
    throw new BadRequestException(
      `${path}.startIfNeeded must be true or false.`,
    );
  }
  if (startIfNeeded && machineType !== 'android') {
    throw new BadRequestException(
      `${path}.startIfNeeded is for Android devices. Start ${machineTypeNouns[machineType]} with a step.`,
    );
  }
  const whenBusy = oneOf(
    raw.whenBusy,
    ['fail', 'skip'] as const,
    `${path}.whenBusy`,
  );
  const onMachineFailure = oneOf(
    raw.onMachineFailure,
    ['finish', 'stop', 'ignore'] as const,
    `${path}.onMachineFailure`,
  );
  return {
    machineType,
    on: normalizeMachines(raw.on, machineType, scope, `${path}.on`),
    ...(startIfNeeded && { startIfNeeded }),
    ...(whenBusy && { whenBusy }),
    ...(onMachineFailure && { onMachineFailure }),
  };
};

const oneOf = <Choice extends string>(
  value: unknown,
  choices: readonly Choice[],
  path: string,
) => {
  if (value === undefined) return undefined;
  const choice = choices.find((known) => known === value);
  if (!choice) {
    throw new BadRequestException(
      `${path} must be one of ${choices.join(', ')}.`,
    );
  }
  return choice;
};

const normalizeMachines = (
  raw: unknown,
  machineType: WorkflowMachineType,
  scope: ValueScope,
  path: string,
): AutomationMachinesStep['on'] => {
  const target = machineTypeTargets[machineType];
  if (!Array.isArray(raw)) {
    const ref = normalizeValueRef(raw, path);
    const output = checkValueRef(ref, scope, path);
    const namesMachine =
      (ref.source === 'stepOutput' || ref.source === 'input') &&
      (output?.type === 'unknown' ||
        (output?.kind !== undefined &&
          managedKindTargets[output.kind] === target));
    if (namesMachine) return ref;
    throw new BadRequestException(
      `${path} must be a list of machines of the type ${machineType}, or an output or input that names them.`,
    );
  }
  const isEmpty = raw.length === 0 && !scope.mayBeIncomplete;
  if (isEmpty || raw.length > maxBlockMachines) {
    throw new BadRequestException(
      `${path} must name from 1 to ${maxBlockMachines} machines.`,
    );
  }
  const seen: WorkflowTargetRef[] = [];
  return raw.map((entry: unknown, index) => {
    const machine = normalizeWrittenMachine(entry, `${path}[${index}]`, target);
    if (seen.some((other) => isSameTarget(other, machine))) {
      throw new BadRequestException(`${path}[${index}] is there twice.`);
    }
    seen.push(machine);
    return machine;
  });
};

/** A machine that is written in the workflow, with the name that people read. */
export const normalizeWrittenMachine = (
  entry: unknown,
  path: string,
  wanted?: WorkflowTargetKind,
): WorkflowTargetRef & { label?: string } => {
  const { label, ...ref } = isRecord(entry) ? entry : {};
  const machine = workflowTargetSchema.safeParse(ref);
  if (!machine.success || (wanted && machine.data.kind !== wanted)) {
    throw new BadRequestException(
      `${path} must name ${wanted ? targetNouns[wanted] : 'a machine'}.`,
    );
  }
  return {
    ...machine.data,
    ...(typeof label === 'string' && { label: label.slice(0, 200) }),
  };
};

/** Blocks do not nest: each machine of one is a run that holds one machine. */
export const assertBlocksDoNotNest = (
  steps: readonly AutomationDefinitionStep[],
) =>
  visitAutomationSteps(steps, (step, block) => {
    if (block && !('uses' in step) && step.type === 'machines') {
      throw new BadRequestException(
        `Step "${step.id}" cannot run on machines inside "${block.id}", which already does.`,
      );
    }
  });

/**
 * What the steps at the end of a list can read: how the run went, and the outputs of every step before them, also of
 * those in a branch or a loop. Steps on the machines of a block belong to runs of their own.
 */
export const scopeAtEnd = (
  scope: ValueScope,
  steps: readonly AutomationDefinitionStep[],
  outputsOf: (
    step: AutomationDefinitionStep,
  ) => readonly AutomationCommandOutputMetadata[],
): ValueScope => {
  const outputs = new Map(scope.outputs);
  visitAutomationSteps(steps, (step, block) => {
    if (!block) outputs.set(step.id, outputsOf(step));
  });
  return { ...scope, outputs, atEnd: true };
};
