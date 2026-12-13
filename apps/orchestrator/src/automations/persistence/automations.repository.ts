import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { ListAutomationsGridQueryDto } from '../dto/automation.dto';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { Automation } from '../entities/automation.entity';
import { readAutomationGridPage } from './automation-grid-query';

@Injectable()
export class AutomationsRepository {
  constructor(
    @InjectRepository(Automation)
    private readonly automations: Repository<Automation>,
  ) {}

  create(values: Partial<Automation>) {
    return this.automations.create(values);
  }

  save(automation: Automation) {
    return this.automations.save(automation);
  }

  async updateRevision(workflow: Automation, revision: number) {
    const result = await this.automations.update(
      {
        id: workflow.id,
        ownerUserId: workflow.ownerUserId,
        inputRevision: revision,
      },
      {
        name: workflow.name,
        description: workflow.description,
        definitionJson: workflow.definitionJson,
        inputSecretsJson: workflow.inputSecretsJson,
        inputRevision: revision + 1,
      },
    );
    return result.affected === 1;
  }

  /** Deletes the workflow and its triggers together and returns the removed trigger IDs. */
  removeWithTriggers(ownerUserId: string, id: string) {
    return this.automations.manager.transaction(async (manager) => {
      const triggers = manager.getRepository(AutomationTrigger);
      const where = { ownerUserId, automationId: id };
      const removed = await triggers.find({ where, select: { id: true } });
      await triggers.delete(where);
      await manager.delete(Automation, { ownerUserId, id });
      return removed.map((trigger) => trigger.id);
    });
  }

  countWorkflows() {
    return this.automations.count();
  }

  listByOwner(ownerUserId: string) {
    return this.automations.find({
      where: { ownerUserId },
      order: { updatedAt: 'DESC' },
    });
  }

  listRunnableByOwner(ownerUserId: string) {
    return this.automations
      .createQueryBuilder('workflow')
      .select('workflow.id', 'id')
      .addSelect('workflow.name', 'name')
      .addSelect('workflow.inputRevision', 'inputRevision')
      .addSelect(
        "json_extract(workflow.definitionJson, '$.spec.inputs')",
        'inputsJson',
      )
      .addSelect(
        '(SELECT json_group_array(key) FROM json_each(workflow.inputSecretsJson))',
        'configuredKeysJson',
      )
      .where('workflow.ownerUserId = :ownerUserId', { ownerUserId })
      .orderBy('workflow.updatedAt', 'DESC')
      .getRawMany<{
        id: string;
        name: string;
        inputRevision: number;
        inputsJson: string | null;
        configuredKeysJson: string;
      }>();
  }

  listGrid(query: ListAutomationsGridQueryDto) {
    return this.automations.manager.transaction(async (manager) => {
      const page = await readAutomationGridPage(
        manager.getRepository(Automation),
        'workflows',
        query,
      );
      if (page.items.length === 0)
        return {
          ...page,
          targetDeviceIdsByAutomation: new Map<string, Set<string>>(),
        };
      const targets = await manager
        .getRepository(AutomationTrigger)
        .createQueryBuilder('target')
        .select(['target.automationId', 'target.targetDeviceId'])
        .where('target.ownerUserId = :ownerUserId', {
          ownerUserId: query.ownerUserId.trim(),
        })
        .andWhere('target.automationId IN (:...ids)', {
          ids: page.items.map(({ id }) => id),
        })
        .orderBy('target.updatedAt', 'DESC')
        .getRawMany<{
          target_automationId: string;
          target_targetDeviceId: string;
        }>();
      const targetDeviceIdsByAutomation = new Map<string, Set<string>>();
      for (const {
        target_automationId: id,
        target_targetDeviceId: targetId,
      } of targets) {
        const ids = targetDeviceIdsByAutomation.get(id) ?? new Set<string>();
        ids.add(targetId);
        targetDeviceIdsByAutomation.set(id, ids);
      }
      return { ...page, targetDeviceIdsByAutomation };
    });
  }

  findByOwnerAndId(ownerUserId: string, id: string) {
    return this.automations.findOneBy({ ownerUserId, id });
  }

  findById(id: string) {
    return this.automations.findOneBy({ id });
  }
}
