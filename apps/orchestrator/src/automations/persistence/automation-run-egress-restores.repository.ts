import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { AutomationRunEgressRestore } from '../entities/automation-run-egress-restore.entity';

/** The routes automation runs must put back when they end. */
@Injectable()
export class AutomationRunEgressRestoresRepository {
  constructor(
    @InjectRepository(AutomationRunEgressRestore)
    private readonly restores: Repository<AutomationRunEgressRestore>,
  ) {}

  /**
   * Remembers the device's route before the run's first switch. Later
   * switches in the same run keep the first record, so the run restores the
   * route it found.
   */
  async recordIfAbsent(
    runId: string,
    deviceId: string,
    previousGatewayId: string | null,
  ) {
    // The unique (runId, deviceId) index keeps the first record.
    await this.restores
      .createQueryBuilder()
      .insert()
      .into(AutomationRunEgressRestore)
      .values({
        runId,
        deviceId,
        previousGatewayId,
        applied: false,
        // Millisecond precision keeps reverse creation order stable.
        createdAt: new Date(),
        appliedAt: null,
      })
      .orIgnore()
      .execute();
  }

  /**
   * Devices an unapplied record will route back through the gateway, or
   * through any gateway when none is given, ordered by id.
   */
  async listDevicesAwaitingGateway(gatewayId?: string) {
    const rows = await this.restores.find({
      select: { deviceId: true },
      where: {
        applied: false,
        previousGatewayId: gatewayId ?? Not(IsNull()),
      },
    });
    return [...new Set(rows.map(({ deviceId }) => deviceId))].sort();
  }

  /** Unapplied records, newest first. */
  listUnapplied(
    filter: { runId?: string; deviceId?: string; notRunId?: string } = {},
  ) {
    return this.restores.find({
      where: {
        applied: false,
        ...(filter.runId !== undefined && { runId: filter.runId }),
        ...(filter.notRunId !== undefined && { runId: Not(filter.notRunId) }),
        ...(filter.deviceId !== undefined && { deviceId: filter.deviceId }),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  async markApplied(id: string) {
    await this.restores.update(
      { id, applied: false },
      { applied: true, appliedAt: new Date() },
    );
  }
}
