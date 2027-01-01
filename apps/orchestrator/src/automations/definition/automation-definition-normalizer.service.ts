import { isRecord } from '../../common/object-record';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AUTOMATION_API_VERSION,
  AUTOMATION_KIND,
  AUTOMATION_REF_MAX_JUMPS,
  AutomationDefinition,
  automationJumpTargets,
  toStepTree,
  AutomationCommandOutputMetadata,
  forkAutomationStepScope,
  visitAutomationSteps,
  AutomationDefinitionMetadata,
  AutomationDefinitionStep,
  AutomationSwitchCase,
  AUTOMATION_STEP_OUTCOMES,
  AUTOMATION_STEP_TIMEOUT_MAX_MS,
  AUTOMATION_STEP_TIMEOUT_MIN_MS,
  type AutomationActionStep,
  type AutomationMachinesStep,
  type AutomationStepOutcome,
} from '@rebroid/core/automation/definition';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { AutomationConditionService } from '../condition/automation-condition.service';
import {
  checkExpressionRefs,
  checkValueRef,
  normalizeValueRef,
  type ValueScope,
} from '../condition/value-refs';
import { normalizeCommandOutputs } from '@rebroid/core/automation/command-registry';
import {
  machineTypeTargets,
  machineTypePurpose,
  workflowMachineTypes,
} from '@rebroid/core/automation/machine-types';
import { unsupportedSteps } from '@rebroid/core/automation/target-capabilities';
import {
  automationDefinitionFormat,
  automationDefinitionKinds,
  currentStepName,
  isControlStepType,
  upgradeAutomationDefinition,
} from '@rebroid/core/automation/definition-upgrade';
import { isManagementStep } from '@rebroid/core/automation/management/action';
import { managementAction } from '@rebroid/core/automation/management/find-action';
import {
  controlStepOutputs,
  forEachOutputs,
} from '@rebroid/core/automation/metadata';
import {
  machineInputs,
  machineTypeOf,
} from '@rebroid/core/automation/workflow-inputs';
import {
  workflowRunOutputs,
  workflowRunUses,
} from '@rebroid/core/automation/workflow-run-step';
import { workflowInputDeclarations } from './workflow-inputs';
import { assertNotPicked, normalizeManagementInput } from './management-input';
import {
  assertBlocksDoNotNest,
  normalizeForEach,
  normalizeMachinesBlock,
  scopeAtEnd,
} from './automation-blocks';
import { normalizeActionInputs } from './automation-action-input-bindings';
import { namedSteps } from './named-steps';
import { normalizeWorkflowRunInput } from './workflow-run-input';
import { currentAutomationDefinitionFormat } from './stored-automation-definition';
import { normalizeAutomationTags } from '../tags/automation-tags';
import {
  assertReadableDepth,
  normalizePositiveInteger,
  normalizeStepId,
  normalizeStepName,
} from './automation-definition-normalizer.utils';

@Injectable()
export class AutomationDefinitionNormalizerService {
  constructor(
    private readonly registry: AutomationCommandRegistryService,
    private readonly conditions: AutomationConditionService,
  ) {}

  normalize(
    received: unknown,
    { mayBeIncomplete }: Pick<ValueScope, 'mayBeIncomplete'> = {},
  ): AutomationDefinition {
    assertReadableDepth(received);
    const upgraded = upgradeAutomationDefinition(received);
    if (!isRecord(received) || !isRecord(upgraded)) {
      throw new BadRequestException('Automation definition must be an object.');
    }
    assertReadableFormat(received);
    const raw = upgraded;

    const metadata = this.normalizeMetadata(raw.metadata);
    const spec = isRecord(raw.spec) ? raw.spec : null;
    if (!spec || !Array.isArray(spec.steps) || spec.steps.length === 0) {
      throw new BadRequestException(
        'spec.steps must contain at least one step.',
      );
    }

    const inputs = workflowInputDeclarations(spec.inputs);
    const steps = this.normalizeSteps(
      spec.steps,
      new Set(),
      'spec.steps',
      {
        outputs: new Map(),
        inputs,
        machineType: machineInputs(inputs).at(0)?.type ?? null,
        ...(mayBeIncomplete && { mayBeIncomplete }),
      },
      true,
    );

    this.validateJumpTargets(steps);
    assertBlocksDoNotNest(steps);
    const definition: AutomationDefinition = {
      apiVersion: AUTOMATION_API_VERSION,
      kind: AUTOMATION_KIND,
      metadata,
      spec: { inputs, steps },
    };
    this.assertStepsFitType(definition);
    return definition;
  }

