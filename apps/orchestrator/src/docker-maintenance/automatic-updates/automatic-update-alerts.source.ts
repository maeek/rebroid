import { Inject, Injectable } from '@nestjs/common';
import type {
  AlertKind,
  AlertReason,
} from '@rebroid/core/contracts/alert-values';
import {
  ALERT_SOURCES,
  type AlertCheck,
  type AlertLimits,
  type AlertSource,
} from '../../alerts/contracts/alert-sources.port';
import {
  DOCKER_HOSTS,
  type DockerHostsPort,
} from '../../docker/contracts/docker-hosts.port';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { AutomaticUpdatesRepository } from './automatic-updates.repository';
import type { ContainerAutomaticUpdate } from './container-automatic-update.entity';

/** Tells of automatic updates that did not end well, from what is stored of each. */
@Injectable()
export class AutomaticUpdateAlertsSource implements AlertSource {
  readonly kinds = ['container.update'] as const satisfies readonly AlertKind[];

  constructor(
    @Inject(ALERT_SOURCES) sources: AlertSource[],
    private readonly features: FeatureFlagsService,
    private readonly repository: AutomaticUpdatesRepository,
    @Inject(DOCKER_HOSTS) private readonly hosts: DockerHostsPort,
  ) {
    sources.push(this);
  }

  async check(limits: AlertLimits): Promise<AlertCheck> {
    const chosen = this.features.isEnabled(DOCKER_FEATURE)
      ? await this.repository.enabled()
      : [];
    const names = new Map(
      (chosen.length > 0 ? await this.hosts.list() : []).map(
        ({ id, name, isLocal }) => [id, isLocal ? null : name],
      ),
    );
    const rows = chosen.filter(({ hostId }) => names.has(hostId));
    const failed = limits.has('container.update')
      ? rows.flatMap((row) => {
          const reason = this.reasonOf(row);
          return reason ? [{ row, reason }] : [];
        })
      : [];
    return {
      found: failed.map(({ row, reason }) => ({
        kind: 'container.update',
        hostId: row.hostId,
        hostName: names.get(row.hostId) ?? null,
        target: row.containerName,
        targetId: row.containerId,
        reason,
      })),
      endOf: ({ hostId, target }) => {
        const row = rows.find(
          (one) => one.hostId === hostId && one.containerName === target,
        );
        if (!row) return 'gone';
        return row.result === 'updated' || row.result === 'current'
          ? 'recovered'
          : null;
      },
    };
  }

  private reasonOf(row: ContainerAutomaticUpdate): AlertReason | null {
    const result = this.repository.resultOf(row);
    return result === 'rolled-back' ||
      result === 'failed' ||
      result === 'uncertain'
      ? result
      : null;
  }
}
