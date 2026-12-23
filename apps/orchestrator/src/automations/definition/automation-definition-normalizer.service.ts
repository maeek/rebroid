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
  type AutomationStepOutcome,
} from '@rebroid/core/automation/definition';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import {
  AutomationConditionService,
  type AvailableStepOutputs,
} from '../condition/automation-condition.service';
import { acceptsWorkflowInput } from '@rebroid/core/automation/command-registry';
import {
  machineTypeTargets,
  machineTypePurpose,
} from '@rebroid/core/automation/machine-types';
import { unsupportedSteps } from '@rebroid/core/automation/target-capabilities';
import {
  automationDefinitionFormat,
  automationDefinitionKinds,
  currentStepName,
  isControlStepType,
  upgradeAutomationDefinition,
} from '@rebroid/core/automation/definition-upgrade';
import { controlStepOutputs } from '@rebroid/core/automation/metadata';
import {
  isMachineInput,
  machineTypeOf,
} from '@rebroid/core/automation/workflow-inputs';
import {
  workflowInputDeclarations,
  workflowInputReference,
} from './workflow-inputs';
import { normalizeActionInputs } from './automation-action-input-bindings';
import { namedSteps } from './named-steps';
import { currentAutomationDefinitionFormat } from './stored-automation-definition';
import { normalizeAutomationTags } from '../tags/automation-tags';
import {
  normalizePositiveInteger,
  normalizeStepId,
} from './automation-definition-normalizer.utils';

@Injectable()
export class AutomationDefinitionNormalizerService {
  constructor(
    private readonly registry: AutomationCommandRegistryService,
    private readonly conditions: AutomationConditionService,
  ) {}

  normalize(received: unknown): AutomationDefinition {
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

    const seenIds = new Set<string>();
    const steps = this.normalizeSteps(
      spec.steps,
      seenIds,
      'spec.steps',
      new Map(),
    );

    this.validateJumpTargets(steps);
    const inputs = workflowInputDeclarations(spec.inputs);
    visitAutomationSteps(steps, (step) => {
      if (!('uses' in step)) return;
      for (const [field, value] of Object.entries(step.with)) {
        const key = workflowInputReference(value);
        if (!key) continue;
        const input = inputs.find((i) => i.key === key);
        if (!input)
          throw new BadRequestException(
            `Step "${step.id}" references an undeclared workflow input.`,
          );
        if (isMachineInput(input))
          throw new BadRequestException(
            `Step "${step.id}" uses the machine input "${key}" as a value. Use target.name or target.id instead.`,
          );
        if (!acceptsWorkflowInput(step.uses, field, input.type))
          throw new BadRequestException(
            'Secret inputs can only be used as the text of a UI text assertion.',
          );
      }
    });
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
      machineTypeTargets[type],
    );
    if (steps.length === 0) return;
    throw new BadRequestException(
      `${machineTypePurpose(type)}. These steps do not work there: ${namedSteps(steps)}.`,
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
    availableStepOutputs: AvailableStepOutputs,
  ): AutomationDefinitionStep[] {
    const scope = new Map(availableStepOutputs);
    const steps: AutomationDefinitionStep[] = [];
    for (const [index, rawStep] of rawSteps.entries()) {
      const step = this.normalizeStep(
        rawStep,
        index,
        seenIds,
        `${path}[${index}]`,
        scope,
      );
      steps.push(step);
      scope.set(step.id, this.outputsForStep(step));
    }
    return steps;
  }

  private normalizeStep(
    rawStep: unknown,
    index: number,
    seenIds: Set<string>,
    path: string,
    availableStepOutputs: AvailableStepOutputs,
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
      return this.normalizeConditionStep(
        rawStep,
        id,
        path,
        seenIds,
        availableStepOutputs,
      );
    }

    if (type === 'switch') {
      return this.normalizeSwitchStep(
        rawStep,
        id,
        path,
        seenIds,
        availableStepOutputs,
      );
    }

    if (type === 'repeat') {
      return this.normalizeRepeatStep(
        rawStep,
        id,
        path,
        seenIds,
        availableStepOutputs,
      );
    }

    if (type === 'ref') {
      return this.normalizeRefStep(rawStep, id);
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
    return this.normalizeActionStep(
      rawStep,
      id,
      path,
      seenIds,
      availableStepOutputs,
    );
  }

