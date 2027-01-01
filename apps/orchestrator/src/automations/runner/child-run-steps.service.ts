import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  AutomationActionStep,
  AutomationDefinition,
  AutomationMachinesStep,
} from '@rebroid/core/automation/definition';
import {
  machineTypeTargets,
  machineTypeNouns,
  targetNouns,
  type WorkflowMachineType,
} from '@rebroid/core/automation/machine-types';
import {
  managedKinds,
  managedKindTargets,
} from '@rebroid/core/automation/management/action';
import {
  readManagedRef,
  targetOfRef,
} from '@rebroid/core/automation/management/ref';
import {
  isSameTarget,
  targetIdOf,
} from '@rebroid/core/automation/stored-target';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import {
  isMachineInput,
  machineInputs,
  machineTypeOf,
} from '@rebroid/core/automation/workflow-inputs';
import { isRecord } from '../../common/object-record';
import {
  StepExpiredError,
  StepTimeLimitError,
} from '../../workflow-targets/contracts/machine-ports';
import {
  WORKFLOW_TARGETS,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import type { AutomationCommandResult } from '../commands/automation-command.types';
import { AutomationConditionService } from '../condition/automation-condition.service';
import { maxBlockMachines } from '../definition/automation-blocks';
import { MissingFieldValueError } from '../definition/field-bindings';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  assertSecretsStaySecret,
  resolveWorkflowRunInput,
} from '../definition/workflow-run-input';
import { AutomationsRepository } from '../persistence/automations.repository';
import { automationPublicFailure } from './automation-public-failure';
import type { AutomationExecutionState } from './automation-runner-execution.types';
import {
  AutomationRunStartPolicy,
  type AutomationRunTargetOptions,
} from './automation-runner-options';
import type { StepProgress } from './automation-runner-recorder.service';
import { joinReasons } from './automation-runner-results';
import { machineRunOptions } from './automation-target-request';
import { lineageOf, type ChildRunResult } from './child-runs';

interface NamedMachine {
  target: WorkflowTargetRef;
  name: string;
}

interface StepRunOptions {
  /** Cancels the run that the step waits for. */
  signal: AbortSignal;
  atEnd: boolean;
}

/** How a block went on all of its machines. Without an error it goes on with the next step. */
interface BlockResult {
  output: Record<string, unknown>;
  error?: string;
}

/** Runs the steps that start runs of their own: on each machine of a block, and of another workflow. */
@Injectable()
export class ChildRunStepsService {
  constructor(
    private readonly conditions: AutomationConditionService,
    private readonly workflows: AutomationsRepository,
    @Inject(WORKFLOW_TARGETS) private readonly targets: WorkflowTargetsPort,
  ) {}

  /** The machines of a block, each once. */
  machinesOf(
    { on, machineType }: AutomationMachinesStep,
    state: AutomationExecutionState,
    { atEnd }: Pick<StepRunOptions, 'atEnd'>,
  ): NamedMachine[] {
    const listed = Array.isArray(on) ? on : this.listOf(on, state, atEnd);
    const machines: NamedMachine[] = [];
    for (const entry of listed) {
      const target = targetNamedBy(entry, machineType);
      if (!target)
        throw new BadRequestException(
          `The list of machines has an entry that does not name ${targetNouns[machineTypeTargets[machineType]]}.`,
        );
      if (!machines.some((other) => isSameTarget(other.target, target)))
        machines.push({ target, name: nameOf(entry) ?? targetIdOf(target) });
    }
    if (machines.length > maxBlockMachines)
      throw new BadRequestException(
        `The list has ${machines.length} machines, and a block goes through at most ${maxBlockMachines}. Nothing was done.`,
      );
    return machines;
  }

  private listOf(
    on: Exclude<AutomationMachinesStep['on'], unknown[]>,
    state: AutomationExecutionState,
    atEnd: boolean,
  ): readonly unknown[] {
    if (atEnd && on.source === 'stepOutput') {
      // A step in a loop created several, and its output is only the last.
      const created = state.management.created.filter(
        ({ stepId, action }) =>
          stepId === on.stepId && action.creates?.output === on.outputKey,
      );
      const left = created.filter(({ deleted }) => !deleted);
      if (left.length > 0)
        return left.map(({ ref, outputs }) => ({
          label: outputs.name,
          ...ref,
        }));
      if (created.length > 0)
        throw new MissingFieldValueError('What it names is already deleted.');
    }
    const value = this.conditions.resolveValueRef(on, state);
    if (value === undefined || value === null)
      throw new MissingFieldValueError(
        'There is no value that names machines.',
      );
    // Only an input that picks an object holds it as text. Any other text could come from outside the workflow.
    if (typeof value === 'string' && on.source !== 'input')
      throw new BadRequestException('A text does not name machines.');
    return Array.isArray(value) ? value : [value];
  }