  private assertStepsFitType(definition: AutomationDefinition) {
    const type = machineTypeOf(definition);
    const steps = unsupportedSteps(
      definition,
      (uses) => this.registry.needsOf(uses),
      type === null ? null : machineTypeTargets[type],
    );
    if (steps.length === 0) return;
    const hint =
      type === null
        ? ` To run on a machine, add an input with the key "machine" and one of the types ${workflowMachineTypes.join(', ')}.`
        : '';
    throw new BadRequestException(
      `${machineTypePurpose(type)}. These steps do not work there: ${namedSteps(steps)}.${hint}`,
    );
  }

  private normalizeMetadata(value: unknown): AutomationDefinitionMetadata {
    if (!isRecord(value)) {
      throw new BadRequestException('metadata must be an object.');
    }
    if (typeof value.name !== 'string' || !value.name.trim()) {
      throw new BadRequestException('metadata.name is required.');
    }
    const description =
      typeof value.description === 'string' && value.description.trim()
        ? value.description.trim()
        : undefined;
    const tags = normalizeAutomationTags(value.tags, 'metadata.tags');
    return {
      name: value.name.trim(),
      ...(description ? { description } : {}),
      ...(tags ? { tags } : {}),
    };
  }

  private normalizeSteps(
    rawSteps: unknown[],
    seenIds: Set<string>,
    path: string,
    scope: ValueScope,
    /** Whether the last step may be the one that always runs. */
    mayHaveEnd = false,
  ): AutomationDefinitionStep[] {
    const outputs = new Map(scope.outputs);
    const steps: AutomationDefinitionStep[] = [];
    for (const [index, rawStep] of rawSteps.entries()) {
      const isEnd = isRecord(rawStep) && rawStep.type === 'always';
      if (isEnd && !(mayHaveEnd && index === rawSteps.length - 1)) {
        throw new BadRequestException(
          `${path}[${index}] always runs at the end, so it must be the last step of the workflow or of a block on machines.`,
        );
      }
      const step = this.normalizeStep(
        rawStep,
        index,
        seenIds,
        `${path}[${index}]`,
        isEnd
          ? scopeAtEnd(scope, steps, (earlier) => this.outputsForStep(earlier))
          : { ...scope, outputs },
      );
      steps.push(step);
      outputs.set(step.id, this.outputsForStep(step));
    }
    return steps;
  }

  private normalizeStep(
    rawStep: unknown,
    index: number,
    seenIds: Set<string>,
    path: string,
    scope: ValueScope,
  ): AutomationDefinitionStep {
    const step = this.normalizeUnnamedStep(
      rawStep,
      index,
      seenIds,
      path,
      scope,
    );
    const name = isRecord(rawStep) && normalizeStepName(rawStep.name);
    return name ? Object.assign({ id: step.id, name }, step) : step;
  }

