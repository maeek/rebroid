import type {
  AutomationOption,
  AutomationsGridPage,
  AutomationsGridQuery,
  RunnableAutomationOption,
} from '@rebroid/core/contracts/automations';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import { Injectable, NotFoundException } from '@nestjs/common';
import {
  visitAutomationSteps,
  type AutomationDefinition,
  type AutomationDefinitionStep,
} from '@rebroid/core/automation/definition';
import {
  resourceInputs,
  valueInputs,
} from '@rebroid/core/automation/workflow-inputs';
import { gridTargets } from '../persistence/automation-grid-query';
import { AutomationRunsRepository } from '../persistence/automation-runs.repository';
import { AutomationsRepository } from '../persistence/automations.repository';
import {
  AutomationsDtoMapper,
  machineRequests,
} from './automations-dto-mapper.service';

@Injectable()
export class AutomationsQueryService {
  constructor(
    private readonly automations: AutomationsRepository,
    private readonly runs: AutomationRunsRepository,
    private readonly mapper: AutomationsDtoMapper,
  ) {}

  async listOptions(ownerUserId: string): Promise<AutomationOption[]> {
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
        const inputs = valueInputs(definition.spec.inputs);
        return {
          id,
          name,
          description,
          machineInputs: machineRequests(definition.spec.inputs),
          ...pickedObjects(definition),
          inputRevision,
          ...(inputs.length > 0 && {
            inputs,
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
  ): Promise<RunnableAutomationOption[]> {
    const automations = await this.automations.listRunnableByOwner(ownerUserId);
    return automations.map(
      ({ id, name, definitionJson, configuredKeysJson, inputRevision }) => {
        const definition = readStoredAutomationDefinition(definitionJson);
        const inputs = valueInputs(definition.spec.inputs);
        return {
          id,
          name,
          machineInputs: machineRequests(definition.spec.inputs),
          ...pickedObjects(definition),
          inputRevision,
          ...(inputs.length > 0 && {
            inputs,
            configuredSecrets: JSON.parse(configuredKeysJson) as string[],
          }),
        };
      },
    );
  }

  async listGrid(query: AutomationsGridQuery): Promise<AutomationsGridPage> {
    const { items, targetsByAutomation, ...page } =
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
            definition,
            automation.latestRun,
          ),
          stepCount: countAutomationSteps(definition.spec.steps),
          ...gridTargets(targetsByAutomation.get(automation.id) ?? []),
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

/** The inputs for which whoever starts the workflow picks an object. */
const pickedObjects = ({ spec }: AutomationDefinition) => {
  const inputs = resourceInputs(spec.inputs);
  return inputs.length > 0 ? { resourceInputs: inputs } : {};
};

const countAutomationSteps = (steps: AutomationDefinitionStep[]) => {
  let count = 0;
  visitAutomationSteps(steps, () => {
    count += 1;
  });
  return count;
};