  /** Runs the steps of a block on one machine after another. */
  async runOnMachines(
    step: AutomationMachinesStep,
    machines: readonly NamedMachine[],
    state: AutomationExecutionState,
    {
      signal,
      atEnd,
      report,
    }: StepRunOptions & { report: (progress: StepProgress) => void },
  ): Promise<BlockResult> {
    const { onMachineFailure = 'finish', whenBusy = 'fail' } = step;
    const { workflow } = state.asParent;
    const definition = blockDefinition(workflow.definition, step);
    const isMachineSeen =
      Array.isArray(step.on) ||
      (step.on.source === 'stepOutput' &&
        state.management.writtenLoops.has(step.on.stepId));
    const uncertain = new Set<string>();
    const failed: { name: string; error: string }[] = [];
    let succeeded = 0;
    let skipped = 0;
    for (const [index, { target, name }] of machines.entries()) {
      if (signal.aborted) break;
      report({
        progress: Math.round((index / machines.length) * 100),
        note: `${name} (${index + 1} of ${machines.length})`,
      });
      const { status, error } = await this.runOn(target, step, state, {
        signal,
        atEnd,
        block: { outputs: state.outputsByStepId, uncertain, isMachineSeen },
        workflow: { ...workflow, definition },
      });
      if (status === 'success') succeeded += 1;
      else if (status === 'busy' && whenBusy === 'skip') skipped += 1;
      else {
        failed.push({ name, error: error ?? 'It failed.' });
        if (onMachineFailure === 'stop') break;
      }
    }
    const output = {
      succeeded,
      failed: failed.length,
      skipped,
      failedNames: failed.map(({ name }) => name).join(', '),
    };
    if (failed.length === 0 || onMachineFailure === 'ignore')
      return {
        output: {
          summary: summaryOf(machines.length, output),
          ...output,
        },
      };
    const reasons = failed.map(({ name, error }) => `${name}: ${error}`);
    return {
      output,
      error: `Failed on ${failed.length} of ${machines.length} ${machines.length === 1 ? 'machine' : 'machines'}. ${joinReasons(reasons)}`,
    };
  }

  private async runOn(
    target: WorkflowTargetRef,
    { id: stepId, startIfNeeded }: AutomationMachinesStep,
    state: AutomationExecutionState,
    request: Omit<
      Parameters<AutomationExecutionState['startChild']>[1],
      'stepId' | 'options'
    >,
  ): Promise<ChildRunResult> {
    const { asParent, inputs } = state;
    const { assertInputBindings } = asParent.options;
    try {
      const machine = await this.machineOptions(
        target,
        asParent.run.ownerUserId,
        startIfNeeded,
      );
      return await state.startChild(asParent, {
        ...request,
        stepId,
        options: {
          ...machine,
          ...(inputs && { inputs }),
          ...(assertInputBindings && { assertInputBindings }),
        },
      });
    } catch (error) {
      return {
        runId: null,
        status: 'failed',
        error: automationPublicFailure(error).message,
      };
    }
  }

