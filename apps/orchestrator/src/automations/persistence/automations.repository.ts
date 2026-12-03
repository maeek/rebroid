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

  remove(automation: Automation) {
    return this.automations.remove(automation);
  }

  listByOwner(ownerUserId: string) {
    return this.automations.find({
      where: { ownerUserId },
      order: { updatedAt: 'DESC' },
    });
  }

  listNamesByOwner(ownerUserId: string) {
    return this.automations.find({
      where: { ownerUserId },
      select: { id: true, name: true },
      order: { updatedAt: 'DESC' },
    });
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
