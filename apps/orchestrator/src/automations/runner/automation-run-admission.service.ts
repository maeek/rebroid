import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  visitAutomationSteps,
  type AutomationDefinition,
} from '@rebroid/core/automation/definition';
import { hasActionInputBinding } from '@rebroid/core/automation/command-registry';
import { isManagementStep } from '@rebroid/core/automation/management/action';
import {
  noMachineColumns,
  noMachineHostId,
} from '@rebroid/core/automation/stored-target';
import {
  machineTypeOf,
  resourceInputs,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type AdmitTarget,
  type AdmittedTarget,
  type FoundTarget,
  type WorkflowTarget,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  resolveWorkflowInputs,
  WorkflowInputsError,
  workflowInputReference,
} from '../definition/workflow-inputs';
import type { Automation } from '../entities/automation.entity';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import type { QueuedRun } from '../persistence/automation-run-events.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { admitWorkflowTarget } from './admit-workflow-target';
import { assertTargetRuns } from './assert-target-runs';
import { AutomationRunAuthorizationService } from './automation-run-authorization.service';
import type { RunnableAutomation } from './automation-runnable';
import { alwaysStepOf } from './automation-run-end';
import type { AutomationRunTargetOptions } from './automation-runner-options';
import {
  assertUnattendedWorkflow,
  workflowUsesAi,
} from './automation-runner-policy';
import {
  authorizedTarget,
  withWorkflowMark,
  workflowTargetOf,
  type RunGrants,
} from './automation-target-request';

/** A run that may start now. Nothing is stored yet. */
export interface AdmittedRun {
  runnable: RunnableAutomation;
  /** With the values of the inputs, which are never stored. */
  options: AutomationRunTargetOptions;
  /** What the run stores. A caller that has more to store does both in one transaction. */
  record: QueuedRun;
  /** Why the run cannot have its machine. It then only does the steps at its end. */
  refusal?: Error;
}

type MachineRequest = Pick<
  AdmitTarget,
  'target' | 'ownerUserId' | 'definition' | 'unattended'
>;

/** Nobody waits for the answer to these, so they are told now what a run would only find out later. */
const unattendedTriggers: readonly AutomationRunTrigger[] = [
  AutomationRunTrigger.Schedule,
  AutomationRunTrigger.Webhook,
];

/** A remembered device that is offline connects when the run starts, and is authorized as a connection. */
const operationOn = (
  { attachment }: FoundTarget,
  { startIfNeeded }: Extract<WorkflowTarget, { kind: 'device' }>,
) => {
  if (attachment) return attachment.id ? 'attach' : 'connect';
  return startIfNeeded ? 'start' : 'attach';
};

/**
 * Only an administrator who is signed in, or their schedule, starts a workflow on a container. And what a webhook
 * starts is what was approved with its listener, which does not cover the text of another workflow.
 */
const assertWebhookMayStart = (
  { kind }: WorkflowTarget,
  { spec }: AutomationDefinition,
) => {
  let usesContainers = kind === 'container';
  visitAutomationSteps(spec.steps, (step) => {
    if ('uses' in step && step.uses === workflowRunUses)
      throw new BadRequestException(
        `Webhooks cannot start workflows that run another workflow, as step "${step.id}" does.`,
      );
    if (!('uses' in step) && step.type === 'machines')
      usesContainers ||= step.machineType === 'docker';
  });
  if (usesContainers)
    throw new BadRequestException(
      'Webhooks cannot start workflows for Docker containers.',
    );
};

/**
 * Decides whether a workflow may run on a machine. Everything that starts a run asks here, in one order: what must be
 * turned on, whether it may run without a person, the inputs, then the machine and its steps.
 */
@Injectable()
export class AutomationRunAdmissionService {
  constructor(
    private readonly features: FeatureFlagsService,
    private readonly commands: AutomationCommandRegistryService,
    private readonly workflows: AutomationsRepository,
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
    private readonly authorization: AutomationRunAuthorizationService,
  ) {}

  /** Admits a run of a saved workflow, or of a draft in its place. */
  async admit(
    automation: Automation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions = {},
  ): Promise<AdmittedRun> {
    const definition =
      options.draftDefinition ??
      readStoredAutomationDefinition(automation.definitionJson);
    this.assertWorkflow(definition, trigger);
    return this.admitRunnable(
      { definition, entity: automation, ephemeral: false },
      trigger,
      this.withInputs(automation, definition, options),
    );
  }

  /**
   * Admits a run that a step of another run starts, as any other. On a machine of a block it goes on with the values
   * that the run with the block has.
   */
  async admitChild(
    workflow: RunnableAutomation,
    trigger: AutomationRunTrigger,
    options: AutomationRunTargetOptions,
    { isBlock }: { isBlock: boolean },
  ): Promise<AdmittedRun> {
    const { entity, definition } = workflow;
    this.assertWorkflow(definition, trigger);
    return this.admitRunnable(
      workflow,
      trigger,
      isBlock ? options : this.withInputs(entity, definition, options),
    );
  }