  /** Runs another workflow of the account, and says how that went. */
  async runWorkflow(
    step: AutomationActionStep,
    state: AutomationExecutionState,
    { signal, atEnd }: StepRunOptions,
  ): Promise<AutomationCommandResult> {
    const { asParent } = state;
    const { ownerUserId } = asParent.run;
    const input = resolveWorkflowRunInput(step.with, (ref) =>
      this.conditions.resolveValueRef(ref, state),
    );
    const id = 'id' in input.workflow ? input.workflow.id : undefined;
    const entity =
      id !== undefined &&
      (await this.workflows.findByOwnerAndId(ownerUserId, id));
    if (!entity)
      throw new ConflictException(
        'The workflow to run is not there. It may have been deleted.',
      );
    const title = `Workflow "${entity.name}"`;
    if (
      lineageOf(asParent).some(
        ({ workflow }) => workflow.entity.id === entity.id,
      )
    )
      throw new ConflictException(
        `${title} led to this step, so it cannot run again here.`,
      );
    const definition = readStoredAutomationDefinition(entity.definitionJson);
    assertSecretsStaySecret(
      step.with.inputs,
      state.secretInputs,
      definition.spec.inputs,
    );
    const target = workflowMachine(title, definition, input.machine);
    const { runId, status, error } = await state.startChild(asParent, {
      stepId: step.id,
      workflow: { entity, definition, ephemeral: false },
      options: {
        ...(target && (await this.machineOptions(target, ownerUserId))),
        inputs: input.inputs,
      },
      atEnd,
      signal,
    });
    const data = { runId, status, error };
    if (status === 'success') return { summary: `${title} succeeded.`, data };
    if (signal.reason instanceof StepTimeLimitError)
      throw new StepExpiredError(
        `${title} took longer than ${Math.round(signal.reason.timeoutMs / 1000)} seconds and was canceled.`,
        'failed',
        { data },
      );
    return {
      summary: `${title} ${outcomeTexts[status]}: ${error ?? 'It failed.'}`,
      outcome: 'failed',
      data,
    };
  }

  /** The machine as it is now. Only a managed device can be started for a run. */
  private async machineOptions(
    target: WorkflowTargetRef,
    ownerUserId: string,
    startIfNeeded = false,
  ): Promise<AutomationRunTargetOptions> {
    if (target.kind !== 'device') return machineRunOptions(target);
    const device = await this.targets
      .providerOf('device')
      .find?.(target, ownerUserId);
    if (device?.attachment) return { targetDeviceId: target.id };
    return {
      targetDeviceId: target.id,
      currentProfileOnly: true,
      startPolicy: startIfNeeded
        ? AutomationRunStartPolicy.StartIfNeeded
        : AutomationRunStartPolicy.RequireRunning,
    };
  }
}

const outcomeTexts: Record<
  Exclude<ChildRunResult['status'], 'success'>,
  string
> = {
  failed: 'failed',
  canceled: 'was canceled',
  busy: 'could not start',
};

const targetNamedBy = (value: unknown, type: WorkflowMachineType) => {
  const wanted = machineTypeTargets[type];
  // Which of the kinds for a target it is makes no difference here: both kinds of devices are named alike.
  const kind = managedKinds.find(
    (known) => managedKindTargets[known] === wanted,
  );
  const ref = kind && readManagedRef(kind, value);
  const target = ref ? targetOfRef(kind, ref) : null;
  return target?.kind === wanted ? target : null;
};

const nameOf = (entry: unknown) => {
  if (!isRecord(entry)) return undefined;
  return [entry.label, entry.name].find(
    (name): name is string => typeof name === 'string' && name !== '',
  );
};

/** The steps of a block as a workflow for one machine, with the values that the run with the block has. */
const blockDefinition = (
  definition: AutomationDefinition,
  { machineType, steps }: AutomationMachinesStep,
): AutomationDefinition => {
  const others = (definition.spec.inputs ?? []).filter(
    (input) => !isMachineInput(input),
  );
  let key = machineInputs(definition.spec.inputs).at(0)?.key ?? 'machine';
  while (others.some((input) => input.key === key)) key = `${key}_`;
  return {
    ...definition,
    spec: {
      inputs: [{ key, type: machineType, required: true }, ...others],
      steps,
    },
  };
};

const workflowMachine = (
  title: string,
  definition: AutomationDefinition,
  named: unknown,
) => {
  const type = machineTypeOf(definition);
  if (type === null) {
    if (named === undefined) return undefined;
    throw new BadRequestException(
      `${title} runs without a machine. Remove the machine from the step.`,
    );
  }
  const target = named === undefined ? null : targetNamedBy(named, type);
  if (target) return target;
  throw new BadRequestException(
    `${title} is for ${machineTypeNouns[type]}, and the step ${named === undefined ? 'names no machine' : 'names something else'}.`,
  );
};

const summaryOf = (
  total: number,
  {
    succeeded,
    failed,
    skipped,
  }: Record<'succeeded' | 'failed' | 'skipped', number>,
) => {
  if (total === 0) return 'There was no machine to run on.';
  return [
    `Succeeded on ${succeeded} of ${total} ${total === 1 ? 'machine' : 'machines'}.`,
    ...(failed ? [`Failed on ${failed}.`] : []),
    ...(skipped ? [`Skipped ${skipped} in use.`] : []),
  ].join(' ');
};
