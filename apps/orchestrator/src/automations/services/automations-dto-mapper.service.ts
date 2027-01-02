import { readStoredTriggerConfig } from '../persistence/stored-trigger-config';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { Injectable } from '@nestjs/common';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import {
  machineInputs,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import type { Automation as AutomationAnswer } from '@rebroid/core/contracts/automations';
import type {
  AutomationRun as AutomationRunAnswer,
  ChildRun,
  CreatedInRun,
  AutomationRunHistoryRow,
} from '@rebroid/core/contracts/automation-runs';
import type { AutomationTrigger as AutomationTriggerAnswer } from '@rebroid/core/contracts/automation-triggers';
import {
  Automation,
  AutomationLastStatus,
} from '../entities/automation.entity';
import {
  AutomationRun,
  AutomationRunStatus,
  type AutomationRunSummaryFields,
  type AutomationRunTargetKind,
} from '../entities/automation-run.entity';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { readStoredCreated } from '../management/run-management';
import { AutomationStepResult } from '../runner/automation-runner.types';
import { parseAutomationTagsJson } from '../tags/automation-tags';
import {
  containerHostOf,
  storedMachineOf,
} from '@rebroid/core/automation/stored-target';

@Injectable()
export class AutomationsDtoMapper {
  constructor(private readonly definitions: AutomationDefinitionService) {}

  automation(
    automation: Automation,
    latestRun?: AutomationRun,
  ): AutomationAnswer {
    const definition = readStoredAutomationDefinition(
      automation.definitionJson,
    );
    return {
      ...this.automationSummary(automation, definition, latestRun),
      inputRevision: automation.inputRevision ?? 0,
      ...(valueInputs(definition.spec.inputs).length > 0 && {
        configuredSecrets: Object.keys(
          JSON.parse(automation.inputSecretsJson ?? '{}') as object,
        ),
      }),
      definition,
      yaml: this.definitions.toYaml(definition),
    };
  }

  automationSummary(
    automation: Automation,
    { metadata, spec }: AutomationDefinition,
    latestRun?: AutomationRun,
  ) {
    return {
      id: automation.id,
      ownerUserId: automation.ownerUserId,
      name: automation.name,
      description: automation.description,
      machineInputs: machineRequests(spec.inputs),
      tags: metadata.tags ?? [],
      ...runSummary(latestRun),
      createdAt: toIso(automation.createdAt) ?? new Date().toISOString(),
      updatedAt: toIso(automation.updatedAt) ?? new Date().toISOString(),
      ...changedBy(automation),
    };
  }

  /** `parentAutomationId` is the workflow of the run that started this one. */
  run(run: AutomationRun, parentAutomationId?: string): AutomationRunAnswer {
    const created = createdInRun(run);
    return {
      ...this.runFields(run),
      automationTriggerId: run.automationTriggerId,
      ...(run.webhookEndpointId && {
        webhookEndpointId: run.webhookEndpointId,
      }),
      ...(run.apiTokenId && { apiTokenId: run.apiTokenId }),
      ownerUserId: run.ownerUserId,
      ...(run.parentRunId &&
        run.parentStepId &&
        parentAutomationId && {
          parent: {
            runId: run.parentRunId,
            stepId: run.parentStepId,
            automationId: parentAutomationId,
          },
        }),
      ...(created.length > 0 && { created }),
      stepResults: JSON.parse(
        run.stepResultsJson ?? '[]',
      ) as AutomationStepResult[],
      updatedAt: toIso(run.updatedAt) ?? new Date().toISOString(),
    };
  }

  childRun(run: AutomationRun, automationName: string | null): ChildRun {
    return {
      ...this.runFields(run),
      stepId: run.parentStepId ?? '',
      automationName,
    };
  }

  runHistoryRow(
    run: AutomationRunSummaryFields,
    counts: Pick<
      AutomationRunHistoryRow,
      'stepCount' | 'completedSteps' | 'failedSteps'
    >,
  ): AutomationRunHistoryRow {
    return { ...this.runFields(run), ...counts };
  }

  private runFields(run: AutomationRunSummaryFields) {
    return {
      id: run.id,
      automationId: run.automationId,
      ...machineOf(run),
      ...(run.targetKind === 'external' && {
        targetAttachmentId: run.targetAttachmentId,
      }),
      targetProfileMode: run.targetProfileMode,
      targetProfileName: run.targetProfileName,
      trigger: run.trigger,
      ...(run.draft && { draft: true }),
      status: run.status,
      startedAt: toIso(run.startedAt),
      completedAt: toIso(run.completedAt),
      error: run.error,
      createdAt: toIso(run.createdAt) ?? new Date().toISOString(),
    };
  }

  trigger(
    trigger: AutomationTrigger,
    latestRun?: AutomationRun,
  ): AutomationTriggerAnswer {
    const target = storedMachineOf(trigger);
    return {
      id: trigger.id,
      inputRevision: trigger.inputRevision ?? 0,
      ...(trigger.inputSecretsJson && {
        configuredSecrets: Object.keys(
          JSON.parse(trigger.inputSecretsJson) as object,
        ),
      }),
      ownerUserId: trigger.ownerUserId,
      name: trigger.name,
      description: trigger.description,
      automationId: trigger.automationId,
      ...(target && { targetDeviceId: trigger.targetDeviceId, target }),
      profileMode: trigger.profileMode,
      profileName: trigger.profileName,
      enabled: trigger.enabled,
      tags: parseAutomationTagsJson(trigger.tagsJson),
      triggerType: trigger.triggerType,
      triggerConfig: this.triggerConfig(trigger),
      ...runSummary(latestRun, trigger),
      nextRunAt: toIso(trigger.nextRunAt),
      createdAt: toIso(trigger.createdAt) ?? new Date().toISOString(),
      updatedAt: toIso(trigger.updatedAt) ?? new Date().toISOString(),
      ...changedBy(trigger),
    };
  }

  triggerConfig(trigger: AutomationTrigger) {
    return readStoredTriggerConfig(trigger.triggerConfigJson);
  }
}

/** The machines a run has to be given, without their always equal `required`. */
export const machineRequests = (
  inputs: AutomationDefinition['spec']['inputs'],
) => machineInputs(inputs).map(({ key, type }) => ({ key, type }));

const changedBy = ({
  changedByAssistants,
}: Pick<Automation, 'changedByAssistants'>) =>
  changedByAssistants ? { changedByAssistant: true as const } : {};

/** What the run created, and what became of it. After a run that went well, everything there is meant to be there. */
const createdInRun = ({
  createdJson,
  status,
}: AutomationRun): CreatedInRun[] => {
  const wentWrong =
    status === AutomationRunStatus.Failed ||
    status === AutomationRunStatus.Canceled;
  return readStoredCreated(createdJson).map(
    ({ stepId, kind, ref, keep, deleted }) => {
      const left = wentWrong && !keep ? 'left-behind' : 'kept';
      return { stepId, kind, ref, state: deleted ? 'deleted' : left };
    },
  );
};

type RunMachine = Pick<
  AutomationRunSummaryFields,
  'targetDeviceId' | 'targetKind' | 'targetHostId' | 'targetAttachmentId'
>;

/** The machine of a run, with the host of a virtual machine or the id of a container. Undefined without one. */
export const machineOf = (run: RunMachine) => {
  const { targetKind = 'managed' } = run;
  return targetKind === 'none' ? undefined : machineFieldsOf(run, targetKind);
};

const machineFieldsOf = (
  { targetDeviceId, targetHostId, targetAttachmentId }: RunMachine,
  targetKind: Exclude<AutomationRunTargetKind, 'none'>,
) => ({
  targetDeviceId,
  targetKind,
  ...(targetKind === 'virtual-machine' && { targetHostId }),
  ...(targetKind === 'container' && dockerHostFieldOf(targetHostId)),
  ...(targetKind === 'container' &&
    targetAttachmentId && { targetContainerId: targetAttachmentId }),
});

/** The Docker host of a container behind an agent. Nothing on Rebroid's own. */
const dockerHostFieldOf = (column: string | null | undefined) => {
  const { hostId } = containerHostOf(column);
  return hostId === undefined ? {} : { targetHostId: hostId };
};

const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;

const lastStatusOf: Record<AutomationRunStatus, AutomationLastStatus> = {
  [AutomationRunStatus.Queued]: AutomationLastStatus.Running,
  [AutomationRunStatus.Running]: AutomationLastStatus.Running,
  [AutomationRunStatus.Success]: AutomationLastStatus.Success,
  [AutomationRunStatus.Failed]: AutomationLastStatus.Failed,
  [AutomationRunStatus.Canceled]: AutomationLastStatus.Canceled,
};

const runSummary = (
  run?: AutomationRun,
  trigger?: Pick<
    AutomationTrigger,
    'lastEnqueueFailureAt' | 'lastEnqueueError'
  >,
) => {
  const lastRunAt = run
    ? toIso(run.completedAt ?? run.startedAt ?? run.createdAt)
    : null;
  if (
    trigger?.lastEnqueueFailureAt &&
    (!run || trigger.lastEnqueueFailureAt > run.createdAt)
  )
    return {
      lastRunId: null,
      lastRunAt,
      lastSkippedAt: trigger.lastEnqueueFailureAt.toISOString(),
      lastStatus: AutomationLastStatus.Failed,
      lastError: trigger.lastEnqueueError,
    };
  if (!run)
    return {
      lastRunId: null,
      lastRunAt,
      lastStatus: AutomationLastStatus.NeverRun,
      lastError: null,
    };

  const lastStatus = lastStatusOf[run.status];
  return {
    lastRunId: run.id,
    lastRunAt,
    lastStatus,
    lastError: lastStatus === AutomationLastStatus.Failed ? run.error : null,
  };
};
