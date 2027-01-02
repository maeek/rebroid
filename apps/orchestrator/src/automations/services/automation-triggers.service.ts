import type {
  AutomationTriggersGridPage,
  AutomationTriggersGridQuery,
  CreateAutomationTrigger,
  UpdateAutomationTrigger,
} from '@rebroid/core/contracts/automation-triggers';
import { writeStoredTriggerConfig } from '../persistence/stored-trigger-config';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { joinAssistantMarks } from '@rebroid/core/access/assistant-mark';
import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';
import { randomUUID } from 'node:crypto';
import {
  readBoundWorkflowSecrets,
  textInputOverrides,
  patchWorkflowSecrets,
  resolveWorkflowInputs,
} from '../definition/workflow-inputs';
import { FeatureDisabledException } from '../../feature-flags/feature-flags.service';
import {
  WORKFLOW_TARGETS,
  type FoundTarget,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { featureOffSkip } from '@rebroid/core/automation/run-failures';
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets';
import {
  machineTypeOf,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import { Automation } from '../entities/automation.entity';
import { AutomationRunTrigger } from '../entities/automation-run.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import type { CronTick } from '../../common/cron-registration';
import { getErrorMessage } from '../../common/error-message';
import { automationPublicFailure } from '../runner/automation-public-failure';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationTriggersRepository } from '../persistence/automation-triggers.repository';
import { AutomationRunAdmissionService } from '../runner/automation-run-admission.service';
import { AutomationRunnerService } from '../runner/automation-runner.service';
import type { AutomationRunTargetOptions } from '../runner/automation-runner-options';
import { toAutomationRunStartPolicy } from '../runner/automation-runner-policy';
import { machineRunOptions } from '../runner/automation-target-request';
import { normalizeAutomationTags } from '../tags/automation-tags';
import { markAfterSave, markOfRun } from './assistant-mark';
import { AutomationTargetApplicationService } from './automation-target-application.service';
import {
  AutomationTriggerSchedulerService,
  type ScheduleTriggerConfig,
} from './automation-trigger-scheduler.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';
import { requestedTarget } from './requested-target';
import { targetNouns } from '@rebroid/core/automation/machine-types';
import { sentenceStart } from '@rebroid/core/text/sentence-start';
import {
  isSameTarget,
  noMachineColumns,
  storedMachineOf,
  storedTargetColumns,
} from '@rebroid/core/automation/stored-target';

const bindingFor = (
  trigger: Pick<
    AutomationTrigger,
    'ownerUserId' | 'id' | 'automationId' | 'inputSecretsJson'
  >,
) => ({
  ownerUserId: trigger.ownerUserId,
  id: `${trigger.automationId}:trigger:${trigger.id}`,
  inputSecretsJson: trigger.inputSecretsJson,
});

const stringifyTags = (value: unknown) =>
  JSON.stringify(normalizeAutomationTags(value, 'tags') ?? []);

const onlySwitches = (dto: UpdateAutomationTrigger) =>
  Object.entries(dto).every(
    ([field, value]) => field === 'enabled' || value === undefined,
  );

const assertNoDeviceOptions = (
  target: Exclude<WorkflowTargetRef, { kind: 'device' }> | null,
  { profileMode, profileName, triggerConfig }: UpdateAutomationTrigger,
) => {
  if (profileMode || profileName || triggerConfig?.startPolicy != null)
    throw new BadRequestException(
      `${target ? sentenceStart(targetNouns[target.kind]) : 'A workflow without a machine'} takes no profile or startup options.`,
    );
};

const needsMachine = ({ definitionJson }: Automation) =>
  machineTypeOf(readStoredAutomationDefinition(definitionJson)) !== null;

const isSameMachine = (
  a: WorkflowTargetRef | null,
  b: WorkflowTargetRef | null,
) => (a && b ? isSameTarget(a, b) : a === b);

const columnsOf = (target: WorkflowTargetRef | null, workflowId: string) =>
  target ? storedTargetColumns(target) : noMachineColumns(workflowId);

const runTargetOptions = (
  trigger: AutomationTrigger,
  { startPolicy }: ScheduleTriggerConfig,
): AutomationRunTargetOptions => {
  const target = storedMachineOf(trigger);
  if (!target) return {};
  if (target.kind !== 'device') return machineRunOptions(target);
  return {
    targetDeviceId: target.id,
    targetProfileMode: trigger.profileMode,
    targetProfileName: trigger.profileName,
    startPolicy: startPolicy && toAutomationRunStartPolicy(startPolicy),
  };
};

/**
 * Rejects an input or secret change, or a workflow switch that drops bound secrets, unless the
 * caller saw the current input revision. Returns that revision.
 */
const assertTriggerInputRevision = (
  current: AutomationTrigger,
  dto: UpdateAutomationTrigger,
) => {
  const revision = current.inputRevision ?? 0;
  const clearsWorkflowSecrets =
    dto.automationId !== undefined &&
    dto.automationId !== current.automationId &&
    (current.inputSecretsJson ?? '{}') !== '{}';
  if (
    (dto.inputRevision !== undefined ||
      dto.secretChanges !== undefined ||
      clearsWorkflowSecrets) &&
    dto.inputRevision !== revision
  )
    throw new ConflictException(
      'Trigger inputs changed. Reload the trigger before saving.',
    );
  return revision;
};

@Injectable()
export class AutomationTriggersService implements OnModuleInit {
  private readonly logger = new Logger(AutomationTriggersService.name);

  constructor(
    private readonly automations: AutomationsRepository,
    private readonly triggers: AutomationTriggersRepository,
    private readonly runner: AutomationRunnerService,
    private readonly admission: AutomationRunAdmissionService,
    private readonly mapper: AutomationsDtoMapper,
    private readonly triggerScheduler: AutomationTriggerSchedulerService,
    private readonly queries: AutomationsQueryService,
    private readonly targetApplications: AutomationTargetApplicationService,
    private readonly runs: AutomationRunsRepository,
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
  ) {}

  async onModuleInit() {
    for (const trigger of await this.triggers.findAll()) {
      this.registerTrigger(trigger);
    }
  }

  async list(ownerUserId: string) {
    const [triggers, latestRuns] = await Promise.all([
      this.triggers.listByOwner(ownerUserId),
      this.runs.latestForTriggers(ownerUserId),
    ]);
    return triggers.map((trigger) =>
      this.mapper.trigger(trigger, latestRuns.get(trigger.id)),
    );
  }

  async listGrid(
    query: AutomationTriggersGridQuery,
  ): Promise<AutomationTriggersGridPage> {
    const page = await this.triggers.listGrid(query);
    return {
      ...page,
      items: page.items.map((trigger) =>
        this.mapper.trigger(trigger, trigger.latestRun),
      ),
    };
  }

  async get(ownerUserId: string, id: string) {
    const [trigger, latestRuns] = await Promise.all([
      this.getEntity(ownerUserId, id),
      this.runs.latestForTriggers(ownerUserId, id),
    ]);
    return this.mapper.trigger(trigger, latestRuns.get(id));
  }

  async create(
    dto: CreateAutomationTrigger,
    askedBy: RequestSource = requestSources.token,
  ) {
    const ownerUserId = dto.ownerUserId.trim();
    const workflow = await this.queries.getEntity(
      ownerUserId,
      dto.automationId,
    );
    const target = requestedTarget(dto) ?? null;
    if (!target && needsMachine(workflow))
      throw new BadRequestException('target or targetDeviceId is required.');
    const device = await this.findDevice(ownerUserId, target);
    const triggerConfig = this.triggerScheduler.normalizeConfig(
      dto.triggerType,
      dto.triggerConfig,
      target?.kind ?? null,
    );
    this.assertRunsOn(target, workflow);
    if (target?.kind !== 'device') {
      assertNoDeviceOptions(target, dto);
      if (target) await this.assertUsableMachine(ownerUserId, target, workflow);
    }
    this.assertDeviceTakes(
      device,
      target,
      workflow,
      dto.profileMode,
      dto.profileName,
      triggerConfig,
    );
    const trigger = this.triggers.create({
      id: randomUUID(),
      ownerUserId,
      name: dto.name.trim(),
      description: dto.description?.trim() || null,
      automationId: dto.automationId,
      ...columnsOf(target, workflow.id),
      profileMode: dto.profileMode ?? null,
      profileName: dto.profileName?.trim() || null,
      enabled: dto.enabled !== false,
      tagsJson: stringifyTags(dto.tags),
      changedByAssistants: markAfterSave(askedBy),
      triggerType: dto.triggerType,
      triggerConfigJson: writeStoredTriggerConfig(triggerConfig),
      nextRunAt:
        dto.enabled === false
          ? null
          : this.triggerScheduler.nextRunForTrigger(
              dto.triggerType,
              triggerConfig,
            ),
    });
    trigger.inputSecretsJson = this.prepareInputBindings(
      trigger,
      workflow,
      triggerConfig.inputs,
      dto.secretChanges,
    );
    const saved = await this.triggers.save(trigger);
    this.registerTrigger(saved);
    return this.mapper.trigger(saved);
  }

  async update(
    ownerUserId: string,
    id: string,
    dto: UpdateAutomationTrigger,
    askedBy: RequestSource = requestSources.token,
  ) {
    const existing = await this.getEntity(ownerUserId, id);
    const stored = storedMachineOf(existing);
    const target =
      requestedTarget(dto) ?? (await this.keptTarget(existing, dto, stored));
    const isStored = isSameMachine(target, stored);
    if (target?.kind !== 'device') assertNoDeviceOptions(target, dto);
    const device = await this.findDevice(ownerUserId, target, isStored);
    const workflow = await this.workflowForUpdate(
      ownerUserId,
      existing,
      dto,
      device,
    );
    const automationId = dto.automationId ?? existing.automationId;
    // One that is already stored can still be renamed or turned off.
    const isPicked = !isStored || (target?.kind === 'container' && target.id);
    if (automationId !== existing.automationId || isPicked) {
      const scheduled =
        workflow ?? (await this.queries.getEntity(ownerUserId, automationId));
      this.assertRunsOn(target, scheduled);
      if (target && target.kind !== 'device' && isPicked)
        await this.assertUsableMachine(ownerUserId, target, scheduled);
    }
    // The patch is prepared inside the configuration transaction against the current row.
    const saved = await this.triggers.updateConfiguration(
      ownerUserId,
      id,
      (current) => ({
        ...this.configurationPatch(current, existing, dto, {
          target,
          workflow,
          device,
        }),
        // Whoever only turns a schedule on or off did not look at what it does.
        ...(!onlySwitches(dto) && {
          changedByAssistants: markAfterSave(
            askedBy,
            current.changedByAssistants,
          ),
        }),
      }),
    );
    if (!saved)
      throw new NotFoundException(`Automation trigger "${id}" was not found.`);
    this.registerTrigger(saved);
    const latestRuns = await this.runs.latestForTriggers(ownerUserId, id);
    return this.mapper.trigger(saved, latestRuns.get(id));
  }

  /** The machine of a schedule whose update names none. Another workflow can be one that runs without a machine. */
  private async keptTarget(
    { ownerUserId, automationId }: AutomationTrigger,
    dto: UpdateAutomationTrigger,
    stored: WorkflowTargetRef | null,
  ) {
    if (!dto.automationId || dto.automationId === automationId) return stored;
    const next = await this.queries.getEntity(ownerUserId, dto.automationId);
    return needsMachine(next) ? stored : null;
  }

  /** Loads the workflow when the update binds inputs or the device does not take every one. */
  private async workflowForUpdate(
    ownerUserId: string,
    existing: AutomationTrigger,
    dto: UpdateAutomationTrigger,
    device: FoundTarget | undefined,
  ) {
    if (
      !device?.refusalOf &&
      dto.automationId === undefined &&
      dto.secretChanges === undefined &&
      dto.triggerConfig?.inputs === undefined
    )
      return undefined;
    return this.queries.getEntity(
      ownerUserId,
      dto.automationId ?? existing.automationId,
    );
  }

  private configurationPatch(
    current: AutomationTrigger,
    existing: AutomationTrigger,
    dto: UpdateAutomationTrigger,
    {
      target,
      workflow,
      device,
    }: {
      target: WorkflowTargetRef | null;
      workflow: Automation | undefined;
      device: FoundTarget | undefined;
    },
  ) {
    if (
      !isSameMachine(storedMachineOf(current), storedMachineOf(existing)) ||
      current.automationId !== existing.automationId
    ) {
      throw new ConflictException(
        'The workflow trigger target changed. Refresh and try again.',
      );
    }
    const revision = assertTriggerInputRevision(current, dto);
    const { triggerType, triggerConfig, updatesConfig } =
      this.updatedTriggerConfig(current, dto, target?.kind ?? null);
    const enabled = dto.enabled ?? current.enabled;
    const inputSecretsJson = workflow
      ? this.prepareInputBindings(
          current,
          workflow,
          triggerConfig.inputs,
          dto.secretChanges,
        )
      : (current.inputSecretsJson ?? '{}');
    if (workflow) {
      this.assertDeviceTakes(
        device,
        target,
        workflow,
        dto.profileMode === undefined ? current.profileMode : dto.profileMode,
        dto.profileName === undefined ? current.profileName : dto.profileName,
        triggerConfig,
      );
    }
    return {
      name: dto.name?.trim(),
      inputRevision: revision + 1,
      inputSecretsJson,
      description:
        dto.description === undefined
          ? undefined
          : dto.description?.trim() || null,
      automationId: dto.automationId,
      ...columnsOf(target, dto.automationId ?? current.automationId),
      ...(target?.kind === 'device'
        ? {
            profileMode: dto.profileMode,
            profileName:
              dto.profileName === undefined
                ? undefined
                : dto.profileName?.trim() || null,
          }
        : { profileMode: null, profileName: null }),
      enabled: dto.enabled,
      tagsJson: dto.tags === undefined ? undefined : stringifyTags(dto.tags),
      triggerType: dto.triggerType,
      triggerConfigJson: updatesConfig
        ? writeStoredTriggerConfig(triggerConfig)
        : undefined,
      nextRunAt: enabled
        ? this.triggerScheduler.nextRunForTrigger(triggerType, triggerConfig)
        : null,
    };
  }

  /** Merges a partial trigger configuration over the stored one and normalizes it for the kind of target. */
  private updatedTriggerConfig(
    current: AutomationTrigger,
    dto: UpdateAutomationTrigger,
    targetKind: WorkflowTargetRef['kind'] | null,
  ) {
    const triggerType = dto.triggerType ?? current.triggerType;
    const currentConfig = this.mapper.triggerConfig(current);
    const updatesConfig =
      dto.triggerConfig !== undefined ||
      dto.triggerType !== undefined ||
      targetKind !== (storedMachineOf(current)?.kind ?? null);
    const triggerConfig = updatesConfig
      ? this.triggerScheduler.normalizeConfig(
          triggerType,
          { ...currentConfig, ...dto.triggerConfig },
          targetKind,
        )
      : currentConfig;
    return { triggerType, triggerConfig, updatesConfig };
  }

  private prepareInputBindings(
    trigger: AutomationTrigger,
    workflow: Automation,
    overrides: unknown,
    changes: unknown,
  ) {
    const definition = readStoredAutomationDefinition(workflow.definitionJson);
    const binding = bindingFor({
      ...trigger,
      automationId: workflow.id,
      inputSecretsJson:
        workflow.id === trigger.automationId ? trigger.inputSecretsJson : '{}',
    });
    binding.inputSecretsJson = patchWorkflowSecrets(
      binding,
      definition,
      changes,
      'explicit',
    );
    const inputs = resolveWorkflowInputs(workflow, definition, {
      ...textInputOverrides(overrides ?? {}, definition),
      ...readBoundWorkflowSecrets(binding, definition),
    });
    if (valueInputs(definition.spec.inputs).length)
      this.admission.validateBoundFields(definition, inputs);
    return binding.inputSecretsJson;
  }

  /** Refuses a workflow that is for another type of machine. */
  private assertRunsOn(
    target: WorkflowTargetRef | null,
    { definitionJson }: Automation,
  ) {
    this.admission.assertRunsOn(
      target?.kind ?? 'none',
      readStoredAutomationDefinition(definitionJson),
    );
  }

  /**
   * Looks the target up when it is a device. Throws for one the owner does not
   * have, unless the trigger already holds it: one whose device is gone can
   * still be renamed, turned off or given another machine.
   */
  private async findDevice(
    ownerUserId: string,
    target: WorkflowTargetRef | null,
    isStored = false,
  ) {
    if (target?.kind !== 'device') return undefined;
    try {
      return await this.targetApplications.assertOwnerAccess(
        ownerUserId,
        target.id,
      );
    } catch (error) {
      if (isStored && error instanceof NotFoundException) return undefined;
      throw error;
    }
  }

  /** Has the provider check the machine as it does for a run. */
  private async assertUsableMachine(
    ownerUserId: string,
    target: WorkflowTargetRef,
    { definitionJson }: Automation,
  ) {
    await this.admission.assertHasTarget({
      target,
      ownerUserId,
      definition: readStoredAutomationDefinition(definitionJson),
    });
  }

  /** Refuses what this device cannot run although others can, such as a profile on a connected phone. */
  private assertDeviceTakes(
    device: FoundTarget | undefined,
    target: WorkflowTargetRef | null,
    { definitionJson }: Automation,
    profileMode: string | null | undefined,
    profileName: string | null | undefined,
    { startPolicy }: ScheduleTriggerConfig | Record<string, unknown>,
  ) {
    if (target?.kind !== 'device' || !device) return;
    const refusal = this.admission.refusalOf(device, {
      target: {
        ...target,
        profileMode,
        profileName,
        startIfNeeded: startPolicy === 'start-if-needed',
      },
      definition: readStoredAutomationDefinition(definitionJson),
    });
    if (refusal) throw new BadRequestException(refusal);
  }

  async remove(ownerUserId: string, id: string) {
    const trigger = await this.getEntity(ownerUserId, id);
    const latestRuns = await this.runs.latestForTriggers(ownerUserId, id);
    const removed = this.mapper.trigger(trigger, latestRuns.get(id));
    await this.triggers.remove(trigger);
    this.triggerScheduler.unregister(id);
    return removed;
  }

  async run(
    ownerUserId: string,
    id: string,
    askedBy: RequestSource = requestSources.token,
  ) {
    const trigger = await this.getEntity(ownerUserId, id);
    const automation = await this.queries.getEntity(
      ownerUserId,
      trigger.automationId,
    );
    const config = this.triggerScheduler.parseScheduleConfig(trigger);
    const run = await this.runner.enqueue(
      automation,
      AutomationRunTrigger.Schedule,
      this.triggerRunOptions(trigger, automation, config, markOfRun(askedBy)),
    );
    await this.recordSchedule(trigger, config);
    return this.mapper.run(run);
  }

  private triggerRunOptions(
    trigger: AutomationTrigger,
    automation: Automation,
    config: ScheduleTriggerConfig,
    mark: Pick<AutomationRunTargetOptions, 'assistant'> = {},
  ): AutomationRunTargetOptions {
    const definition = readStoredAutomationDefinition(
      automation.definitionJson,
    );
    const assistant = joinAssistantMarks(
      mark.assistant,
      trigger.changedByAssistants,
    );
    const overrides = {
      ...textInputOverrides(config.inputs ?? {}, definition),
      ...readBoundWorkflowSecrets(bindingFor(trigger), definition),
    };
    return {
      ...(Object.keys(overrides).length && { inputs: overrides }),
      ...(Object.keys(JSON.parse(trigger.inputSecretsJson ?? '{}') as object)
        .length && {
        assertInputBindings: async () => {
          const current = await this.getEntity(trigger.ownerUserId, trigger.id);
          if (current.inputRevision !== trigger.inputRevision)
            throw new ConflictException(
              'Saved trigger inputs have changed. Start a new run.',
            );
        },
      }),
      automationTriggerId: trigger.id,
      ...(assistant && { assistant }),
      // The workflow may have lost its machine since the schedule was saved.
      ...(machineTypeOf(definition) !== null &&
        runTargetOptions(trigger, config)),
    };
  }

  /** Nobody waits for the answer to a schedule, so its workflow may have steps that tell what went wrong. */
  private async runEndOf(
    trigger: AutomationTrigger,
    automation: Automation,
    config: ScheduleTriggerConfig,
    refusal: unknown,
  ) {
    try {
      await this.runner.enqueueRefused(
        automation,
        AutomationRunTrigger.Schedule,
        this.triggerRunOptions(trigger, automation, config),
        refusal,
      );
    } catch (error) {
      this.logger.warn(
        `Scheduled automation trigger ${trigger.id} could not run the steps at the end: ${getErrorMessage(error)}`,
      );
    }
  }

  private async recordSchedule(
    trigger: AutomationTrigger,
    config: ScheduleTriggerConfig,
    failure?: { at: Date; message: string },
  ) {
    try {
      await this.triggers.updateSchedule(
        trigger,
        trigger.enabled
          ? this.triggerScheduler.nextRunForTrigger(trigger.triggerType, {
              ...config,
            })
          : null,
        failure,
      );
    } catch (error) {
      this.logger.warn(
        `Could not update schedule for automation trigger ${trigger.id}: ${getErrorMessage(error)}`,
      );
    }
  }

  private async getEntity(ownerUserId: string, id: string) {
    const trigger = await this.triggers.findByOwnerAndId(ownerUserId, id);
    if (!trigger) {
      throw new NotFoundException(`Automation trigger "${id}" was not found.`);
    }
    return trigger;
  }

  private registerTrigger(trigger: AutomationTrigger) {
    this.triggerScheduler.register(trigger, (tick) => {
      void this.runScheduledTrigger(trigger.id, tick).catch(
        (error: unknown) => {
          this.logger.error(
            `Scheduled automation trigger ${trigger.id} failed unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
          );
        },
      );
    });
  }

  private async runScheduledTrigger(id: string, tick: CronTick) {
    if (!tick.isCurrent()) return;
    const scheduled = await this.triggers.findEnabledSchedule(id);
    if (!scheduled) {
      return;
    }
    const automation = await this.automations.findByOwnerAndId(
      scheduled.ownerUserId,
      scheduled.automationId,
    );
    if (!automation || !tick.isCurrent()) return;
    const trigger = await this.triggers.findEnabledSchedule(id);
    if (
      !trigger ||
      trigger.ownerUserId !== scheduled.ownerUserId ||
      trigger.automationId !== scheduled.automationId
    ) {
      return;
    }
    const config = this.triggerScheduler.parseScheduleConfig(trigger);
    if (!tick.isCurrent() || config.cronExpression !== tick.cronExpression)
      return;
    const attemptedAt = new Date();
    try {
      await this.runner.enqueue(
        automation,
        AutomationRunTrigger.Schedule,
        this.triggerRunOptions(trigger, automation, config),
      );
    } catch (error) {
      if (error instanceof FeatureDisabledException) {
        // The target cannot run while its kind is off: the skip and its reason stay on the trigger.
        const feature = (error.getResponse() as { feature?: string }).feature;
        const provider = this.targets.providerOf(
          storedMachineOf(trigger)?.kind ?? 'none',
        );
        await this.recordSchedule(
          trigger,
          config,
          feature === provider.feature
            ? {
                at: attemptedAt,
                message: featureOffSkip(provider.featureOffMessage),
              }
            : undefined,
        );
        return;
      }
      const failure = automationPublicFailure(error);
      this.logger.warn(
        `Scheduled automation trigger ${trigger.id} could not enqueue a run: ${getErrorMessage(error)}`,
      );
      await this.runEndOf(trigger, automation, config, error);
      await this.recordSchedule(trigger, config, {
        at: attemptedAt,
        message: failure.message,
      });
      return;
    }
    await this.recordSchedule(trigger, config);
  }
}
