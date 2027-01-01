import type {
  AutomationOption,
  AutomationsGridPage,
  AutomationsGridQuery,
  RunnableAutomationOption,
} from '@rebroid/core/contracts/automations';
import { AutomationCommandRegistryService } from '../commands/automation-command-registry.service';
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
import { workflowDataLoss } from '@rebroid/core/automation/workflow-data-loss';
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
    private readonly commands: AutomationCommandRegistryService,
  ) {}

  async listOptions(ownerUserId: string): Promise<AutomationOption[]> {
    const automations = withDefinitions(
      await this.automations.listByOwner(ownerUserId),
    );
    const dataLoss = this.dataLossIn(automations);
    return automations.map(
      ({
        id,
        name,
        description,
        definition,
        inputSecretsJson,
        inputRevision,
      }) => {
        const inputs = valueInputs(definition.spec.inputs);
        return {
          id,
          name,
          description,
          machineInputs: machineRequests(definition.spec.inputs),
          ...pickedObjects(definition),
          ...dataLoss(definition),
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
    const automations = withDefinitions(
      await this.automations.listRunnableByOwner(ownerUserId),
    );
    const dataLoss = this.dataLossIn(automations);
    return automations.map(
      ({ id, name, definition, configuredKeysJson, inputRevision }) => {
        const inputs = valueInputs(definition.spec.inputs);
        return {
          id,
          name,
          machineInputs: machineRequests(definition.spec.inputs),
          ...pickedObjects(definition),
          ...dataLoss(definition),
          inputRevision,
          ...(inputs.length > 0 && {
            inputs,
            configuredSecrets: JSON.parse(configuredKeysJson) as string[],
          }),
        };
      },
    );
  }

  /** What a workflow can lose, with what it does through the other workflows of the account. */
  private dataLossIn(
    workflows: readonly { id: string; definition: AutomationDefinition }[],
  ) {
    const byId = new Map(
      workflows.map(({ id, definition }) => [id, definition]),
    );
    return (definition: AutomationDefinition) => {
      const losesData = workflowDataLoss(
        definition,
        this.commands.losesDataOn,
        (id) => byId.get(id),
      );
      return losesData.length > 0 ? { losesData } : {};
    };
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

const withDefinitions = <Stored extends { definitionJson: string }>(
  automations: readonly Stored[],
) =>
  automations.map((automation) => ({
    ...automation,
    definition: readStoredAutomationDefinition(automation.definitionJson),
  }));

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