  private normalizeConditionStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    availableStepOutputs: AvailableStepOutputs,
  ) {
    const condition = this.conditions.normalizeExpression(
      rawStep.condition,
      `${path}.condition`,
    );
    this.conditions.validateExpressionReferences(
      condition,
      availableStepOutputs,
      `${path}.condition`,
    );
    const branchOutputs = forkAutomationStepScope(availableStepOutputs, {
      id,
      kind: 'condition',
      outputs: controlStepOutputs['flow.condition'],
    });
    return {
      id,
      type: 'condition' as const,
      condition,
      then: this.normalizeNestedSteps(
        rawStep.then,
        seenIds,
        `${path}.then`,
        id,
        branchOutputs,
      ),
      ...(rawStep.else === undefined
        ? {}
        : {
            else: this.normalizeNestedSteps(
              rawStep.else,
              seenIds,
              `${path}.else`,
              id,
              branchOutputs,
            ),
          }),
    };
  }

  private normalizeSwitchStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    availableStepOutputs: AvailableStepOutputs,
  ) {
    if (!Array.isArray(rawStep.cases)) {
      throw new BadRequestException(`Step "${id}" cases must be an array.`);
    }
    const caseOutputs = forkAutomationStepScope(availableStepOutputs, {
      id,
      kind: 'switch',
      outputs: controlStepOutputs['flow.switch'],
    });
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
            caseOutputs,
          ),
        };
      },
    );
    return {
      id,
      type: 'switch' as const,
      value: this.normalizeSwitchValueRef(
        rawStep.value,
        `${path}.value`,
        availableStepOutputs,
      ),
      cases,
      ...(rawStep.default === undefined
        ? {}
        : {
            default: this.normalizeNestedSteps(
              rawStep.default,
              seenIds,
              `${path}.default`,
              id,
              caseOutputs,
            ),
          }),
    };
  }

  private normalizeRepeatStep(
    rawStep: Record<string, unknown>,
    id: string,
    path: string,
    seenIds: Set<string>,
    availableStepOutputs: AvailableStepOutputs,
  ) {
    const count =
      rawStep.count === undefined
        ? undefined
        : normalizePositiveInteger(rawStep.count, `Step "${id}" count`);
    const predicate =
      rawStep.while === undefined
        ? undefined
        : this.conditions.normalizeExpression(rawStep.while, `${path}.while`);
    if (predicate) {
      this.conditions.validateExpressionReferences(
        predicate,
        availableStepOutputs,
        `${path}.while`,
      );
    }
    if (count === undefined && predicate === undefined) {
      throw new BadRequestException(`Step "${id}" must define count or while.`);
    }
    if (count !== undefined && predicate !== undefined) {
      throw new BadRequestException(
        `Step "${id}" cannot define both count and while.`,
      );
    }
    const maxIterations = normalizePositiveInteger(
      rawStep.maxIterations ?? count,
      `Step "${id}" maxIterations`,
    );
    if (maxIterations > 1000) {
      throw new BadRequestException(
        `Step "${id}" maxIterations must be 1000 or fewer.`,
      );
    }
    return {
      id,
      type: 'repeat' as const,
      ...(count === undefined ? {} : { count }),
      ...(predicate === undefined ? {} : { while: predicate }),
      maxIterations,
      steps: this.normalizeNestedSteps(
        rawStep.steps,
        seenIds,
        `${path}.steps`,
        id,
        availableStepOutputs,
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
    scope: AvailableStepOutputs,
  ): AutomationActionStep {
    const uses = typeof rawStep.uses === 'string' ? rawStep.uses.trim() : '';
    const input = rawStep.with === undefined ? {} : rawStep.with;
    if (!isRecord(input)) {
      throw new BadRequestException(`Step "${id}" with must be an object.`);
    }
    const step: AutomationActionStep = {
      id,
      uses,
      with: normalizeActionInputs(
        this.registry,
        this.conditions,
        uses,
        input,
        scope,
        `${path}.with`,
      ),
    };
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
    const branchScope = new Map(scope).set(id, this.outputsForStep(step));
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

  private normalizeStepOutcome(
    raw: unknown,
    id: string,
    key: string,
    path: string,
    seenIds: Set<string>,
    scope: AvailableStepOutputs,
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
    availableStepOutputs: AvailableStepOutputs,
  ) {
    if (!Array.isArray(rawSteps) || rawSteps.length === 0) {
      throw new BadRequestException(`Step "${id}" ${path} must contain steps.`);
    }
    return this.normalizeSteps(rawSteps, seenIds, path, availableStepOutputs);
  }

  private normalizeSwitchValueRef(
    value: unknown,
    path: string,
    availableStepOutputs: AvailableStepOutputs,
  ) {
    const ref = this.conditions.normalizeValueRef(value, path);
    this.conditions.validateValueRef(ref, availableStepOutputs, path);
    return ref;
  }

  private outputsForStep(
    step: AutomationDefinitionStep,
  ): readonly AutomationCommandOutputMetadata[] {
    return 'uses' in step
      ? this.registry.outputsFor(step.uses)
      : (controlStepOutputs[`flow.${step.type}`] ?? []);
  }
}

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