  /** Admits a run of steps that are not saved. Its caller decides what must be turned on. */
  async admitRunnable(
    runnable: RunnableAutomation,
    trigger: AutomationRunTrigger,
    requested: AutomationRunTargetOptions,
  ): Promise<AdmittedRun> {
    const { definition, entity } = runnable;
    const options = this.withWorkflow(runnable, requested);
    const { targetDeviceId } = options;
    if (!targetDeviceId)
      throw new ConflictException(
        'A target device is required to run an automation.',
      );
    const request = {
      target: workflowTargetOf(targetDeviceId, options),
      ownerUserId: entity.ownerUserId,
      definition,
      ...(unattendedTriggers.includes(trigger) && { unattended: true }),
    };
    if (trigger === AutomationRunTrigger.Webhook)
      assertWebhookMayStart(request.target, definition);
    const machine = await this.admitMachine(request, options);
    const connection =
      trigger === AutomationRunTrigger.Webhook
        ? await this.authorizeWebhook(request, options)
        : {};
    return {
      runnable,
      options,
      record: {
        automationId: entity.id,
        ...options.shortcutInvocation,
        automationTriggerId: options.automationTriggerId ?? null,
        ownerUserId: entity.ownerUserId,
        targetDeviceId,
        ...machine,
        ...connection,
        targetProfileMode: options.targetProfileMode ?? null,
        targetProfileName: options.targetProfileName ?? null,
        trigger,
        ...(options.draftDefinition && { draft: true }),
      },
    };
  }

  /**
   * Admits a run without the machine that it was refused. It holds only itself, so it can be there beside the run
   * that has the machine. Undefined for a workflow with nothing to do at its end.
   */
  admitRefused(
    automation: Automation,
    trigger: AutomationRunTrigger,
    requested: AutomationRunTargetOptions,
    refusal: unknown,
  ): AdmittedRun | undefined {
    const definition = readStoredAutomationDefinition(
      automation.definitionJson,
    );
    if (!alwaysStepOf(definition)) return undefined;
    this.assertWorkflow(definition, trigger);
    const runnable = { definition, entity: automation, ephemeral: false };
    const options = this.withWorkflow(
      runnable,
      this.withInputs(automation, definition, requested),
    );
    if (trigger === AutomationRunTrigger.Webhook && options.targetDeviceId)
      assertWebhookMayStart(
        workflowTargetOf(options.targetDeviceId, options),
        definition,
      );
    const id = randomUUID();
    return {
      runnable,
      options,
      record: {
        id,
        automationId: automation.id,
        automationTriggerId: requested.automationTriggerId ?? null,
        ownerUserId: automation.ownerUserId,
        ...noMachineColumns(id),
        targetKind: 'none',
        targetProfileMode: null,
        targetProfileName: null,
        trigger,
      },
      refusal:
        refusal instanceof Error ? refusal : new Error('The run was refused.'),
    };
  }

  /** Decides whether a listener may be saved. Its machine may be away for now, and its inputs come with a delivery. */
  async assertListener(
    ownerUserId: string,
    definition: AutomationDefinition,
    options: AutomationRunTargetOptions,
  ) {
    this.assertWorkflow(definition, AutomationRunTrigger.Webhook);
    const { targetDeviceId } = options;
    // A workflow without a machine takes none. Any id stands for it until its run is queued.
    const target: WorkflowTarget = targetDeviceId
      ? workflowTargetOf(targetDeviceId, options)
      : { kind: 'none', id: '' };
    assertWebhookMayStart(target, definition);
    const request = { target, ownerUserId, definition };
    await this.admitMachine(request, {});
    await this.authorizeWebhook(request, options);
  }

  /** Refuses a workflow that a kind of target cannot run. */
  assertRunsOn(kind: WorkflowTarget['kind'], definition: AutomationDefinition) {
    assertTargetRuns(this.targets.providerOf(kind), definition, this.commands);
  }

  /** Has the machine checked as for a run by hand. */
  async assertHasTarget(request: Omit<MachineRequest, 'unattended'>) {
    await this.admitMachine(request, {});
  }

  /** Why this device cannot take such a run, although others can. */
  refusalOf(
    device: FoundTarget,
    request: Pick<AdmitTarget, 'target' | 'definition'>,
  ) {
    return device.refusalOf?.({ ...request, needsOf: this.commands.needsOf });
  }