  private normalizeUnnamedStep(
    rawStep: unknown,
    index: number,
    seenIds: Set<string>,
    path: string,
    scope: ValueScope,
  ): AutomationDefinitionStep {
    if (!isRecord(rawStep)) {
      throw new BadRequestException(`Step ${index + 1} must be an object.`);
    }

    const type = isControlStepType(rawStep.type) ? rawStep.type : null;
    const id = normalizeStepId(rawStep.id, type ?? rawStep.uses, index);
    if (seenIds.has(id)) {
      throw new BadRequestException(`Duplicate step id "${id}".`);
    }
    seenIds.add(id);

    if (type === 'condition') {
      return this.normalizeConditionStep(rawStep, id, path, seenIds, scope);
    }

    if (type === 'switch') {
      return this.normalizeSwitchStep(rawStep, id, path, seenIds, scope);
    }

    if (type === 'repeat') {
      return this.normalizeRepeatStep(rawStep, id, path, seenIds, scope);
    }

    if (type === 'ref') {
      return this.normalizeRefStep(rawStep, id);
    }

    if (type === 'machines') {
      return this.normalizeMachinesStep(rawStep, id, path, seenIds, scope);
    }

    if (type === 'always') {
      return {
        id,
        type,
        steps: this.normalizeNestedSteps(
          rawStep.steps,
          seenIds,
          `${path}.steps`,
          id,
          scope,
        ),
      };
    }

    if (typeof rawStep.uses !== 'string' || !rawStep.uses.trim()) {
      throw new BadRequestException(`Step ${index + 1} must define uses.`);
    }
    const uses = rawStep.uses.trim();
    const name = currentStepName(uses);
    if (name !== uses) {
      throw new BadRequestException(
        `"${uses}" is called "${name}" in this format.`,
      );
    }
    return this.normalizeActionStep(rawStep, id, path, seenIds, scope);
  }

