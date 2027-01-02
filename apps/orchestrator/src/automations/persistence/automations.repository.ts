import type { AutomationsGridQuery } from '@rebroid/core/contracts/automations';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AutomationTrigger } from '../entities/automation-trigger.entity';
import { Automation } from '../entities/automation.entity';
import {
  type GridTargetRow,
  readAutomationGridPage,
} from './automation-grid-query';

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
        changedByAssistants: workflow.changedByAssistants,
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
      .addSelect('workflow.definitionJson', 'definitionJson')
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
        definitionJson: string;
        configuredKeysJson: string;
      }>();
  }

  listGrid(query: AutomationsGridQuery) {
    return this.automations.manager.transaction(async (manager) => {
      const page = await readAutomationGridPage(
        manager.getRepository(Automation),
        'workflows',
        query,
      );
      const targetsByAutomation = new Map<string, GridTargetRow[]>();
      if (page.items.length === 0) return { ...page, targetsByAutomation };
      const targets = await manager
        .getRepository(AutomationTrigger)
        .createQueryBuilder('target')
        .select('target.automationId', 'automationId')
        .addSelect('target.targetKind', 'kind')
        .addSelect('target.targetHostId', 'hostId')
        .addSelect('target.targetDeviceId', 'id')
        .where('target.ownerUserId = :ownerUserId', {
          ownerUserId: query.ownerUserId.trim(),
        })
        .andWhere('target.automationId IN (:...ids)', {
          ids: page.items.map(({ id }) => id),
        })
        .groupBy(
          'target.automationId, target.targetKind, target.targetHostId, target.targetDeviceId',
        )
        .orderBy('MAX(target.updatedAt)', 'DESC')
        .getRawMany<GridTargetRow & { automationId: string }>();
      for (const { automationId, ...target } of targets) {
        const rows = targetsByAutomation.get(automationId) ?? [];
        rows.push(target);
        targetsByAutomation.set(automationId, rows);
      }
      return { ...page, targetsByAutomation };
    });
  }

  findByOwnerAndId(ownerUserId: string, id: string) {
    return this.automations.findOneBy({ ownerUserId, id });
  }

  findById(id: string) {
    return this.automations.findOneBy({ id });
  }
}
