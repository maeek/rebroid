import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  visitAutomationSteps,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from '@rebroid/core/automation/definition';
import {
  AutomationOptionDto,
  AutomationsGridPageDto,
  ListAutomationsGridQueryDto,
  RunnableAutomationOptionDto,
} from '../dto/automation.dto';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';

@Injectable()
export class AutomationsQueryService {
  constructor(
    private readonly automations: AutomationsRepository,
    private readonly runs: AutomationRunsRepository,
    private readonly mapper: AutomationsDtoMapper,
  ) {}

  async list(ownerUserId: string) {
    const [automations, latestRuns] = await Promise.all([
      this.automations.listByOwner(ownerUserId),
      this.runs.latestForAutomations(ownerUserId),
    ]);
    return automations.map((automation) =>
      this.mapper.automation(automation, latestRuns.get(automation.id)),
    );
  }

  async listOptions(ownerUserId: string): Promise<AutomationOptionDto[]> {
    const automations = await this.automations.listByOwner(ownerUserId);
    return automations.map(
      ({
        id,
        name,
        description,
        definitionJson,
        inputSecretsJson,
        inputRevision,
      }) => {
        const definition = readStoredAutomationDefinition(definitionJson);
        return {
          id,
          name,
          description,
          inputRevision,
          ...(definition.spec.inputs?.length && {
            inputs: definition.spec.inputs,
            configuredSecrets: Object.keys(
              JSON.parse(inputSecretsJson ?? '{}') as object,
            ),
          }),
          tags: definition.metadata.tags ?? [],
          topLevelStepCount: definition.spec.steps.length,
        };
      },
    );
  }

  async listRunnableOptions(
    ownerUserId: string,
  ): Promise<RunnableAutomationOptionDto[]> {
    const automations = await this.automations.listRunnableByOwner(ownerUserId);
    return automations.map(
      ({ id, name, inputsJson, configuredKeysJson, inputRevision }) => ({
        id,
        name,
        inputRevision,
        ...(inputsJson && {
          inputs: JSON.parse(
            inputsJson,
          ) as AutomationDefinition['spec']['inputs'],
          configuredSecrets: JSON.parse(configuredKeysJson) as string[],
        }),
      }),
    );
  }

  async listGrid(
    query: ListAutomationsGridQueryDto,
  ): Promise<AutomationsGridPageDto> {
    const { items, targetDeviceIdsByAutomation, ...page } =
      await this.automations.listGrid(query);
    return {
      ...page,
      items: items.map((automation) => {
        const definition = readStoredAutomationDefinition(
          automation.definitionJson,
        );
        return {
          ...this.mapper.automationSummary(
            automation,
            definition.metadata.tags ?? [],
            automation.latestRun,
          ),
          stepCount: countAutomationSteps(definition.spec.steps),
          targetDeviceIds: Array.from(
            targetDeviceIdsByAutomation.get(automation.id) ?? [],
          ),
        };
      }),
    };
  }

  async get(ownerUserId: string, id: string) {
    const [automation, latestRuns] = await Promise.all([
      this.getEntity(ownerUserId, id),
      this.runs.latestForAutomations(ownerUserId, id),
    ]);
    return this.mapper.automation(automation, latestRuns.get(id));
  }

  async getEntity(ownerUserId: string, id: string) {
    const automation = await this.automations.findByOwnerAndId(ownerUserId, id);
    if (!automation) {
      throw new NotFoundException(`Automation "${id}" was not found.`);
    }
    return automation;
  }
}

const countAutomationSteps = (steps: AutomationDefinitionStep[]) => {
  let count = 0;
  visitAutomationSteps(steps, () => {
    count += 1;
  });
  return count;
};