  private normalizeConditionStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    scope: ValueScope,
  ) {
    const condition = this.conditions.normalizeExpression(
      rawStep.condition,
      `${path}.condition`,
    );
    checkExpressionRefs(condition, scope, `${path}.condition`);
    const branchScope = withOwnOutputs(scope, id, 'condition');
    return {
      id,
      type: 'condition' as const,
      condition,
      then: this.normalizeNestedSteps(
        rawStep.then,
        seenIds,
        `${path}.then`,
        id,
        branchScope,
      ),
      ...(rawStep.else === undefined
        ? {}
        : {
            else: this.normalizeNestedSteps(
              rawStep.else,
              seenIds,
              `${path}.else`,
              id,
              branchScope,
            ),
          }),
    };
  }

  private normalizeSwitchStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    scope: ValueScope,
  ) {
    if (!Array.isArray(rawStep.cases)) {
      throw new BadRequestException(`Step "${id}" cases must be an array.`);
    }
    const caseScope = withOwnOutputs(scope, id, 'switch');
    const cases: AutomationSwitchCase[] = rawStep.cases.map(
      (rawCase, caseIndex) => {
        if (!isRecord(rawCase)) {
          throw new BadRequestException(
            `Step "${id}" case ${caseIndex + 1} must be an object.`,
          );
        }
        return {
          value: rawCase.value,
          steps: this.normalizeNestedSteps(
            rawCase.steps,
            seenIds,
            `${path}.cases[${caseIndex}].steps`,
            id,
            caseScope,
          ),
        };
      },
    );
    const value = normalizeValueRef(rawStep.value, `${path}.value`);
    checkValueRef(value, scope, `${path}.value`);
    return {
      id,
      type: 'switch' as const,
      value,
      cases,
      ...(rawStep.default === undefined
        ? {}
        : {
            default: this.normalizeNestedSteps(
              rawStep.default,
              seenIds,
              `${path}.default`,
              id,
              caseScope,
            ),
          }),
    };
  }

  private normalizeRepeatStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    scope: ValueScope,
  ) {
    const count =
      rawStep.count === undefined
        ? undefined
        : normalizePositiveInteger(rawStep.count, `Step "${id}" count`);
    const predicate =
      rawStep.while === undefined
        ? undefined
        : this.conditions.normalizeExpression(rawStep.while, `${path}.while`);
    const list =
      rawStep.forEach === undefined
        ? undefined
        : normalizeForEach(rawStep.forEach, scope, `${path}.forEach`);
    const modes = [count, predicate, list].filter((mode) => mode !== undefined);
    if (modes.length === 0) {
      throw new BadRequestException(
        `Step "${id}" must define count, while or forEach.`,
      );
    }
    if (modes.length > 1) {
      throw new BadRequestException(
        `Step "${id}" can only define one of count, while and forEach.`,
      );
    }
    const maxIterations = normalizePositiveInteger(
      rawStep.maxIterations ?? count ?? list?.forEach.limit,
      `Step "${id}" maxIterations`,
    );
    if (maxIterations > 1000) {
      throw new BadRequestException(
        `Step "${id}" maxIterations must be 1000 or fewer.`,
      );
    }
    const steps = this.normalizeNestedSteps(
      rawStep.steps,
      seenIds,
      `${path}.steps`,
      id,
      list ? withOutputsOf(scope, [[id, forEachOutputs(list.entries)]]) : scope,
    );
    if (predicate) {
      // It is asked before each round, so it can read the round before. In the first one those values are missing.
      const body = steps.map(
        (step) => [step.id, this.outputsForStep(step)] as const,
      );
      checkExpressionRefs(
        predicate,
        withOutputsOf(scope, body),
        `${path}.while`,
      );
    }
    return {
      id,
      type: 'repeat' as const,
      ...(count === undefined ? {} : { count }),
      ...(predicate === undefined ? {} : { while: predicate }),
      ...(list && { forEach: list.forEach }),
      maxIterations,
      steps,
    };
  }

  private normalizeMachinesStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    { outputs, inputs, ...scope }: ValueScope,
  ): AutomationMachinesStep {
    const block = normalizeMachinesBlock(
      rawStep,
      { ...scope, outputs, inputs },
      path,
    );
    return {
      id,
      type: 'machines',
      ...block,
      // Each machine gets a run of its own, so these steps know nothing about how this one went.
      steps: this.normalizeNestedSteps(
        rawStep.steps,
        seenIds,
        `${path}.steps`,
        id,
        { outputs, inputs, machineType: block.machineType },
        true,
      ),
    };
  }

  private normalizeRefStep(rawStep: Record<string, unknown>, id: string) {
    if (typeof rawStep.target !== 'string' || !rawStep.target.trim()) {
      throw new BadRequestException(`Step "${id}" must define target.`);
    }
    const maxJumps = normalizePositiveInteger(
      rawStep.maxJumps,
      `Step "${id}" maxJumps`,
    );
    if (maxJumps > AUTOMATION_REF_MAX_JUMPS) {
      throw new BadRequestException(
        `Step "${id}" maxJumps must be ${AUTOMATION_REF_MAX_JUMPS} or fewer.`,
      );
    }
    return {
      id,
      type: 'ref' as const,
      target: rawStep.target.trim(),
      maxJumps,
    };
  }

  /** A ref may only jump back, so every loop it makes is bounded and step outputs stay in scope. */
  private validateJumpTargets(steps: AutomationDefinitionStep[]) {
    const targets = automationJumpTargets(toStepTree(steps));
    visitAutomationSteps(steps, (step) => {
      if ('uses' in step || step.type !== 'ref') return;
      if (!targets.get(step.id)?.has(step.target)) {
        throw new BadRequestException(
          `Step "${step.id}" target must be an earlier step in its list or an enclosing block.`,
        );
      }
    });
  }

  private normalizeActionStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    scope: ValueScope,
  ): AutomationActionStep {
    const uses = typeof rawStep.uses === 'string' ? rawStep.uses.trim() : '';
    const input = rawStep.with === undefined ? {} : rawStep.with;
    if (!isRecord(input)) {
      throw new BadRequestException(`Step "${id}" with must be an object.`);
    }
    const step: AutomationActionStep = {
      id,
      uses,
      with: this.normalizeInput(
        { id, uses, with: input },
        scope,
        `${path}.with`,
      ),
    };
    if (rawStep.keep === true && managementAction(uses)?.creates)
      step.keep = true;
    if (rawStep.timeoutMs !== undefined) {
      const timeoutMs = rawStep.timeoutMs;
      if (
        typeof timeoutMs !== 'number' ||
        !Number.isInteger(timeoutMs) ||
        timeoutMs < AUTOMATION_STEP_TIMEOUT_MIN_MS ||
        timeoutMs > AUTOMATION_STEP_TIMEOUT_MAX_MS
      ) {
        throw new BadRequestException(
          `Step "${id}" timeoutMs must be a whole number from ${AUTOMATION_STEP_TIMEOUT_MIN_MS} to ${AUTOMATION_STEP_TIMEOUT_MAX_MS}.`,
        );
      }
      step.timeoutMs = timeoutMs;
    }
    // Outcome branches can read this step's outputs, including a failure summary.
    const branchScope = withOutputsOf(scope, [[id, this.outputsForStep(step)]]);
    for (const key of AUTOMATION_STEP_OUTCOMES) {
      const outcome = this.normalizeStepOutcome(
        rawStep[key],
        id,
        key,
        `${path}.${key}`,
        seenIds,
        branchScope,
      );
      if (outcome !== undefined) step[key] = outcome;
    }
    return step;
  }

  private normalizeInput(
    step: AutomationActionStep,
    scope: ValueScope,
    path: string,
  ) {
    if (step.uses === workflowRunUses)
      return normalizeWorkflowRunInput(step.with, scope, path);
    if (!isManagementStep(step.uses))
      return normalizeActionInputs(this.registry, step, scope, path);
    const action = managementAction(step.uses);
    if (!action)
      throw new BadRequestException(
        `Rebroid does not know the step "${step.uses}". It may be from a newer release.`,
      );
    if (action.losesData) assertNotPicked(step.with, scope, path);
    return normalizeManagementInput(action.fields, step.with, scope, path);
  }

  private normalizeStepOutcome(
    raw: unknown,
    id: string,
    key: string,
    path: string,
    seenIds: Set<string>,
    scope: ValueScope,
  ): AutomationStepOutcome | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (raw === 'continue' || raw === 'stop' || raw === 'fail') return raw;
    const steps = isRecord(raw) ? raw.steps : raw;
    if (Array.isArray(steps)) {
      return {
        steps: this.normalizeNestedSteps(
          steps,
          seenIds,
          `${path}.steps`,
          id,
          scope,
        ),
      };
    }
    throw new BadRequestException(
      `Step "${id}" ${key} must be continue, stop, fail or a list of steps.`,
    );
  }

  private normalizeNestedSteps(
    rawSteps: unknown,
    seenIds: Set<string>,
    path: string,
    id: string,
    scope: ValueScope,
    mayHaveEnd = false,
  ) {
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
      throw new BadRequestException(`Step "${id}" ${path} must contain steps.`);
    }
    return this.normalizeSteps(rawSteps, seenIds, path, scope, mayHaveEnd);
  }

  private outputsForStep(
    step: AutomationDefinitionStep,
  ): readonly AutomationCommandOutputMetadata[] {
    if (!('uses' in step)) return controlStepOutputs[`flow.${step.type}`] ?? [];
    if (step.uses === workflowRunUses)
      return normalizeCommandOutputs([...workflowRunOutputs]);
    return isManagementStep(step.uses)
      ? normalizeCommandOutputs([
          ...(managementAction(step.uses)?.outputs ?? []),
        ])
      : this.registry.outputsFor(step.uses);
  }
}

