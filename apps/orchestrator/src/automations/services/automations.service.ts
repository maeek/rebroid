import type {
  CreateAutomation,
  UpdateAutomation,
} from '@rebroid/core/contracts/automations';
import { readStoredAutomationDefinition } from '../definition/stored-automation-definition';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  requestSources,
  type RequestSource,
} from '@rebroid/core/access/headers';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { AutomationDefinition } from '@rebroid/core/automation/definition';
import { AutomationDefinitionService } from '../definition/automation-definition.service';
import { patchWorkflowSecrets } from '../definition/workflow-inputs';
import { AutomationsRepository } from '../persistence/automations.repository';
import { markAfterSave } from './assistant-mark';
import { AutomationTriggerSchedulerService } from './automation-trigger-scheduler.service';
import { AutomationsDtoMapper } from './automations-dto-mapper.service';
import { AutomationsQueryService } from './automations-query.service';

/**
 * Whether a saved text already says what is being saved. It then stays as it
 * is, also in an older format, because webhook listeners approve its exact text.
 */
const saysTheSame = (saved: string, definition: AutomationDefinition) => {
  let current: unknown;
  try {
    current = readStoredAutomationDefinition(saved);
  } catch {
    // Saving repairs a workflow that can no longer be read.
    return false;
  }
  return isDeepStrictEqual(plain(current), plain(definition));
};

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** Writes stored workflow definitions and their input secrets. Reads go through AutomationsQueryService. */
@Injectable()
export class AutomationsService {
  constructor(
    private readonly automations: AutomationsRepository,
    private readonly definitions: AutomationDefinitionService,
    private readonly mapper: AutomationsDtoMapper,
    private readonly queries: AutomationsQueryService,
    private readonly triggerScheduler: AutomationTriggerSchedulerService,
  ) {}

  async create(
    dto: CreateAutomation,
    askedBy: RequestSource = requestSources.token,
  ) {
    const definition = this.definitionFromDto(dto);
    const automation = this.automations.create({
      id: randomUUID(),
      ownerUserId: dto.ownerUserId.trim(),
      name: definition.metadata.name,
      description: definition.metadata.description ?? null,
      definitionJson: JSON.stringify(definition),
      changedByAssistants: markAfterSave(askedBy),
    });
    automation.inputSecretsJson = patchWorkflowSecrets(
      automation,
      definition,
      dto.secretChanges,
    );
    return this.mapper.automation(await this.automations.save(automation));
  }

  async update(
    ownerUserId: string,
    id: string,
    dto: UpdateAutomation,
    askedBy: RequestSource = requestSources.token,
  ) {
    const automation = await this.queries.getEntity(ownerUserId, id);
    if (dto.yaml !== undefined || dto.definition !== undefined) {
      const definition = this.definitionFromDto(dto);
      automation.name = definition.metadata.name;
      automation.description = definition.metadata.description ?? null;
      if (!saysTheSame(automation.definitionJson, definition))
        automation.definitionJson = JSON.stringify(definition);
    }

    const revision = automation.inputRevision ?? 0;
    const nextSecrets = patchWorkflowSecrets(
      automation,
      readStoredAutomationDefinition(automation.definitionJson),
      dto.secretChanges,
    );
    const changesSecrets =
      nextSecrets !== (automation.inputSecretsJson ?? '{}');
    if (
      (changesSecrets ||
        dto.secretChanges !== undefined ||
        dto.inputRevision !== undefined) &&
      dto.inputRevision !== revision
    ) {
      throw new ConflictException(
        'Workflow inputs changed. Reload the workflow before saving.',
      );
    }
    automation.inputSecretsJson = nextSecrets;
    automation.changedByAssistants = markAfterSave(
      askedBy,
      automation.changedByAssistants,
    );
    if (!(await this.automations.updateRevision(automation, revision)))
      throw new ConflictException(
        'Workflow changed. Reload the workflow before saving.',
      );
    return this.queries.get(ownerUserId, id);
  }

  async remove(ownerUserId: string, id: string) {
    const automation = await this.queries.getEntity(ownerUserId, id);
    const dto = await this.queries.get(ownerUserId, id);
    const removedTriggers = await this.automations.removeWithTriggers(
      automation.ownerUserId,
      automation.id,
    );
    for (const triggerId of removedTriggers)
      this.triggerScheduler.unregister(triggerId);
    return dto;
  }

  private definitionFromDto(dto: { yaml?: string; definition?: unknown }) {
    if (dto.yaml !== undefined) {
      return this.definitions.parseYaml(dto.yaml);
    }
    if (dto.definition !== undefined) {
      return this.definitions.normalize(dto.definition);
    }
    throw new BadRequestException(
      'An automation definition or YAML is required.',
    );
  }
}