  /** Refuses a value that does not fit a field which takes it from an input. */
  validateBoundFields(
    definition: AutomationDefinition,
    inputs: Record<string, string>,
  ) {
    visitAutomationSteps(definition.spec.steps, (step) => {
      // The values of these are checked when the step runs.
      if (
        !('uses' in step) ||
        isManagementStep(step.uses) ||
        step.uses === workflowRunUses
      )
        return;
      const fields = Object.entries(step.with);
      if (!fields.some(([, value]) => workflowInputReference(value))) return;
      const resolved: Record<string, unknown> = {};
      const deferred: string[] = [];
      for (const [field, value] of fields) {
        const input = workflowInputReference(value);
        if (hasActionInputBinding(value)) deferred.push(field);
        else if (!input) resolved[field] = value;
        else if (Object.hasOwn(inputs, input)) resolved[field] = inputs[input];
      }
      try {
        this.commands.normalizeInput(step.uses, resolved, deferred);
      } catch {
        throw new WorkflowInputsError(
          `The inputs for workflow step "${step.id}" are invalid.`,
        );
      }
    });
  }

  /** Adds what the workflow itself says: who changed it last, and that without a machine it holds itself. */
  private withWorkflow(
    { definition, entity }: RunnableAutomation,
    requested: AutomationRunTargetOptions,
  ): AutomationRunTargetOptions {
    const options = withWorkflowMark(requested, entity);
    if (machineTypeOf(definition) !== null || options.targetDeviceId)
      return options;
    return {
      ...options,
      targetKind: 'none',
      targetHostId: noMachineHostId,
      targetDeviceId: entity.id,
    };
  }

  private assertWorkflow(
    definition: AutomationDefinition,
    trigger: AutomationRunTrigger,
  ) {
    this.features.assertEnabled('feature.workflows');
    // Before the run reserves or starts a device, not when it reaches the AI step.
    if (workflowUsesAi(definition)) this.features.assertEnabled('feature.ai');
    if (trigger !== AutomationRunTrigger.Manual)
      assertUnattendedWorkflow(definition);
  }

  private withInputs(
    automation: Automation,
    definition: AutomationDefinition,
    options: AutomationRunTargetOptions,
  ): AutomationRunTargetOptions {
    const declared = valueInputs(definition.spec.inputs);
    if (
      !declared.length &&
      !resourceInputs(definition.spec.inputs).length &&
      options.inputs === undefined
    )
      return options;
    const inputs = resolveWorkflowInputs(
      automation,
      definition,
      options.inputs,
      options.inputsWithoutDefault,
    );
    this.validateBoundFields(definition, inputs);
    const usesSavedSecret = declared.some(
      ({ type, key }) =>
        type === 'secret' &&
        !Object.hasOwn(options.inputs ?? {}, key) &&
        Object.hasOwn(inputs, key),
    );
    if (!usesSavedSecret) return { ...options, inputs };
    return {
      ...options,
      inputs,
      assertInputBindings: async () => {
        await options.assertInputBindings?.();
        const current = await this.workflows.findByOwnerAndId(
          automation.ownerUserId,
          automation.id,
        );
        if (!current || current.inputRevision !== automation.inputRevision)
          throw new ConflictException(
            'Saved workflow inputs have changed. Start a new run.',
          );
      },
    };
  }

  private async admitMachine(
    request: MachineRequest,
    grants: RunGrants,
  ): Promise<AdmittedTarget> {
    const provider = this.targets.providerOf(request.target.kind);
    if (!provider.authorizeBeforeAdmission)
      this.features.assertEnabled(provider.feature);
    const admitted = await admitWorkflowTarget(
      provider,
      this.authorization,
      { ...request, needsOf: this.commands.needsOf },
      grants,
    );
    assertTargetRuns(provider, request.definition, this.commands);
    return admitted;
  }

  /**
   * Asks for the account before a run is stored, because the delivery keeps why it was refused. Answers with the
   * connection of the device that was allowed, which the run is bound to.
   */
  private async authorizeWebhook(
    { target, ownerUserId, definition }: MachineRequest,
    { assistant }: RunGrants,
  ): Promise<Pick<AdmittedTarget, 'targetAttachmentId'>> {
    const origin = { webhook: true as const, ...(assistant && { assistant }) };
    if (target.kind !== 'device') {
      const checked = authorizedTarget(target);
      await this.authorization.assertAllowed(ownerUserId, definition, checked, {
        ...origin,
        operation: 'attach',
      });
      return {};
    }
    const device = await this.targets
      .providerOf('device')
      .find?.(target, ownerUserId);
    if (!device)
      throw new NotFoundException(`Device "${target.id}" was not found.`);
    const { attachment } = device;
    if (attachment && !attachment.id && !attachment.connectsForRuns)
      throw new ConflictException(
        'External device is unavailable for this workflow.',
      );
    const { profileMode, profileName } = target;
    const attachmentId = attachment?.id ?? undefined;
    await this.authorization.assertAllowed(ownerUserId, definition, target.id, {
      ...origin,
      operation: operationOn(device, target),
      ...(attachmentId && { attachmentId }),
      profileMode,
      profileName,
    });
    return attachmentId ? { targetAttachmentId: attachmentId } : {};
  }
}