const withOutputsOf = (
  scope: ValueScope,
  outputs: Iterable<
    readonly [string, readonly AutomationCommandOutputMetadata[]]
  >,
): ValueScope => ({
  ...scope,
  outputs: new Map([...scope.outputs, ...outputs]),
});

/** The branches of a step can read what it decided. */
const withOwnOutputs = (
  scope: ValueScope,
  id: string,
  kind: 'condition' | 'switch',
): ValueScope => ({
  ...scope,
  outputs: forkAutomationStepScope(scope.outputs, {
    id,
    kind,
    outputs: controlStepOutputs[`flow.${kind}`],
  }),
});

/** Refuses a document whose apiVersion or kind this release does not read. */
const assertReadableFormat = ({
  apiVersion,
  kind,
}: Record<string, unknown>) => {
  const format = automationDefinitionFormat(apiVersion);
  if (format !== null && format > currentAutomationDefinitionFormat) {
    throw new BadRequestException(
      `This workflow uses ${String(apiVersion)}, from a newer Rebroid release. Update Rebroid to import it.`,
    );
  }
  const expectedKind =
    format === null ? undefined : automationDefinitionKinds[format];
  if (expectedKind === undefined) {
    throw new BadRequestException(
      `apiVersion must be ${AUTOMATION_API_VERSION}.`,
    );
  }
  if (kind !== expectedKind) {
    throw new BadRequestException(`kind must be ${expectedKind}.`);
  }
};
